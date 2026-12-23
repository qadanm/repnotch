// Signed-in, read-only progress queries grouped by exact physical gear.
// Only the user's finished sessions are read. Physical identity is the active
// gym + GymEquipment.id; exercise names and legacy keys never infer a machine.
import { db } from '@/lib/db';
import {
  effortFromStored,
  isStationId,
  isVariant,
  kgToLb,
  normalizeMachineNumber,
  roundTo,
  stationIndex,
  variantName,
  type Effort,
  type StationId,
  type Variant,
} from '@/lib/machines';

export interface MachineProgressPoint {
  at: number;
  lb: number;
  reps: number;
  effort: Effort;
  // Phase 6 exact typed load as originally entered (canonical lb above is the
  // converted display value; typed stays primary when present).
  enteredWeight?: string | null;
  enteredUnit?: 'lb' | 'kg' | null;
}

export interface MachineProgressGroup {
  key: string;
  // Exact physical identity, or null for legacy/unknown equipment. Unknown
  // groups are displayed separately and never feed load suggestions.
  equipmentId: string | null;
  gymId: string | null;
  gymName: string | null;
  label: string | null;
  station: StationId | null;
  variant: Variant | null;
  machineNumber: string;
  alias?: string | null;
  unknown: boolean;
  unknownLabel?: string;
  points: MachineProgressPoint[];
}

export interface WalkProgressEntry {
  at: number;
  localDate?: string | null;
  distanceM: number | null;
  minutes: number | null;
  source: 'manual' | 'imported';
}

export interface CardioProgressEntry {
  at: number;
  localDate: string | null;
  datePrecision: string | null;
  timeZone: string | null;
  activity: 'walk' | 'treadmill' | 'bike' | 'elliptical' | null;
  exerciseName: string;
  durationSec: number;
  distanceM: number | null;
  enteredDistance: string | null;
  enteredDistanceUnit: 'mi' | 'km' | null;
  source: 'manual' | 'imported';
}

export interface MachineProgressData {
  machines: MachineProgressGroup[];
  walks: WalkProgressEntry[];
  cardio: CardioProgressEntry[];
}

function exactStationVariant(
  station: string | null,
  variant: string | null,
): {
  station: StationId;
  variant: Variant;
} | null {
  if (station && variant && isStationId(station) && isVariant(variant)) {
    return { station, variant };
  }
  return null;
}

