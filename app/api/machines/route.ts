import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { Prisma } from '@/prisma/generated/client';
import { resolveCardioExercise } from '@/lib/import/cardio-session';
import { resolveSetEquipmentSnapshot } from '@/lib/set-equipment';
import {
  FUTURE_SKEW_MS,
  MAX_LB,
  MAX_REPS,
  MAX_WALK_MILES,
  MAX_WALK_MINUTES,
  MILE_M,
  MIN_WALK_MILES,
  REST_MS,
  SETS_PER_STATION,
  STATION_IDS,
  TARGET_REPS_MAX,
  TARGET_REPS_MIN,
  TOTAL_SETS,
  VARIANTS,
  getStation,
  lbToKg,
  machineNumberPattern,
  normalizeMachineNumber,
  rirForStoredEffort,
  stations,
  validateLiftSets,
  type LiftValidationCode,
  type NormalizedMachineInput,
  type StationId,
  type Variant,
} from '@/lib/machines';
import {
  ensureMachineGym,
  fingerprintMachineInput,
  isMachineImportKeyConflict,
  lockMachineUser,
  resolveMachineEquipment,
  resolveMachineExercise,
} from '@/lib/machines-server';
import { isValidLocalDate, typedLoad, zonedDateKey } from '@/lib/machines-identity.mjs';
import { findCardioOverlap, findWalkOverlap } from '@/lib/walk-overlap-server';
import { CARDIO_TYPES, normalizeCardio, type NormalizedCardio } from '@/lib/phase6-contracts.mjs';
import { fingerprint as canonicalFingerprint } from '@/lib/phase6-server.mjs';
import { getServerInstanceId } from '@/lib/native/pairing';
import { reviewJson } from '@/lib/native/reviews';
import { reviewRequiredResponse, reviewResolvedResponse } from '@/lib/machines-receipt';

const MAX_BODY_BYTES = 64 * 1024;

const machineNumberSchema = z
  .string()
  .trim()
  .max(6)
  .refine(machineNumberPattern, 'Invalid machine number.')
  .default('');

const equipmentIdSchema = z
  .string()
  .min(8)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

const liftSetSchema = z.object({
  station: z.enum(STATION_IDS),
  variant: z.enum(VARIANTS),
  machineNumber: machineNumberSchema,
  lb: z.number().finite().positive().max(MAX_LB),
  reps: z.number().int().min(1).max(MAX_REPS),
  easy: z.boolean().nullable().default(null),
  // Phase 3 explicit optional effort; absent on older callers.
  effort: z.boolean().nullable().optional(),
  // Phase 5 v2 frozen physical identity + exact typed load metadata.
  equipmentId: equipmentIdSchema.nullable().optional(),
  equipmentLabel: z.string().max(120).optional(),
  load: z
    .object({
      value: z.string().min(1).max(10),
      unit: z.enum(['lb', 'kg']),
    })
    .optional(),
  at: z.number().int().positive().max(8640000000000000),
});

const input = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('cardio'),
      id: z.string().uuid(),
      version: z.literal(3),
      activity: z.enum(CARDIO_TYPES),
      durationSec: z.number().int().min(1).max(86400),
      distance: z
        .object({ value: z.number().finite(), unit: z.enum(['mi', 'km']) })
        .strict()
        .nullable()
        .optional(),
      localDate: z.string().min(1).max(10),
      zone: z.string().min(1).max(64),
      startInstant: z.string().max(40).nullable().optional(),
      gymId: z.string().min(1).max(64).nullable().optional(),
      details: z.record(z.string(), z.unknown()).nullable().optional(),
      generation: z.number().int().min(1).max(1_000_000),
    })
    .strict(),
  z.object({
    kind: z.literal('walk'),
    id: z.string().uuid(),
    miles: z.number().finite().min(MIN_WALK_MILES).max(MAX_WALK_MILES),
    minutes: z.number().finite().min(1).max(MAX_WALK_MINUTES),
    // Client event time (walk completion). Optional for older callers; the
    // tracker always sends it so a delayed save keeps the real day and time.
    at: z.number().int().positive().optional(),
    // Phase 5 v2 calendar metadata.
    version: z.number().int().min(1).max(2).optional(),
    generation: z.number().int().min(1).max(1_000_000).optional(),
    localDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    timeZone: z.string().min(1).max(64).nullable().optional(),
    datePrecision: z.enum(['date-only', 'interval']).nullable().optional(),
  }),
  z.object({
    kind: z.literal('lift'),
    id: z.string().uuid(),
    sets: z.array(liftSetSchema).min(1).max(TOTAL_SETS),
    // Phase 5 v2 frozen identity context.
    version: z.number().int().min(1).max(2).optional(),
    gymId: z.string().min(1).max(64).optional(),
    generation: z.number().int().min(1).max(1_000_000).optional(),
  }),
]);

