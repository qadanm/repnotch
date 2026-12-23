import { createHash } from 'node:crypto';
import { ApiError } from '@/lib/api';
import { cardioDistanceUnit } from '@/lib/cardio';
import { db } from '@/lib/db';
import type { Prisma } from '@/prisma/generated/client';
import {
  canonicalMachinePayload,
  effortFromStored,
  exerciseMachineKey,
  getStation,
  isStationId,
  isVariant,
  getVariant,
  kgToLb,
  localDay,
  machineKey,
  machineNumberPattern,
  normalizeMachineNumber,
  parseExerciseMachineKey,
  parseMachineKey,
  pound,
  roundTo,
  SETS_PER_STATION,
  stations,
  validateLiftSets,
  variantName,
  type Lift,
  type LiftSummary,
  type MachineSetupRecord,
  type MachineSnapshot,
  type NormalizedMachineInput,
  type PreviousResult,
  type StationId,
  type Variant,
  type WeekSessionData,
  type CardioRecentEntry,
} from '@/lib/machines';

type Tx = Prisma.TransactionClient;
type Reader = Tx | typeof db;

export function fingerprintMachineInput(data: NormalizedMachineInput): string {
  return createHash('sha256').update(canonicalMachinePayload(data)).digest('hex');
}

// Serializes Machine Day writes for one account. The user row lock makes the
// read-then-create of gym, exercises and physical machines race-free; the
// importKey unique index still protects against conflicts from other paths.
export async function lockMachineUser(tx: Tx, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
}

const DEFAULT_GYM_NAME = 'My gym';

export async function ensureMachineGym(
  tx: Tx,
  userId: string,
): Promise<{ id: string; name: string }> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { activeGymId: true },
  });
  const gyms = await tx.gym.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true },
    take: 20,
  });
  const active = user?.activeGymId ? gyms.find((g) => g.id === user.activeGymId) : undefined;
  const chosen = active ?? gyms[0];
  if (chosen) {
    if (user && user.activeGymId !== chosen.id) {
      await tx.user.update({ where: { id: userId }, data: { activeGymId: chosen.id } });
    }
    return chosen;
  }
  try {
    const created = await tx.gym.create({
      data: { userId, name: DEFAULT_GYM_NAME },
      select: { id: true, name: true },
    });
    await tx.user.update({ where: { id: userId }, data: { activeGymId: created.id } });
    return created;
  } catch (err) {
    // Another tab created the default gym concurrently; adopt it.
    if (isUniqueViolation(err)) {
      const existing = await tx.gym.findUnique({
        where: { userId_name: { userId, name: DEFAULT_GYM_NAME } },
        select: { id: true, name: true },
      });
      if (existing) {
        await tx.user.update({ where: { id: userId }, data: { activeGymId: existing.id } });
        return existing;
      }
    }
    throw err;
  }
}

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

// True only for the Session(userId, importKey) unique index, so unrelated
// constraint errors (for example an exercise name race) are never swallowed.
export function isMachineImportKeyConflict(err: unknown): boolean {
  if (!isUniqueViolation(err)) return false;
  const meta = (err as { meta?: unknown }).meta;
  const target = (meta as { target?: unknown } | undefined)?.target;
  if (Array.isArray(target)) return target.includes('importKey');
  if (typeof target === 'string') return target.includes('importKey');
  // Prisma can omit the target for some driver-adapter errors; the caller
  // re-reads the matching session row before treating it as an idempotent
  // conflict, and rethrows when none exists.
  return true;
}

export interface MachineExercise {
  id: string;
  name: string;
}

