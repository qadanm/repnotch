import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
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
  normalizeLiftSets,
  rirForStoredEffort,
  stations,
  validateLiftSets,
  type LiftValidationCode,
  type NormalizedMachineInput,
} from '@/lib/machines';
import {
  ensureMachineGym,
  fingerprintMachineInput,
  isMachineImportKeyConflict,
  lockMachineUser,
  resolveMachineEquipment,
  resolveMachineExercise,
} from '@/lib/machines-server';

const MAX_BODY_BYTES = 64 * 1024;

const machineNumberSchema = z
  .string()
  .trim()
  .max(6)
  .refine(machineNumberPattern, 'Invalid machine number.')
  .default('');

const liftSetSchema = z.object({
  station: z.enum(STATION_IDS),
  variant: z.enum(VARIANTS),
  machineNumber: machineNumberSchema,
  lb: z.number().finite().positive().max(MAX_LB),
  reps: z.number().int().min(1).max(MAX_REPS),
  easy: z.boolean().nullable().default(null),
  // Phase 3 explicit optional effort; absent on older callers.
  effort: z.boolean().nullable().optional(),
  at: z.number().int().positive().max(8640000000000000),
});

const input = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('walk'),
    id: z.string().uuid(),
    miles: z.number().finite().min(MIN_WALK_MILES).max(MAX_WALK_MILES),
    minutes: z.number().finite().min(1).max(MAX_WALK_MINUTES),
    // Client event time (walk completion). Optional for older callers; the
    // tracker always sends it so a delayed save keeps the real day and time.
    at: z.number().int().positive().optional(),
  }),
  z.object({
    kind: z.literal('lift'),
    id: z.string().uuid(),
    sets: z.array(liftSetSchema).min(1).max(TOTAL_SETS),
  }),
]);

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

function normalizeInput(raw: z.infer<typeof input>, now: number): NormalizedMachineInput {
  if (raw.kind === 'walk') {
    const at = raw.at ?? now;
    if (at > now + FUTURE_SKEW_MS) throw new ApiError(400, 'Walk time cannot be in the future.');
    return { kind: 'walk', id: raw.id, miles: raw.miles, minutes: raw.minutes, at };
  }
  const validation = validateLiftSets(raw.sets, { now, allowPartial: true });
  if (!validation.ok) throw new ApiError(400, LIFT_ERRORS[validation.code]);
  return { kind: 'lift', id: raw.id, sets: normalizeLiftSets(raw.sets) };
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
    const data = normalizeInput(raw, now);
    const importKey = 'machines:' + data.id;
    const fingerprint = fingerprintMachineInput(data);

    // Fast path for a confirmed retry: no transaction needed when the exact
    // payload was already stored.
    const early = await replayExisting(userId, importKey, fingerprint);
    if (early) return Response.json(early);

    let result: { id: string };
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

        if (data.kind === 'walk') {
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

        const gym = await ensureMachineGym(tx, userId);
        const first = data.sets[0]!;
        const last = data.sets[data.sets.length - 1]!;
        const session = await tx.session.create({
          data: {
            userId,
            importKey,
            importFingerprint: fingerprint,
            freestyle: true,
            gymId: gym.id,
            startedAt: new Date(first.at),
            finishedAt: new Date(last.at),
            notes: 'Machine day',
          },
          select: { id: true },
        });

        // Session exercises are stored in the canonical station order (1..8),
        // regardless of the order the user happened to log them in.
        for (const station of stations) {
          const stationSets = data.sets.filter((set) => set.station === station.id);
          if (stationSets.length === 0) continue;
          const variant = stationSets[0]!.variant;
          const machineNumber = stationSets[0]!.machineNumber;
          const exercise = await resolveMachineExercise(tx, userId, station.id, variant);
          const equipment = await resolveMachineEquipment(
            tx,
            gym.id,
            station.id,
            variant,
            machineNumber,
            exercise.id,
          );
          const snapshot = await resolveSetEquipmentSnapshot(tx, {
            userId,
            sessionGymId: gym.id,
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
      });
    } catch (err) {
      // A unique conflict on Session(userId, importKey) can still come from a
      // concurrent request outside this account's lock. Resolve it after the
      // rolled-back transaction: identical payload returns the original id,
      // changed content on the same key is a 409, anything else is rethrown.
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