type RawInput = z.infer<typeof input>;
const LIFT_ERRORS: Record<LiftValidationCode, string> = {
  empty: 'Add at least one set.',
  'too-many': 'A workout can hold at most 16 sets.',
  malformed: 'Some set data is malformed.',
  'unknown-station': 'Unknown exercise station.',
  'unknown-variant': 'Unknown machine variant.',
  'machine-number': 'Invalid machine number.',
  weight: 'Weight must be more than 0 and at most 1102 lb.',
  reps: 'Reps must be a whole number from 1 to 100.',
  effort: 'Effort must be confirmed, not confirmed, or unknown.',
  'time-order': 'Set times must be in the order they were logged.',
  'time-range': 'This workout is too old to save. Finish drafts within 30 days.',
  future: 'Set times cannot be in the future.',
  duration: 'A workout must fit within 24 hours.',
  'mixed-variant': 'One station cannot mix two variants in the same workout.',
  'mixed-machine': 'One station cannot mix two physical machines in the same workout.',
  'extra-sets': 'Each station takes at most two work sets.',
};

function normalizeInput(
  raw: RawInput,
  now: number,
  ownsGym: (gymId: string) => boolean = () => false,
): NormalizedMachineInput | NormalizedCardio {
  if (raw.kind === 'cardio') {
    try {
      const { id, ...rest } = raw;
      return normalizeCardio({ ...rest, opId: id }, { now: new Date(now), ownsGym });
    } catch (err) {
      throw new ApiError(
        400,
        err instanceof Error ? `Invalid cardio entry: ${err.message}` : 'Invalid cardio entry.',
      );
    }
  }
  if (raw.kind === 'walk') {
    const at = raw.at ?? now;
    if (at > now + FUTURE_SKEW_MS) throw new ApiError(400, 'Walk time cannot be in the future.');
    if (raw.version === 2) {
      if (!isValidLocalDate(raw.localDate)) {
        throw new ApiError(400, 'Choose a valid local calendar date for this walk.');
      }
      if (!raw.timeZone) throw new ApiError(400, 'A time zone is required for this walk.');
      if (!raw.generation || !Number.isInteger(raw.generation)) {
        throw new ApiError(400, 'Missing owner context for this walk.');
      }
      try {
        zonedDateKey(at, raw.timeZone);
      } catch {
        throw new ApiError(400, 'Unknown time zone.');
      }
      return {
        kind: 'walk',
        id: raw.id,
        version: 2,
        generation: raw.generation,
        miles: raw.miles,
        minutes: raw.minutes,
        at,
        localDate: raw.localDate,
        timeZone: raw.timeZone,
        datePrecision:
          raw.datePrecision ??
          (raw.localDate === zonedDateKey(at, raw.timeZone) ? 'interval' : 'date-only'),
      };
    }
    return { kind: 'walk', id: raw.id, miles: raw.miles, minutes: raw.minutes, at };
  }
  const validation = validateLiftSets(raw.sets, { now, allowPartial: true });
  if (!validation.ok) throw new ApiError(400, LIFT_ERRORS[validation.code]);
  if (raw.version === 2) {
    if (!raw.gymId) throw new ApiError(400, 'Select a gym before saving this workout.');
    if (!raw.generation || !Number.isInteger(raw.generation)) {
      throw new ApiError(400, 'Missing owner context for this workout.');
    }
    for (const set of raw.sets) {
      if (set.load) {
        try {
          typedLoad(set.load.value, set.load.unit);
        } catch {
          throw new ApiError(400, 'Enter a valid load with at most two decimals.');
        }
      }
    }
  }
  const sets = raw.sets.map((set) => ({
    station: set.station,
    variant: set.variant,
    machineNumber: normalizeMachineNumber(set.machineNumber),
    lb: set.lb,
    reps: set.reps,
    easy: set.easy === true ? true : set.easy === false ? false : null,
    ...(set.effort !== undefined
      ? { effort: set.effort === true ? true : set.effort === false ? false : null }
      : {}),
    ...(raw.version === 2
      ? {
          equipmentId: set.equipmentId ?? null,
          ...(set.equipmentLabel ? { equipmentLabel: set.equipmentLabel.slice(0, 120) } : {}),
          ...(set.load ? { load: { value: set.load.value, unit: set.load.unit } } : {}),
        }
      : {}),
    at: set.at,
  }));
  if (raw.version === 2) {
    return {
      kind: 'lift',
      id: raw.id,
      version: 2,
      gymId: raw.gymId,
      generation: raw.generation,
      sets,
    };
  }
  return { kind: 'lift', id: raw.id, sets };
}