// Resolves the account-scoped Exercise row for a station variant by its
// durable key, falling back to the display name (and the starter's legacy
// names) to adopt exercises created by early sessions. Renames by the user are
// preserved: the stable key is the identity, the name is only a label.
export async function resolveMachineExercise(
  tx: Tx,
  userId: string,
  station: (typeof stations)[number]['id'],
  variant: 'standard' | 'alternative',
): Promise<MachineExercise> {
  const key = exerciseMachineKey(station, variant);
  const label = variantName(station, variant);
  const byKey = await tx.exercise.findUnique({
    where: { userId_machineKey: { userId, machineKey: key } },
    select: { id: true, name: true, category: true },
  });
  if (byKey) {
    if (byKey.category === 'CARDIO') {
      throw new ApiError(
        409,
        `An exercise named "${byKey.name}" has a different type. Rename it first.`,
      );
    }
    return { id: byKey.id, name: byKey.name };
  }

  // Legacy-looking rows created by the starter prototype used names only.
  const candidates = [label, ...legacyNamesFor(station, variant)];
  const byName = await tx.exercise.findFirst({
    where: { userId, name: { in: candidates } },
    orderBy: { createdAt: 'asc' },
    select: { id: true, name: true, category: true, machineKey: true },
  });
  if (byName) {
    if (byName.category === 'CARDIO') {
      throw new ApiError(
        409,
        `An exercise named "${byName.name}" has a different type. Rename it first.`,
      );
    }
    if (byName.machineKey === null) {
      await tx.exercise.update({
        where: { id: byName.id },
        data: { machineKey: key },
      });
    }
    return { id: byName.id, name: byName.name };
  }

  const stationDef = getStation(station);
  const variantDef = getVariant(station, variant);
  try {
    const created = await tx.exercise.create({
      data: {
        userId,
        name: label,
        machineKey: key,
        muscleGroup: stationDef.muscleGroup,
        category: stationDef.category,
        equipmentType: variantDef.equipmentType,
      },
      select: { id: true, name: true },
    });
    return created;
  } catch (err) {
    if (isUniqueViolation(err)) {
      const retry = await tx.exercise.findFirst({
        where: { userId, OR: [{ machineKey: key }, { name: { in: candidates } }] },
        select: { id: true, name: true, category: true },
      });
      if (retry && retry.category !== 'CARDIO') return { id: retry.id, name: retry.name };
      if (retry) {
        throw new ApiError(
          409,
          `An exercise named "${retry.name}" has a different type. Rename it first.`,
        );
      }
    }
    throw err;
  }
}

function legacyNamesFor(
  station: (typeof stations)[number]['id'],
  variant: 'standard' | 'alternative',
): string[] {
  const names: string[] = [];
  if (variant === 'standard') {
    if (station === 'biceps-curl') names.push('Biceps curl');
    if (station === 'triceps-extension') names.push('Triceps extension');
  }
  return names;
}

export interface MachineEquipment {
  id: string;
  name: string;
  gymId: string;
  machineKey: string | null;
  machineStation: string | null;
  machineVariant: string | null;
  machineNumber: string | null;
  weightOptions: number[];
  archivedAt: Date | null;
}