export async function loadMachineProgress(
  userId: string,
  requestedGymId?: string | null,
): Promise<MachineProgressData> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { activeGymId: true },
  });
  const gyms = await db.gym.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    take: 50,
    select: { id: true, name: true },
  });
  const activeGym =
    gyms.find((gym) => gym.id === (requestedGymId ?? user?.activeGymId)) ?? gyms[0] ?? null;

  const [sets, walkSets, cardioSets] = await Promise.all([
    db.set.findMany({
      where: {
        session: {
          userId,
          finishedAt: { not: null },
          // Progress is scoped to the selected gym's verified sessions plus
          // gym-less legacy rows (shown as unknown, never inferred as exact).
          // Sets from another gym are never relabeled as unknown here.
          ...(activeGym ? { OR: [{ gymId: activeGym.id }, { gymId: null }] } : { gymId: null }),
        },
        exercise: { category: { not: 'CARDIO' } },
      },
      orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      select: {
        completedAt: true,
        weight: true,
        reps: true,
        rir: true,
        notes: true,
        enteredWeight: true,
        enteredUnit: true,
        exercise: { select: { name: true, machineKey: true } },
        session: { select: { gymId: true } },
        gymEquipment: {
          select: {
            id: true,
            gymId: true,
            machineKey: true,
            machineStation: true,
            machineVariant: true,
            machineNumber: true,
            name: true,
            alias: true,
            archivedAt: true,
          },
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
        session: { select: { importKey: true, notes: true, localDate: true } },
      },
    }),
    db.set.findMany({
      where: {
        session: { userId, finishedAt: { not: null } },
        OR: [{ durationSec: { not: null } }, { exercise: { category: 'CARDIO' } }],
      },
      orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      select: {
        completedAt: true,
        durationSec: true,
        distanceM: true,
        cardioActivity: true,
        enteredDistance: true,
        enteredDistanceUnit: true,
        exercise: { select: { name: true, category: true } },
        session: {
          select: {
            importKey: true,
            notes: true,
            localDate: true,
            timeZone: true,
            datePrecision: true,
          },
        },
      },
    }),
  ]);

  const byKey = new Map<string, MachineProgressGroup>();
  for (const set of sets) {
    const equipment = set.gymEquipment;
    const identity =
      equipment &&
      activeGym &&
      set.session.gymId === activeGym.id &&
      equipment.gymId === activeGym.id
        ? exactStationVariant(equipment.machineStation, equipment.machineVariant)
        : null;
    let group: MachineProgressGroup;
    if (!equipment || !identity || !activeGym) {
      const unknownKey = `unknown:${set.exercise.name}`;
      group =
        byKey.get(unknownKey) ??
        ({
          key: unknownKey,
          equipmentId: null,
          gymId: null,
          gymName: null,
          label: null,
          station: null,
          variant: null,
          machineNumber: '',
          unknown: true,
          unknownLabel: set.exercise.name,
          points: [],
        } satisfies MachineProgressGroup);
      byKey.set(unknownKey, group);
    } else {
      const key = `equipment:${activeGym.id}:${equipment.id}`;
      group =
        byKey.get(key) ??
        ({
          key,
          equipmentId: equipment.id,
          gymId: activeGym.id,
          gymName: activeGym.name,
          label: equipment.alias?.trim() || equipment.name,
          alias: equipment.alias,
          station: identity.station,
          variant: identity.variant,
          machineNumber: normalizeMachineNumber(equipment.machineNumber ?? ''),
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
      enteredWeight: set.enteredWeight ?? null,
      enteredUnit: set.enteredUnit === 'lb' || set.enteredUnit === 'kg' ? set.enteredUnit : null,
    });
  }

  const machines = [...byKey.values()].sort((a, b) => {
    if (a.unknown !== b.unknown) return a.unknown ? 1 : -1;
    if (!a.station || !b.station || !a.variant || !b.variant) {
      return (a.unknownLabel ?? '').localeCompare(b.unknownLabel ?? '');
    }
    return (
      stationIndex(a.station) - stationIndex(b.station) ||
      variantName(a.station, a.variant).localeCompare(variantName(b.station, b.variant)) ||
      (a.label ?? '').localeCompare(b.label ?? '') ||
      a.machineNumber.localeCompare(b.machineNumber)
    );
  });

  const walks: WalkProgressEntry[] = walkSets.map((set) => {
    const source = set.session.importKey ?? '';
    const imported =
      source.startsWith('native') ||
      source.startsWith('apple-health') ||
      source.startsWith('fit') ||
      source.startsWith('tcx') ||
      Boolean(set.session.notes?.includes('Apple Health')) ||
      Boolean(set.notes?.includes('Apple Health'));
    return {
      at: set.completedAt.getTime(),
      localDate: set.session.localDate ?? null,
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

  const cardio: CardioProgressEntry[] = cardioSets
    .filter((set) => set.durationSec != null && set.durationSec > 0)
    .map((set) => {
      const source = set.session.importKey ?? '';
      const imported =
        source.startsWith('native') ||
        source.startsWith('apple-health') ||
        source.startsWith('fit') ||
        source.startsWith('tcx') ||
        Boolean(set.session.notes?.includes('Apple Health'));
      const explicit =
        set.cardioActivity === 'walk' ||
        set.cardioActivity === 'treadmill' ||
        set.cardioActivity === 'bike' ||
        set.cardioActivity === 'elliptical'
          ? set.cardioActivity
          : null;
      const legacyMachineWalk =
        !explicit &&
        set.session.importKey?.startsWith('machines:') &&
        set.exercise.name === 'Walking'
          ? ('walk' as const)
          : null;
      return {
        at: set.completedAt.getTime(),
        localDate: set.session.localDate ?? null,
        datePrecision: set.session.datePrecision ?? null,
        timeZone: set.session.timeZone ?? null,
        activity: explicit ?? legacyMachineWalk,
        exerciseName: set.exercise.name,
        durationSec: set.durationSec ?? 0,
        distanceM:
          typeof set.distanceM === 'number' && Number.isFinite(set.distanceM) && set.distanceM > 0
            ? set.distanceM
            : null,
        enteredDistance:
          typeof set.enteredDistance === 'string' && set.enteredDistance.trim() !== ''
            ? set.enteredDistance
            : null,
        enteredDistanceUnit:
          set.enteredDistanceUnit === 'mi' || set.enteredDistanceUnit === 'km'
            ? set.enteredDistanceUnit
            : null,
        source: imported ? 'imported' : 'manual',
      } satisfies CardioProgressEntry;
    });

  return { machines, walks, cardio };
}