async function replayExisting(
  userId: string,
  importKey: string,
  fingerprint: string,
): Promise<{ id: string } | null> {
  const existing = await db.session.findUnique({
    where: { userId_importKey: { userId, importKey } },
    select: { id: true, importFingerprint: true },
  });
  if (!existing) return null;
  if (existing.importFingerprint !== fingerprint) {
    throw new ApiError(
      409,
      'This workout ID was already saved with different details. Reload and try again.',
    );
  }
  return { id: existing.id };
}

interface ValidatedEquipment {
  id: string;
  gymId: string;
  name: string;
  alias: string | null;
  machineStation: string | null;
  machineVariant: string | null;
  machineNumber: string | null;
  archivedAt: Date | null;
  equipmentType: 'MACHINE' | 'CABLE' | 'BARBELL' | 'DUMBBELL' | 'BODYWEIGHT' | 'OTHER';
  manufacturer: string | null;
  modelName: string | null;
  weightOptions: number[];
}

export async function POST(req: Request) {
  try {
    const userId = await requireApiUserId();
    // The account header is a mismatch guard for stale tabs, never
    // authorization: the session cookie alone decides whose data this is.
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const raw = await parseJsonBody(req, input, { maxBytes: MAX_BODY_BYTES });
    const now = Date.now();
    const ownedGymIds = new Set<string>();
    if (raw.kind === 'cardio' && raw.gymId) {
      const ownedGym = await db.gym.findFirst({
        where: { id: raw.gymId, userId },
        select: { id: true },
      });
      if (ownedGym) ownedGymIds.add(ownedGym.id);
    }
    const data = normalizeInput(raw, now, (gymId) => ownedGymIds.has(gymId));
    const opId = data.kind === 'cardio' ? data.opId : data.id;
    const importKey = 'machines:' + opId;
    const fingerprint =
      data.kind === 'cardio' ? canonicalFingerprint(data) : fingerprintMachineInput(data);

    // Phase 6: a new v2/v3 mutable payload carrying a stale owner generation
    // is fenced even if a prior session with the same id exists. Legacy v1
    // exact replay remains handled inside the transaction.
    if (
      data.kind === 'cardio' ||
      (data.kind !== 'walk' && data.version === 2) ||
      (data.kind === 'walk' && data.version === 2)
    ) {
      const currentOwner = await db.user.findUniqueOrThrow({
        where: { id: userId },
        select: { ownerGeneration: true },
      });
      if (data.generation !== (currentOwner.ownerGeneration ?? 1)) {
        throw new ApiError(
          409,
          'This saved item belongs to an earlier account generation. Review or discard the saved copy in Sync and recovery.',
        );
      }
    }

    // Fast path for a confirmed retry: no transaction needed when the exact
    // payload was already stored.
    const early = await replayExisting(userId, importKey, fingerprint);
    if (early) return Response.json(early);
    const instanceId = await getServerInstanceId();

    let result: Record<string, unknown>;
    try {
      result = await db.$transaction(async (tx) => {
        await lockMachineUser(tx, userId);
        const existing = await tx.session.findUnique({
          where: { userId_importKey: { userId, importKey } },
          select: { id: true, importFingerprint: true },
        });
        if (existing) {
          if (existing.importFingerprint !== fingerprint) {
            throw new ApiError(
              409,
              'This workout ID was already saved with different details. Reload and try again.',
            );
          }
          return { id: existing.id };
        }
        const user = await tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: { activeGymId: true, ownerGeneration: true },
        });
        const generation = user.ownerGeneration ?? 1;

        if (data.kind === 'cardio') {
          if (data.generation !== generation) {
            throw new ApiError(
              409,
              'This cardio entry was captured before an account restore. Review or discard the saved copy in Sync and recovery.',
            );
          }
          const reviewKey = `manual:${data.opId}`;
          const priorReview = await tx.nativeHealthReview.findUnique({
            where: { userId_sourceOperationId: { userId, sourceOperationId: reviewKey } },
          });
          if (priorReview) {
            const stored = priorReview.payload as { fingerprint?: string } | null;
            if (stored?.fingerprint !== fingerprint) {
              throw new ApiError(
                409,
                'This entry ID was already used with different details. Reload and try again.',
              );
            }
            return priorReview.state === 'open'
              ? reviewRequiredResponse(priorReview)
              : reviewResolvedResponse(priorReview);
          }
          const placeholderStart = Date.parse(`${data.localDate}T12:00:00.000Z`);
          const startMs = data.interval ? Date.parse(data.interval.start) : placeholderStart;
          const endMs = data.interval
            ? Date.parse(data.interval.end)
            : placeholderStart + data.durationSec * 1000;
          const overlap = await findCardioOverlap(tx, userId, {
            owner: userId,
            id: data.opId,
            source: 'manual',
            precision: data.precision,
            localDate: data.localDate,
            zone: data.zone,
            startedAt: startMs,
            completedAt: endMs,
            family: data.family,
            activity: data.activity,
          });
          if (overlap) {
            const review = await tx.nativeHealthReview.create({
              data: {
                userId,
                instanceId,
                kind: data.activity,
                reason: 'overlap-review',
                state: 'open',
                revision: 1,
                eventAt: new Date(endMs),
                sourceOperationId: reviewKey,
                provenance: 'manual',
                payload: {
                  kind: 'cardio',
                  activity: data.activity,
                  family: data.family,
                  durationSec: data.durationSec,
                  distanceValue: data.distance?.value ?? null,
                  distanceUnit: data.distance?.unit ?? null,
                  distanceM: data.distanceM,
                  details: data.details,
                  source: 'manual',
                  operationId: data.opId,
                  fingerprint,
                  startAt: new Date(startMs).toISOString(),
                  endAt: new Date(endMs).toISOString(),
                  startInstant: data.interval?.start ?? null,
                  localDate: data.localDate,
                  timeZone: data.zone,
                  datePrecision: data.precision,
                  gymId: data.gymId,
                  existingSessionId: overlap.sessionId,
                  existingStartAt: new Date(overlap.startedAt).toISOString(),
                  existingEndAt: new Date(overlap.completedAt).toISOString(),
                  existingSource: overlap.source,
                  existingLocalDate: overlap.localDate,
                  existingActivity: overlap.activity ?? null,
                  existingDistanceM: overlap.distanceM,
                  existingDurationSec: overlap.durationSec,
                },
              },
            });
            return reviewRequiredResponse(review);
          }
          let ownedGymId: string | null = null;
          if (data.gymId) {
            const gym = await tx.gym.findFirst({
              where: { id: data.gymId, userId },
              select: { id: true },
            });
            if (!gym) throw new ApiError(403, 'Gym does not belong to this account.');
            ownedGymId = gym.id;
          }
          const exerciseName =
            data.activity === 'walk'
              ? 'Walking'
              : data.activity === 'treadmill'
                ? 'Treadmill'
                : data.activity === 'bike'
                  ? 'Stationary bike'
                  : 'Elliptical';
          const exercise = await resolveCardioExercise(
            tx,
            userId,
            exerciseName,
            'Created by Repnotch optional cardio.',
          );
          const session = await tx.session.create({
            data: {
              userId,
              importKey,
              importFingerprint: fingerprint,
              freestyle: true,
              gymId: ownedGymId,
              startedAt: new Date(startMs),
              finishedAt: new Date(endMs),
              localDate: data.localDate,
              timeZone: data.zone,
              datePrecision: data.precision,
              notes: null,
              sets: {
                create: {
                  exerciseId: exercise.id,
                  setNumber: 1,
                  weight: 0,
                  reps: 1,
                  durationSec: data.durationSec,
                  distanceM: data.distanceM,
                  cardioActivity: data.activity,
                  enteredDistance: data.distance != null ? String(data.distance.value) : null,
                  enteredDistanceUnit: data.distance?.unit ?? null,
                  speedKmh: data.details.speedKmh ?? null,
                  inclinePct: data.details.inclinePct ?? null,
                  resistanceLevel: data.details.resistanceLevel ?? null,
                  completedAt: new Date(endMs),
                },
              },
            },
            select: { id: true },
          });
          return { id: session.id };
        }

        if (data.kind === 'walk') {
          if (data.version !== 2) {
            if (generation > 1) {
              throw new ApiError(
                409,
                'This saved walk belongs to an earlier app generation. Export a recovery copy and review it before retrying.',
              );
            }
            const walking = await resolveCardioExercise(
              tx,
              userId,
              'Walking',
              'Created by Machine Day.',
            );
            const durationSec = Math.max(1, Math.round(data.minutes * 60));
            const startedAt = new Date(data.at - Math.round(data.minutes * 60_000));
            const finishedAt = new Date(data.at);
            const session = await tx.session.create({
              data: {
                userId,
                importKey,
                importFingerprint: fingerprint,
                freestyle: true,
                startedAt,
                finishedAt,
                notes: 'Daily walk',
                sets: {
                  create: {
                    exerciseId: walking.id,
                    setNumber: 1,
                    weight: 0,
                    reps: 1,
                    durationSec,
                    distanceM: data.miles * MILE_M,
                    completedAt: finishedAt,
                  },
                },
              },
              select: { id: true },
            });
            return { id: session.id };
          }

          // 1) Restored account generation fences old pending walk payloads.
          if (data.generation !== undefined && data.generation !== generation) {
            throw new ApiError(
              409,
              'This walk was captured before an account restore. Review or discard the saved copy in Sync and recovery.',
            );
          }
          // 2) Retry of a manual walk that became an overlap review is exact.
          const reviewKey = `manual:${data.id}`;
          const priorReview = await tx.nativeHealthReview.findUnique({
            where: { userId_sourceOperationId: { userId, sourceOperationId: reviewKey } },
          });
          if (priorReview) {
            const stored = priorReview.payload as { fingerprint?: string } | null;
            if (stored?.fingerprint !== fingerprint) {
              throw new ApiError(
                409,
                'This walk ID was already used with different details. Reload and try again.',
              );
            }
            // Never resurrect or re-import an operation whose review already
            // reached a terminal decision; replay that exact outcome instead.
            return priorReview.state === 'open'
              ? reviewRequiredResponse(priorReview)
              : reviewResolvedResponse(priorReview);
          }
          // 3) Symmetric overlap policy: a manual walk landing on an
          //    imported/native walk interval or local day becomes a durable
          //    owner review instead of an automatic second walk.
          const startedMs = data.at - Math.round(data.minutes * 60_000);
          const precision = data.datePrecision === 'date-only' ? 'date-only' : 'interval';
          const overlap = await findWalkOverlap(tx, userId, {
            owner: userId,
            source: 'manual',
            precision,
            localDate: data.localDate ?? null,
            zone: data.timeZone ?? null,
            startedAt: startedMs,
            completedAt: data.at,
          });
          if (overlap) {
            const review = await tx.nativeHealthReview.create({
              data: {
                userId,
                instanceId,
                kind: 'walk',
                reason: 'overlap-review',
                state: 'open',
                revision: 1,
                eventAt: new Date(data.at),
                sourceOperationId: reviewKey,
                provenance: 'manual',
                payload: {
                  fingerprint,
                  operationId: data.id,
                  source: 'manual',
                  startAt: new Date(startedMs).toISOString(),
                  endAt: new Date(data.at).toISOString(),
                  distanceM: data.miles * MILE_M,
                  miles: data.miles,
                  minutes: data.minutes,
                  localDate: data.localDate ?? null,
                  timeZone: data.timeZone ?? null,
                  datePrecision: precision,
                  existingSessionId: overlap.sessionId,
                  existingStartAt: new Date(overlap.startedAt).toISOString(),
                  existingEndAt: new Date(overlap.completedAt).toISOString(),
                  existingSource: overlap.source,
                  existingLocalDate: overlap.localDate,
                },
              },
            });
            return reviewRequiredResponse(review);
          }
          const walking = await resolveCardioExercise(
            tx,
            userId,
            'Walking',
            'Created by Machine Day.',
          );
          const durationSec = Math.max(1, Math.round(data.minutes * 60));
          const startedAt = new Date(startedMs);
          const finishedAt = new Date(data.at);
          const session = await tx.session.create({
            data: {
              userId,
              importKey,
              importFingerprint: fingerprint,
              freestyle: true,
              startedAt,
              finishedAt,
              localDate: data.localDate ?? null,
              timeZone: data.timeZone ?? null,
              datePrecision: precision,
              notes: 'Daily walk',
              sets: {
                create: {
                  exerciseId: walking.id,
                  setNumber: 1,
                  weight: 0,
                  reps: 1,
                  durationSec,
                  distanceM: data.miles * MILE_M,
                  completedAt: finishedAt,
                },
              },
            },
            select: { id: true },
          });
          return { id: session.id };
        }

        // ---------------------------------------------------------- lifts
        let gymId: string;
        const validatedEquipment = new Map<string, ValidatedEquipment>();
        if (data.version !== 2) {
          if (generation > 1) {
            throw new ApiError(
              409,
              'This saved workout belongs to an earlier app generation. Export a recovery copy and review it before retrying.',
            );
          }
          const gymCount = await tx.gym.count({ where: { userId } });
          if (gymCount > 1) {
            throw new ApiError(
              409,
              'This queued workout was saved before gym identity was frozen and the account has multiple gyms. Export a recovery copy or update the app before retrying.',
            );
          }
          const gym = await ensureMachineGym(tx, userId);
          gymId = gym.id;

          const first = data.sets[0]!;
          const last = data.sets[data.sets.length - 1]!;
          const session = await tx.session.create({
            data: {
              userId,
              importKey,
              importFingerprint: fingerprint,
              freestyle: true,
              gymId,
              startedAt: new Date(first.at),
              finishedAt: new Date(last.at),
              notes: 'Machine day',
            },
            select: { id: true },
          });
          for (const station of stations) {
            const stationSets = data.sets.filter((set) => set.station === station.id);
            if (stationSets.length === 0) continue;
            const variant = stationSets[0]!.variant;
            const machineNumber = stationSets[0]!.machineNumber;
            const exercise = await resolveMachineExercise(tx, userId, station.id, variant);
            const equipment = await resolveMachineEquipment(
              tx,
              gymId,
              station.id,
              variant,
              machineNumber,
              exercise.id,
            );
            const snapshot = await resolveSetEquipmentSnapshot(tx, {
              userId,
              sessionGymId: gymId,
              exerciseId: exercise.id,
              gymEquipmentId: equipment.id,
            });
            await tx.sessionExercise.create({
              data: {
                sessionId: session.id,
                exerciseId: exercise.id,
                order: getStation(station.id).index,
                targetSets: SETS_PER_STATION,
                targetRepsMin: TARGET_REPS_MIN,
                targetRepsMax: TARGET_REPS_MAX,
                targetRIR: 2,
                restSec: Math.round(REST_MS / 1000),
              },
            });
            for (const [index, set] of stationSets.entries()) {
              await tx.set.create({
                data: {
                  sessionId: session.id,
                  exerciseId: exercise.id,
                  ...snapshot,
                  setNumber: index + 1,
                  weight: lbToKg(set.lb),
                  reps: set.reps,
                  rir: rirForStoredEffort(set),
                  completedAt: new Date(set.at),
                },
              });
            }
          }
          return { id: session.id };
        }

        // v2: explicit frozen gym + physical equipment IDs, generation check.
        if (data.generation !== generation) {
          throw new ApiError(
            409,
            'This workout was captured before an account restore. Review or discard the saved copy in Sync and recovery.',
          );
        }
        const gym = await tx.gym.findFirst({
          where: { id: data.gymId ?? '', userId },
          select: { id: true, name: true },
        });
        if (!gym) throw new ApiError(403, 'Gym does not belong to this account.');
        gymId = gym.id;

        const ids = [
          ...new Set(
            data.sets
              .map((set) => set.equipmentId)
              .filter((id): id is string => typeof id === 'string'),
          ),
        ];
        if (ids.length > 0) {
          const rows = await tx.gymEquipment.findMany({
            where: { id: { in: ids } },
            select: {
              id: true,
              gymId: true,
              name: true,
              alias: true,
              machineStation: true,
              machineVariant: true,
              machineNumber: true,
              archivedAt: true,
              equipmentType: true,
              manufacturer: true,
              modelName: true,
              weightOptions: true,
              gym: { select: { userId: true } },
            },
          });
          for (const row of rows) {
            if (row.gym.userId !== userId || row.gymId !== gymId) continue;
            validatedEquipment.set(row.id, {
              id: row.id,
              gymId: row.gymId,
              name: row.name,
              alias: row.alias ?? null,
              machineStation: row.machineStation,
              machineVariant: row.machineVariant,
              machineNumber: row.machineNumber,
              archivedAt: row.archivedAt,
              equipmentType: row.equipmentType as ValidatedEquipment['equipmentType'],
              manufacturer: row.manufacturer,
              modelName: row.modelName,
              weightOptions: row.weightOptions,
            });
          }
        }
        for (const station of stations) {
          const stationSets = data.sets.filter((set) => set.station === station.id);
          if (stationSets.length === 0) continue;
          const stationEquip = new Set(
            stationSets.map((set) => (set.equipmentId ? `id:${set.equipmentId}` : 'unknown')),
          );
          if (stationEquip.size > 1) {
            throw new ApiError(
              400,
              'One station cannot mix different physical machines in the same workout.',
            );
          }
        }
        for (const set of data.sets) {
          if (!set.equipmentId) continue;
          const eq = validatedEquipment.get(set.equipmentId);
          if (!eq) throw new ApiError(400, 'Machine does not exist in the selected gym.');
          if (
            eq.machineStation !== set.station ||
            eq.machineVariant !== set.variant ||
            normalizeMachineNumber(eq.machineNumber ?? '') !==
              normalizeMachineNumber(set.machineNumber)
          ) {
            throw new ApiError(400, 'Machine does not match this station and variant.');
          }
        }

        const first = data.sets[0]!;
        const last = data.sets[data.sets.length - 1]!;
        const session = await tx.session.create({
          data: {
            userId,
            importKey,
            importFingerprint: fingerprint,
            freestyle: true,
            gymId,
            startedAt: new Date(first.at),
            finishedAt: new Date(last.at),
            notes: 'Machine day',
          },
          select: { id: true },
        });
        for (const station of stations) {
          const stationSets = data.sets.filter((set) => set.station === station.id);
          if (stationSets.length === 0) continue;
          const variant = stationSets[0]!.variant as Variant;
          const exercise = await resolveMachineExercise(
            tx,
            userId,
            station.id as StationId,
            variant,
          );
          const equipmentId = stationSets[0]!.equipmentId ?? null;
          const eq = equipmentId ? validatedEquipment.get(equipmentId) : null;
          await tx.sessionExercise.create({
            data: {
              sessionId: session.id,
              exerciseId: exercise.id,
              order: getStation(station.id).index,
              targetSets: SETS_PER_STATION,
              targetRepsMin: TARGET_REPS_MIN,
              targetRepsMax: TARGET_REPS_MAX,
              targetRIR: 2,
              restSec: Math.round(REST_MS / 1000),
            },
          });
          for (const [index, set] of stationSets.entries()) {
            const exact = set.load ? typedLoad(set.load.value, set.load.unit) : null;
            const label = (set.equipmentLabel ?? eq?.alias ?? eq?.name ?? '').slice(0, 120) || null;
            await tx.set.create({
              data: {
                sessionId: session.id,
                exerciseId: exercise.id,
                gymEquipmentId: eq?.id ?? null,
                equipmentNameSnapshot: label,
                equipmentLoadSnapshot: eq
                  ? ({
                      version: 1,
                      equipmentType: eq.equipmentType,
                      manufacturer: eq.manufacturer,
                      modelName: eq.modelName,
                      weightOptions: eq.weightOptions,
                    } as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
                setNumber: index + 1,
                weight: exact ? exact.kg : lbToKg(set.lb),
                enteredWeight: exact ? exact.value : null,
                enteredUnit: exact ? exact.unit : null,
                reps: set.reps,
                rir: rirForStoredEffort(set),
                completedAt: new Date(set.at),
              },
            });
          }
        }
        return { id: session.id };
      });
    } catch (err) {
      if (isMachineImportKeyConflict(err)) {
        const existing = await replayExisting(userId, importKey, fingerprint);
        if (existing) return Response.json(existing);
      }
      throw err;
    }
    return Response.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