// One GymEquipment row is one physical machine in one gym, keyed by
// station:variant:number. It links to the variant exercise so Set rows keep
// their equipment snapshot and Settings -> Gyms can show real stack pins.
export async function resolveMachineEquipment(
  tx: Tx,
  gymId: string,
  station: (typeof stations)[number]['id'],
  variant: 'standard' | 'alternative',
  rawMachineNumber: string,
  exerciseId: string,
): Promise<MachineEquipment> {
  const number = normalizeMachineNumber(rawMachineNumber);
  if (!machineNumberPattern(number)) throw new ApiError(400, 'Invalid machine number.');
  const key = machineKey(station, variant, number);
  const variantDef = getVariant(station, variant);
  const choose = {
    id: true,
    name: true,
    gymId: true,
    machineKey: true,
    machineStation: true,
    machineVariant: true,
    machineNumber: true,
    weightOptions: true,
    archivedAt: true,
  } as const;

  const link = async (equipmentId: string) => {
    await tx.gymEquipmentExercise.upsert({
      where: { equipmentId_exerciseId: { equipmentId, exerciseId } },
      update: {},
      create: { equipmentId, exerciseId },
    });
  };

  const byKey = await tx.gymEquipment.findUnique({
    where: { gymId_machineKey: { gymId, machineKey: key } },
    select: choose,
  });
  if (byKey) {
    await link(byKey.id);
    return byKey;
  }

  const baseName = variantName(station, variant) + (number ? ` #${number}` : '');
  // Identity is the machine key, never the display name: a manually created
  // Settings item that happens to share a translated name is left untouched
  // and the machine-keyed record gets a distinct name.
  const sameName = await tx.gymEquipment.findUnique({
    where: { gymId_name: { gymId, name: baseName } },
    select: { id: true },
  });
  const finalName = sameName ? `${baseName} (${key})` : baseName;
  try {
    const created = await tx.gymEquipment.create({
      data: {
        gymId,
        name: finalName,
        equipmentType: variantDef.equipmentType,
        machineKey: key,
        machineStation: station,
        machineVariant: variant,
        machineNumber: number,
        exerciseLinks: { create: { exerciseId } },
      },
      select: choose,
    });
    return created;
  } catch (err) {
    if (isUniqueViolation(err)) {
      const retry = await tx.gymEquipment.findUnique({
        where: { gymId_machineKey: { gymId, machineKey: key } },
        select: choose,
      });
      if (retry) {
        await link(retry.id);
        return retry;
      }
    }
    throw err;
  }
}

