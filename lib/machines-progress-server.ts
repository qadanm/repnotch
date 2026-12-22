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
  // Exact physical identity, or null for legacy/unknown equipment. Unknown
  // groups are displayed separately and never feed load suggestions.
  station: StationId | null;
  variant: Variant | null;
  machineNumber: string;
  unknown: boolean;
  unknownLabel?: string;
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

function parseExactExerciseIdentity(machineKey: string | null): {
  station: StationId;
  variant: Variant;
} | null {
  if (!machineKey) return null;
  const [station, variant, ...rest] = machineKey.split(':');
  if (rest.length === 0 && isStationId(station) && isVariant(variant)) {
    return { station, variant };
  }
  return null;
}

function parseExactEquipmentKey(machineKey: string | null): {
  station: StationId;
  variant: Variant;
  machineNumber: string;
} | null {
  if (!machineKey) return null;
  const [station, variant, number, ...rest] = machineKey.split(':');
  if (rest.length > 0 || !isStationId(station) || !isVariant(variant)) return null;
  const machineNumber = normalizeMachineNumber(number ?? '');
  return { station, variant, machineNumber };
}

// Exact identity comes only from stored machine keys. Exercise names are never
// treated as proof of a physical machine; older sets without exact keys go to
// a separate unknown-identity bucket for their exercise name.
function identityFor(
  exercise: { name: string; machineKey: string | null },
  equipmentKey: string | null,
): { station: StationId; variant: Variant; machineNumber: string } | null {
  const fromExercise = parseExactExerciseIdentity(exercise.machineKey);
  const fromEquipment = parseExactEquipmentKey(equipmentKey);
  if (fromExercise) {
    return {
      station: fromExercise.station,
      variant: fromExercise.variant,
      machineNumber: fromEquipment ? fromEquipment.machineNumber : '',
    };
  }
  if (fromEquipment) return fromEquipment;
  return null;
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
    const identity = identityFor(set.exercise, set.gymEquipment?.machineKey ?? null);
    let group: MachineProgressGroup;
    if (!identity) {
      const unknownKey = `unknown:${set.exercise.name}`;
      group =
        byKey.get(unknownKey) ??
        ({
          key: unknownKey,
          station: null,
          variant: null,
          machineNumber: '',
          unknown: true,
          unknownLabel: set.exercise.name,
          points: [],
        } satisfies MachineProgressGroup);
      byKey.set(unknownKey, group);
    } else {
      let machineNumber = identity.machineNumber;
      if (set.gymEquipment?.machineNumber != null) {
        machineNumber = normalizeMachineNumber(set.gymEquipment.machineNumber);
      }
      const key = machineKey(identity.station, identity.variant, machineNumber);
      group =
        byKey.get(key) ??
        ({
          key,
          station: identity.station,
          variant: identity.variant,
          machineNumber,
          unknown: false,
          points: [],
        } satisfies MachineProgressGroup);
      byKey.set(key, group);
    }
    group.points.push({
      at: set.completedAt.getTime(),
      lb: roundTo(kgToLb(set.weight), 2),
      reps: set.reps,
      effort: effortFromStored({ rir: set.rir, notes: set.notes }),
    });
  }

  const machines = [...byKey.values()].sort((a, b) => {
    if (a.unknown !== b.unknown) return a.unknown ? 1 : -1;
    if (!a.station || !b.station || !a.variant || !b.variant) {
      return (a.unknownLabel ?? '').localeCompare(b.unknownLabel ?? '');
    }
    return (
      stationIndex(a.station) - stationIndex(b.station) ||
      exerciseMachineKey(a.station, a.variant).localeCompare(
        exerciseMachineKey(b.station, b.variant),
      ) ||
      a.machineNumber.localeCompare(b.machineNumber)
    );
  });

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
