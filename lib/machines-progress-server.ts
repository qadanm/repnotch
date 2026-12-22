// Signed-in, read-only progress queries grouped by exact physical machine.
// Only the user's finished sessions are read; canonical kilograms are converted
// to display pounds at this boundary. Missing history is never zero-filled.
import { db } from '@/lib/db';
import {
  effortFromStored,
  exerciseMachineKey,
  isStationId,
  isVariant,
  kgToLb,
  machineKey,
  normalizeMachineNumber,
  roundTo,
  stationIndex,
  stationVariantByName,
  type Effort,
  type StationId,
  type Variant,
} from '@/lib/machines';

export interface MachineProgressPoint {
  at: number;
  lb: number;
  reps: number;
  effort: Effort;
}

export interface MachineProgressGroup {
  key: string;
  station: StationId;
  variant: Variant;
  machineNumber: string;
  points: MachineProgressPoint[];
}

export interface WalkProgressEntry {
  at: number;
  distanceM: number | null;
  minutes: number | null;
  source: 'manual' | 'imported';
}

export interface MachineProgressData {
  machines: MachineProgressGroup[];
  walks: WalkProgressEntry[];
}

function identityFor(exercise: { name: string; machineKey: string | null }): {
  station: StationId;
  variant: Variant;
} | null {
  if (exercise.machineKey) {
    const [station, variant, ...rest] = exercise.machineKey.split(':');
    if (rest.length === 0 && isStationId(station) && isVariant(variant)) {
      return { station, variant };
    }
  }
  return stationVariantByName(exercise.name);
}

export async function loadMachineProgress(userId: string): Promise<MachineProgressData> {
  const [sets, walkSets] = await Promise.all([
    db.set.findMany({
      where: {
        session: { userId, finishedAt: { not: null } },
        exercise: { category: { not: 'CARDIO' } },
      },
      orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      select: {
        completedAt: true,
        weight: true,
        reps: true,
        rir: true,
        notes: true,
        exercise: { select: { name: true, machineKey: true } },
        gymEquipment: {
          select: { machineKey: true, machineNumber: true },
        },
      },
    }),
    db.set.findMany({
      where: {
        session: { userId, finishedAt: { not: null } },
        exercise: { name: 'Walking', category: 'CARDIO' },
      },
      orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      select: {
        completedAt: true,
        distanceM: true,
        durationSec: true,
        notes: true,
        session: { select: { importKey: true, notes: true } },
      },
    }),
  ]);

  const byKey = new Map<string, MachineProgressGroup>();
  for (const set of sets) {
    const identity = identityFor(set.exercise);
    if (!identity) continue;
    let machineNumber = '';
    if (set.gymEquipment?.machineNumber != null) {
      machineNumber = normalizeMachineNumber(set.gymEquipment.machineNumber);
    } else if (set.gymEquipment?.machineKey) {
      const parts = set.gymEquipment.machineKey.split(':');
      if (parts.length === 3) machineNumber = normalizeMachineNumber(parts[2]);
    }
    const key = machineKey(identity.station, identity.variant, machineNumber);
    const group =
      byKey.get(key) ??
      ({
        key,
        station: identity.station,
        variant: identity.variant,
        machineNumber,
        points: [],
      } satisfies MachineProgressGroup);
    group.points.push({
      at: set.completedAt.getTime(),
      lb: roundTo(kgToLb(set.weight), 2),
      reps: set.reps,
      effort: effortFromStored({ rir: set.rir, notes: set.notes }),
    });
    byKey.set(key, group);
  }

  const machines = [...byKey.values()].sort(
    (a, b) =>
      stationIndex(a.station) - stationIndex(b.station) ||
      exerciseMachineKey(a.station, a.variant).localeCompare(
        exerciseMachineKey(b.station, b.variant),
      ) ||
      a.machineNumber.localeCompare(b.machineNumber),
  );

  const walks: WalkProgressEntry[] = walkSets.map((set) => {
    const imported =
      Boolean(set.session.notes?.includes('Apple Health')) ||
      Boolean(set.notes?.includes('Apple Health'));
    return {
      at: set.completedAt.getTime(),
      distanceM:
        typeof set.distanceM === 'number' && Number.isFinite(set.distanceM) && set.distanceM > 0
          ? set.distanceM
          : null,
      minutes:
        typeof set.durationSec === 'number' && set.durationSec > 0
          ? Math.round((set.durationSec / 60) * 10) / 10
          : null,
      source: imported ? 'imported' : 'manual',
    };
  });

  return { machines, walks };
}