export function setupRecordFromEquipment(row: {
  id: string;
  machineKey: string | null;
  machineStation: string | null;
  machineVariant: string | null;
  machineNumber: string | null;
  name: string;
  seatPosition: string | null;
  setupNotes: string | null;
  stepKg: number | null;
  weightOptions: number[];
  alias?: string | null;
  archivedAt?: Date | null;
}): MachineSetupRecord | null {
  const parsed = parseMachineKey(row.machineKey);
  if (!parsed) return null;
  return {
    key: row.machineKey!,
    equipmentId: row.id,
    alias: row.alias ?? null,
    archived: Boolean(row.archivedAt),
    station: parsed.station,
    variant: parsed.variant,
    machineNumber: row.machineNumber ?? parsed.machineNumber,
    name: row.name,
    seat: row.seatPosition ?? '',
    adjustments: row.setupNotes ?? '',
    stepLb: row.stepKg != null && row.stepKg > 0 ? roundTo(kgToLb(row.stepKg), 2) : null,
    stackPinsLb: [...row.weightOptions].sort((a, b) => a - b).map((kg) => roundTo(kgToLb(kg), 2)),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_QUERY_DAYS = 9;
const MAX_MACHINE_SESSIONS = 120;
const MAX_OTHER_WALK_SESSIONS = 200;

interface RawSetRow {
  weight: number;
  reps: number;
  rir: number | null;
  notes: string | null;
  completedAt: Date;
  distanceM: number | null;
  durationSec: number | null;
  gymEquipmentId: string | null;
  exercise: {
    id: string;
    name: string;
    category: 'COMPOUND' | 'ISOLATION' | 'CARDIO';
    machineKey: string | null;
  };
  gymEquipment: {
    id: string;
    machineKey: string | null;
    machineStation: string | null;
    machineVariant: string | null;
    machineNumber: string | null;
  } | null;
}

function liftFromSetRow(row: RawSetRow): Lift | null {
  if (row.exercise.category === 'CARDIO') return null;
  // Only an exact stored machine key can provide a previous result or load
  // suggestion. Legacy rows identified only by display name are unknown
  // equipment and never prefill another machine.
  const exerciseIdentity = parseExerciseMachineKey(row.exercise.machineKey);
  const equipmentKey = row.gymEquipment?.machineKey ?? null;
  const equipmentParts = equipmentKey ? equipmentKey.split(':') : [];
  const equipmentIdentity =
    equipmentParts.length === 3 && isStationId(equipmentParts[0]) && isVariant(equipmentParts[1])
      ? { station: equipmentParts[0] as StationId, variant: equipmentParts[1] as Variant }
      : null;
  const identity = exerciseIdentity ?? equipmentIdentity;
  if (!identity) return null;
  const number =
    row.gymEquipment && row.gymEquipment.machineNumber != null
      ? normalizeMachineNumber(row.gymEquipment.machineNumber)
      : equipmentParts.length === 3
        ? normalizeMachineNumber(equipmentParts[2] ?? '')
        : '';
  return {
    station: identity.station,
    variant: identity.variant,
    machineNumber: number,
    lb: roundTo(kgToLb(row.weight), 2),
    reps: row.reps,
    easy: effortFromStored({ rir: row.rir, notes: row.notes }),
    at: row.completedAt.getTime(),
  };
}

export async function loadMachineSnapshot(
  userId: string,
  now: number = Date.now(),
  reader: Reader = db,
  requestedGymId?: string | null,
): Promise<MachineSnapshot> {
  const cutoff = new Date(now - WEEK_QUERY_DAYS * DAY_MS);

  const user = await reader.user.findUnique({
    where: { id: userId },
    select: {
      activeGymId: true,
      ownerGeneration: true,
      unit: true,
      distanceUnit: true,
    },
  });
  let gyms = await reader.gym.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    take: 20,
    select: { id: true, name: true },
  });
  if (gyms.length === 0 && !requestedGymId) {
    // A brand-new account has no gym yet. Create the default "My gym" once so
    // Today can show/freeze a real gymId before the first write; concurrent
    // first loads converge on the unique (userId, name) row.
    try {
      const created = await reader.gym.create({
        data: { userId, name: DEFAULT_GYM_NAME },
        select: { id: true, name: true },
      });
      await reader.user.update({
        where: { id: userId },
        data: { activeGymId: created.id },
      });
      gyms = [created];
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      gyms = await reader.gym.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        take: 20,
        select: { id: true, name: true },
      });
      const fallback = gyms[0];
      if (fallback) {
        await reader.user.update({
          where: { id: userId },
          data: { activeGymId: fallback.id },
        });
      }
    }
  }
  const gym =
    (requestedGymId ? gyms.find((g) => g.id === requestedGymId) : undefined) ??
    gyms.find((g) => g.id === user?.activeGymId) ??
    gyms[0] ??
    null;

  const reviewCounter = reader as unknown as {
    nativeHealthReview?: {
      count?: (args: { where: Record<string, unknown> }) => Promise<number>;
    };
  };
  const [machineSessions, cardioSessions, setupRows, weights, waists, openCardioReviewCount] =
    await Promise.all([
      reader.session.findMany({
        where: { userId, finishedAt: { not: null }, importKey: { startsWith: 'machines:' } },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: MAX_MACHINE_SESSIONS,
        select: {
          id: true,
          startedAt: true,
          finishedAt: true,
          gymId: true,
          localDate: true,
          timeZone: true,
          datePrecision: true,
          importKey: true,
          notes: true,
          sets: {
            orderBy: [{ completedAt: 'asc' }, { setNumber: 'asc' }],
            select: {
              id: true,
              weight: true,
              reps: true,
              rir: true,
              notes: true,
              completedAt: true,
              distanceM: true,
              durationSec: true,
              cardioActivity: true,
              enteredDistance: true,
              enteredDistanceUnit: true,
              gymEquipmentId: true,
              exercise: { select: { id: true, name: true, category: true, machineKey: true } },
              gymEquipment: {
                select: {
                  id: true,
                  machineKey: true,
                  machineStation: true,
                  machineVariant: true,
                  machineNumber: true,
                },
              },
            },
          },
        },
      }),
      reader.session.findMany({
        where: {
          userId,
          finishedAt: { not: null },
          OR: [
            { startedAt: { gte: cutoff } },
            { finishedAt: { gte: cutoff } },
            { localDate: { gte: cutoff.toISOString().slice(0, 10) } },
          ],
          AND: [{ OR: [{ importKey: null }, { importKey: { not: { startsWith: 'machines:' } } }] }],
          sets: { some: { exercise: { category: 'CARDIO' } } },
        },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: 100,
        select: {
          id: true,
          startedAt: true,
          finishedAt: true,
          localDate: true,
          timeZone: true,
          datePrecision: true,
          importKey: true,
          notes: true,
          sets: {
            where: { exercise: { category: 'CARDIO' } },
            orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              distanceM: true,
              durationSec: true,
              completedAt: true,
              cardioActivity: true,
              enteredDistance: true,
              enteredDistanceUnit: true,
              exercise: { select: { name: true } },
            },
          },
        },
      }),
      gym
        ? reader.gymEquipment.findMany({
            where: { gymId: gym.id, machineKey: { not: null }, archivedAt: null },
            orderBy: { name: 'asc' },
            take: 200,
            select: {
              id: true,
              machineKey: true,
              machineStation: true,
              machineVariant: true,
              machineNumber: true,
              name: true,
              seatPosition: true,
              setupNotes: true,
              stepKg: true,
              weightOptions: true,
              alias: true,
              archivedAt: true,
            },
          })
        : Promise.resolve([]),
      reader.bodyweightEntry.findMany({
        where: { userId },
        orderBy: { measuredAt: 'desc' },
        take: 30,
        select: { weightKg: true, measuredAt: true, note: true },
      }),
      reader.bodyMeasurement.findMany({
        where: { userId, site: 'WAIST' },
        orderBy: { measuredAt: 'desc' },
        take: 30,
        select: { valueCm: true, measuredAt: true },
      }),
      reviewCounter.nativeHealthReview?.count
        ? reviewCounter.nativeHealthReview.count({
            where: {
              userId,
              state: 'open',
              kind: { not: 'body-mass' },
            },
          })
        : Promise.resolve(0),
    ]);

  const lastUsedByEquipment = new Map<string, number>();
  for (const session of machineSessions) {
    for (const set of session.sets) {
      const equipmentId = (set as { gymEquipmentId?: string | null }).gymEquipmentId;
      if (!equipmentId) continue;
      const at = set.completedAt.getTime();
      lastUsedByEquipment.set(equipmentId, Math.max(lastUsedByEquipment.get(equipmentId) ?? 0, at));
    }
  }
  const setups: MachineSetupRecord[] = [];
  for (const row of setupRows) {
    const record = setupRecordFromEquipment(row);
    if (record) {
      setups.push({
        ...record,
        lastUsedAt: lastUsedByEquipment.get(row.id) ?? null,
      });
    }
  }
  setups.sort(
    (a, b) =>
      (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) ||
      String(a.alias ?? a.name).localeCompare(String(b.alias ?? b.name), 'en') ||
      String(a.equipmentId ?? '').localeCompare(String(b.equipmentId ?? '')),
  );

  const activeEquipment = new Map(setups.map((setup) => [setup.equipmentId, setup.key]));
  const previousByKey = new Map<string, PreviousResult>();
  const weekSessions: WeekSessionData[] = [];
  const finishedImportKeys: string[] = [];

  for (const session of machineSessions) {
    if (session.importKey) finishedImportKeys.push(session.importKey);
    const lifts: Lift[] = [];
    const exactActiveGymLifts: Lift[] = [];
    let latestWalkAt: number | null = null;
    let walkMeters = 0;
    let walkCount = 0;
    let missingWalkDistance = 0;
    for (const set of session.sets) {
      if (set.exercise.category === 'CARDIO') {
        if (set.exercise.name === 'Walking') {
          walkCount += 1;
          latestWalkAt = Math.max(latestWalkAt ?? 0, set.completedAt.getTime());
          if (typeof set.distanceM === 'number' && set.distanceM > 0) {
            walkMeters += set.distanceM;
          } else {
            missingWalkDistance += 1;
          }
        }
        continue;
      }
      const lift = liftFromSetRow(set as RawSetRow);
      if (lift) {
        lifts.push(lift);
        // Labels and station keys are only unique inside a gym. An exercise
        // key or a different gym's equipment is not proof of this machine.
        if (
          gym &&
          session.gymId === gym.id &&
          set.gymEquipmentId &&
          set.gymEquipment &&
          activeEquipment.get(set.gymEquipmentId) ===
            machineKey(lift.station, lift.variant, lift.machineNumber) &&
          set.gymEquipment.machineKey === machineKey(lift.station, lift.variant, lift.machineNumber)
        ) {
          exactActiveGymLifts.push(lift);
        }
      }
    }

    // Previous finished-session result per physical machine. One or two valid
    // sets of one variant on one machine qualify; partial data (one set) is
    // kept so the next visit repeats that load instead of inventing a blank
    // or an increase, and only two qualifying sets can ever unlock a step up
    // (suggestion() enforces the two-set rule).
    const completeByStation = new Map<
      string,
      { variant: 'standard' | 'alternative'; machineNumber: string; sets: LiftSummary[] }
    >();
    for (const station of stations) {
      const stationSets = exactActiveGymLifts.filter((s) => s.station === station.id);
      if (stationSets.length === 0 || stationSets.length > SETS_PER_STATION) continue;
      const check = validateLiftSets(stationSets, { allowPartial: true });
      if (!check.ok) continue;
      completeByStation.set(station.id, {
        variant: stationSets[0]!.variant,
        machineNumber: stationSets[0]!.machineNumber,
        sets: stationSets.map((s) => ({ lb: s.lb, reps: s.reps, easy: s.easy })),
      });
    }
    for (const [station, result] of completeByStation) {
      const key = machineKey(
        station as (typeof stations)[number]['id'],
        result.variant,
        result.machineNumber,
      );
      if (!previousByKey.has(key)) {
        previousByKey.set(key, {
          key,
          sessionId: session.id,
          day: session.startedAt.getTime(),
          sets: result.sets,
        });
      }
    }

    // Manual walk records use the completion instant supplied by the form.
    // A walk ending just after midnight belongs to the chosen completion day.
    const eventAt =
      !lifts.length && latestWalkAt !== null ? latestWalkAt : session.startedAt.getTime();
    if (eventAt >= cutoff.getTime()) {
      weekSessions.push({
        key: session.importKey,
        sessionId: session.id,
        at: eventAt,
        localDate: session.localDate ?? null,
        sets: lifts,
        walkMeters,
        walkCount,
        missingWalkDistance,
      });
    }
  }

  const recentCardio: CardioRecentEntry[] = [];
  for (const session of cardioSessions) {
    let walkMeters = 0;
    let walkCount = 0;
    let missingWalkDistance = 0;
    const source = session.importKey ?? '';
    const imported =
      source.startsWith('native') ||
      source.startsWith('apple-health') ||
      source.startsWith('fit') ||
      source.startsWith('tcx') ||
      Boolean(session.notes?.includes('Apple Health'));
    for (const set of session.sets) {
      const activity =
        set.cardioActivity === 'walk' ||
        set.cardioActivity === 'treadmill' ||
        set.cardioActivity === 'bike' ||
        set.cardioActivity === 'elliptical'
          ? set.cardioActivity
          : null;
      if (set.exercise.name === 'Walking' || activity === 'walk') {
        walkCount += 1;
        if (typeof set.distanceM === 'number' && set.distanceM > 0) {
          walkMeters += set.distanceM;
        } else {
          missingWalkDistance += 1;
        }
      }
      if (typeof set.durationSec === 'number' && set.durationSec > 0) {
        recentCardio.push({
          sessionId: session.id,
          setId: set.id,
          at: set.completedAt.getTime(),
          localDate: session.localDate ?? null,
          timeZone: session.timeZone ?? null,
          datePrecision: session.datePrecision ?? null,
          activity,
          exerciseName: set.exercise.name,
          durationSec: set.durationSec,
          distanceM: typeof set.distanceM === 'number' && set.distanceM > 0 ? set.distanceM : null,
          enteredDistance: typeof set.enteredDistance === 'string' ? set.enteredDistance : null,
          enteredDistanceUnit:
            set.enteredDistanceUnit === 'mi' || set.enteredDistanceUnit === 'km'
              ? set.enteredDistanceUnit
              : null,
          source: imported ? 'imported' : 'manual',
        });
      }
    }
    if (walkCount === 0) continue;
    const at = session.finishedAt?.getTime() ?? session.startedAt.getTime();
    const inWindow =
      at >= cutoff.getTime() || (session.localDate ?? '') >= cutoff.toISOString().slice(0, 10);
    if (inWindow) {
      weekSessions.push({
        key: session.importKey,
        sessionId: session.id,
        at,
        localDate: session.localDate ?? null,
        sets: [],
        walkMeters,
        walkCount,
        missingWalkDistance,
      });
    }
  }
  recentCardio.sort((a, b) => b.at - a.at || a.setId.localeCompare(b.setId));
  // include machine-path manual walks/cardio (importKey machines:*) in recent
  for (const session of machineSessions) {
    for (const set of session.sets) {
      if (set.exercise.category !== 'CARDIO') continue;
      const durationSec = typeof set.durationSec === 'number' ? set.durationSec : null;
      if (!durationSec || durationSec <= 0) continue;
      const activity =
        (set as { cardioActivity?: string | null }).cardioActivity === 'walk' ||
        (set as { cardioActivity?: string | null }).cardioActivity === 'treadmill' ||
        (set as { cardioActivity?: string | null }).cardioActivity === 'bike' ||
        (set as { cardioActivity?: string | null }).cardioActivity === 'elliptical'
          ? (set as { cardioActivity: CardioRecentEntry['activity'] }).cardioActivity
          : null;
      recentCardio.push({
        sessionId: session.id,
        setId: set.id,
        at: set.completedAt.getTime(),
        localDate: session.localDate ?? null,
        timeZone: session.timeZone ?? null,
        datePrecision: session.datePrecision ?? null,
        activity,
        exerciseName: set.exercise.name,
        durationSec,
        distanceM: typeof set.distanceM === 'number' && set.distanceM > 0 ? set.distanceM : null,
        enteredDistance:
          typeof (set as { enteredDistance?: string | null }).enteredDistance === 'string'
            ? (set as { enteredDistance: string }).enteredDistance
            : null,
        enteredDistanceUnit: null,
        source: 'manual',
      });
    }
  }
  recentCardio.sort((a, b) => b.at - a.at || a.setId.localeCompare(b.setId));
  weekSessions.sort((a, b) => b.at - a.at);

  return {
    now,
    gym,
    gyms,
    ownerGeneration: user?.ownerGeneration ?? 1,
    setups,
    previous: [...previousByKey.values()],
    weekSessions,
    recentCardio: recentCardio.slice(0, 60),
    openCardioReviewCount,
    distanceUnit: cardioDistanceUnit({
      distanceUnit: user?.distanceUnit ?? null,
      unit: user?.unit ?? null,
    }),
    weights: weights.map((w) => ({
      at: w.measuredAt.getTime(),
      kg: w.weightKg,
      source: w.note?.includes('Apple Health') ? 'apple-health' : w.note ? 'other' : 'manual',
    })),
    waists: waists.map((w) => ({ at: w.measuredAt.getTime(), cm: w.valueCm })),
    finishedImportKeys,
  };
}

// Derived helper used by tests: local day of a session timestamp.
export function sessionLocalDay(at: number): string {
  return localDay(new Date(at));
}

export { pound };
