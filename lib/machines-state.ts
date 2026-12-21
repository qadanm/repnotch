// ============================================================
// Machine Day draft reducer - pure, deterministic, no DOM or DB
// ============================================================
// One unfinished workout per account is kept as a MachineDraft record in
// IndexedDB. Every transition here is synchronous and pure so it can be
// tested without a browser; the client controller persists each accepted
// transition through the account-scoped store (lib/machines-store.ts).

import {
  REST_MS,
  SETS_PER_STATION,
  STATION_IDS,
  exerciseMachineKey,
  isStationId,
  isVariant,
  machineKey,
  nextIncompleteStation,
  roundTo,
  stationCounts,
  stationIndex,
  validateLiftSets,
  type Lift,
  type LiftSummary,
  type MachineSetupRecord,
  type PreviousResult,
  type StationId,
  type Variant,
} from '@/lib/machines';
import { loadProposal } from '@/lib/machines-proposal';

export interface Entry {
  readonly lb: string;
  readonly reps: string;
  readonly easy: boolean;
}

export interface DraftSet extends Lift {
  // Local id for React keys and for safe selection of the exact set to undo.
  readonly localId: string;
}

export interface MachineDraft {
  // Operation UUID of the workout, allocated once at Start and reused as the
  // finished session's import key and outbox operation id.
  readonly id: string;
  readonly startedAt: number;
  readonly sets: readonly DraftSet[];
  // One chosen variant per station for this session.
  readonly variants: Partial<Record<StationId, Variant>>;
  // Chosen physical machine number per station variant.
  readonly machines: Partial<Record<string, string>>;
  // Plan order, changed when an occupied station is moved to the end.
  readonly order: readonly StationId[];
  readonly current: StationId;
  readonly restEndsAt: number | null;
  readonly entry: Entry;
  readonly entryStation: StationId | null;
}

export type MachineAction =
  | { type: 'SET_ENTRY'; field: keyof Entry; value: string | boolean }
  | {
      type: 'SELECT_STATION';
      station: StationId;
      entry: Entry;
    }
  | {
      type: 'SWAP_VARIANT';
      station: StationId;
      variant: Variant;
      entry: Entry;
    }
  | { type: 'SET_MACHINE'; station: StationId; machineNumber: string; entry: Entry }
  | {
      type: 'LOG_SET';
      station: StationId;
      variant: Variant;
      machineNumber: string;
      lb: number;
      reps: number;
      easy: boolean;
      at: number;
      localId: string;
      // Prefill for the station selected next, computed by the controller.
      nextEntry: Entry | null;
    }
  | { type: 'UNDO_LAST'; localId?: string }
  | { type: 'EXTEND_REST'; now: number }
  | { type: 'SKIP_REST' }
  | {
      type: 'MOVE_TO_END';
      station: StationId;
      nextEntry: Entry | null;
    }
  | { type: 'CLEAR_OCCUPIED_NOTICE' }
  | {
      type: 'RESTORE_ORDER';
      order: readonly StationId[];
      current: StationId;
      entry: Entry;
    };

export function newDraft(id: string, now: number): MachineDraft {
  return {
    id,
    startedAt: now,
    sets: [],
    variants: {},
    machines: {},
    order: [...STATION_IDS],
    current: STATION_IDS[0]!,
    restEndsAt: null,
    entry: { lb: '', reps: '10', easy: false },
    entryStation: null,
  };
}

export function formatEntryNumber(value: number): string {
  return String(roundTo(value, 2));
}

export function chosenVariant(draft: MachineDraft, station: StationId): Variant {
  const stationSets = draft.sets.filter((s) => s.station === station);
  if (stationSets.length > 0) return stationSets[0]!.variant;
  return draft.variants[station] ?? 'standard';
}

export function chosenMachineNumber(
  draft: MachineDraft,
  station: StationId,
  variant: Variant,
): string {
  const stationSets = draft.sets.filter((s) => s.station === station);
  if (stationSets.length > 0) return stationSets[0]!.machineNumber;
  return draft.machines[exerciseMachineKey(station, variant)] ?? '';
}

export function stationSetsOf(draft: MachineDraft, station: StationId): DraftSet[] {
  return draft.sets.filter((s) => s.station === station);
}

export function draftComplete(draft: MachineDraft): boolean {
  return validateLiftSets(draft.sets).ok;
}

export function isDraftStale(draft: MachineDraft, now: number): boolean {
  return now - draft.startedAt >= 24 * 60 * 60 * 1000;
}

export function canLogAt(draft: MachineDraft, now: number): boolean {
  const first = draft.sets[0]?.at ?? draft.startedAt;
  return now - first <= 24 * 60 * 60 * 1000 && now >= draft.startedAt - 60_000;
}

export function restRemainingMs(draft: Pick<MachineDraft, 'restEndsAt'>, now: number): number {
  if (draft.restEndsAt == null) return 0;
  return Math.max(0, draft.restEndsAt - now);
}

export function formatRest(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export interface PrefillContext {
  readonly previous?: Pick<PreviousResult, 'sets'> | null;
  readonly setup?: Pick<MachineSetupRecord, 'stepLb' | 'stackPinsLb'> | null;
}

// Defaults for the weight, reps and effort inputs of a station:
// - with one set already logged, repeat that set's load and reps (never
//   silently raise the load between sets);
// - before the first set, use the previous completed session for this exact
//   physical machine/variant: suggested load, last reps, or blank weight on a
//   first visit (no fabricated starting load).
export function prefillEntry(
  draft: MachineDraft,
  station: StationId,
  variant: Variant,
  context: PrefillContext = {},
): Entry {
  const stationSets = draft.sets.filter((s) => s.station === station);
  const lastOnStation = stationSets.at(-1);
  if (lastOnStation) {
    return {
      lb: formatEntryNumber(lastOnStation.lb),
      reps: String(lastOnStation.reps),
      easy: false,
    };
  }
  const previous = context.previous;
  const proposal = previous
    ? loadProposal(
        previous.sets,
        {
          stepLb: context.setup?.stepLb ?? null,
          stackPinsLb: context.setup?.stackPinsLb ?? [],
        },
        machineKey(station, variant, chosenMachineNumber(draft, station, variant)),
      )
    : null;
  const last = previous?.sets.at(-1);
  return {
    lb: proposal && proposal.lb != null ? formatEntryNumber(proposal.lb) : '',
    reps: last ? String(last.reps) : '10',
    easy: false,
  };
}

export function machineSetupFor(
  setups: readonly MachineSetupRecord[],
  station: StationId,
  variant: Variant,
  machineNumber: string,
): MachineSetupRecord | null {
  const key = machineKey(station, variant, machineNumber);
  return setups.find((s) => s.key === key) ?? null;
}

export function previousFor(
  previous: readonly PreviousResult[],
  station: StationId,
  variant: Variant,
  machineNumber: string,
): PreviousResult | null {
  const key = machineKey(station, variant, machineNumber);
  return previous.find((p) => p.key === key) ?? null;
}

export function entryValidationError(entry: Pick<Entry, 'lb' | 'reps'>): 'weight' | 'reps' | null {
  const lbText = entry.lb.trim();
  const repsText = entry.reps.trim();
  if (lbText === '' || !/^\d+(?:\.\d+)?$/.test(lbText)) return 'weight';
  const lb = Number(lbText);
  if (!Number.isFinite(lb) || lb <= 0 || lb > 1102) return 'weight';
  if (!/^\d+$/.test(repsText)) return 'reps';
  const reps = Number(repsText);
  if (!Number.isInteger(reps) || reps < 1 || reps > 100) return 'reps';
  return null;
}

export function parseEntry(entry: Pick<Entry, 'lb' | 'reps'>): {
  lb: number;
  reps: number;
} | null {
  if (entryValidationError(entry)) return null;
  return { lb: Number(entry.lb.trim()), reps: Number(entry.reps.trim()) };
}

function orderPosition(order: readonly StationId[], station: StationId): number {
  const index = order.indexOf(station);
  return index === -1 ? stationIndex(station) : index;
}

export function machineReducer(draft: MachineDraft, action: MachineAction): MachineDraft {
  switch (action.type) {
    case 'SET_ENTRY':
      return {
        ...draft,
        entry: { ...draft.entry, [action.field]: action.value } as Entry,
      };

    case 'SELECT_STATION':
      if (!isStationId(action.station)) return draft;
      return {
        ...draft,
        current: action.station,
        entry: action.entry,
        entryStation: action.station,
      };

    case 'SWAP_VARIANT': {
      if (!isStationId(action.station) || !isVariant(action.variant)) return draft;
      // After set one, switching variant requires undoing the station's sets.
      if (draft.sets.some((s) => s.station === action.station)) return draft;
      const variant = action.variant;
      return {
        ...draft,
        variants: { ...draft.variants, [action.station]: variant },
        current: action.station,
        entry: action.entry,
        entryStation: action.station,
      };
    }

    case 'SET_MACHINE': {
      if (!isStationId(action.station)) return draft;
      const variant = chosenVariant(draft, action.station);
      if (draft.sets.some((s) => s.station === action.station)) return draft;
      return {
        ...draft,
        machines: {
          ...draft.machines,
          [exerciseMachineKey(action.station, variant)]: action.machineNumber,
        },
        current: action.station,
        entry: action.entry,
        entryStation: action.station,
      };
    }

    case 'LOG_SET': {
      if (!isStationId(action.station) || !isVariant(action.variant)) return draft;
      const stationSets = draft.sets.filter((s) => s.station === action.station);
      if (stationSets.length >= SETS_PER_STATION) return draft;
      // One variant and one physical machine per station per session.
      if (stationSets.some((s) => s.variant !== action.variant)) return draft;
      if (stationSets.some((s) => s.machineNumber !== action.machineNumber)) return draft;
      const set: DraftSet = {
        localId: action.localId,
        station: action.station,
        variant: action.variant,
        machineNumber: action.machineNumber,
        lb: action.lb,
        reps: action.reps,
        easy: action.easy,
        at: action.at,
      };
      const sets = [...draft.sets, set];
      const variants = { ...draft.variants, [action.station]: action.variant };
      const machines = {
        ...draft.machines,
        [exerciseMachineKey(action.station, action.variant)]: action.machineNumber,
      };
      const counts = stationCounts(sets);
      const newCount = counts[action.station] ?? 0;
      let current = action.station;
      let entry: Entry = {
        lb: formatEntryNumber(set.lb),
        reps: String(set.reps),
        easy: false,
      };
      let entryStation: StationId | null = action.station;

      if (newCount >= SETS_PER_STATION) {
        const next = nextIncompleteStation(
          counts,
          draft.order,
          orderPosition(draft.order, action.station),
        );
        if (next) {
          current = next;
          entry = action.nextEntry ?? { lb: '', reps: '10', easy: false };
          entryStation = next;
        }
      }
      return {
        ...draft,
        sets,
        variants,
        machines,
        current,
        entry,
        entryStation,
        restEndsAt: action.at + REST_MS,
      };
    }

    case 'UNDO_LAST': {
      const last = draft.sets.at(-1);
      if (!last) return draft;
      if (action.localId && last.localId !== action.localId) return draft;
      const sets = draft.sets.slice(0, -1);
      return {
        ...draft,
        sets,
        variants: { ...draft.variants, [last.station]: last.variant },
        machines: {
          ...draft.machines,
          [exerciseMachineKey(last.station, last.variant)]: last.machineNumber,
        },
        current: last.station,
        entry: {
          lb: formatEntryNumber(last.lb),
          reps: String(last.reps),
          easy: last.easy === true,
        },
        entryStation: last.station,
        // Cancel the removed set's timer.
        restEndsAt: null,
      };
    }

    case 'EXTEND_REST': {
      if (draft.restEndsAt == null) return draft;
      const base = Math.max(action.now, draft.restEndsAt);
      return { ...draft, restEndsAt: base + 30_000 };
    }

    case 'SKIP_REST':
      return draft.restEndsAt == null ? draft : { ...draft, restEndsAt: null };

    case 'MOVE_TO_END': {
      if (!isStationId(action.station)) return draft;
      // A finished station stays where it is, and there is nothing to defer
      // when no other unfinished station can come forward (no empty retry).
      if (stationSetsOf(draft, action.station).length >= SETS_PER_STATION) return draft;
      const order = [...draft.order.filter((s) => s !== action.station), action.station];
      const counts = stationCounts(draft.sets);
      const next = nextIncompleteStation(counts, order, order.indexOf(action.station));
      if (!next || next === action.station) return draft;
      return {
        ...draft,
        order,
        current: next,
        entry: action.nextEntry ?? { lb: '', reps: '10', easy: false },
        entryStation: next,
      };
    }

    case 'RESTORE_ORDER': {
      // Undo a deferral: restores only the plan order, current station and
      // typed entry; logged sets, rest timer and photos stay untouched.
      const order = action.order.filter(isStationId);
      if (
        order.length !== STATION_IDS.length ||
        new Set(order).size !== STATION_IDS.length ||
        !isStationId(action.current) ||
        !order.includes(action.current)
      ) {
        return draft;
      }
      return {
        ...draft,
        order,
        current: action.current,
        entry: action.entry,
        entryStation: action.current,
      };
    }

    case 'CLEAR_OCCUPIED_NOTICE':
      return draft;

    default:
      return draft;
  }
}

// Resolves the first unfinished station in the plan order, used when opening
// or reconciling a draft. Returns null when every station is complete.
export function firstIncomplete(
  order: readonly StationId[],
  counts: Readonly<Record<StationId, number>>,
): StationId | null {
  for (const station of order) {
    if ((counts[station] ?? 0) < SETS_PER_STATION) return station;
  }
  return null;
}

// Builds a complete-session lift summary for one station from its draft sets.
export function liftSummaryOf(sets: readonly DraftSet[]): LiftSummary[] {
  return sets.map((s) => ({ lb: s.lb, reps: s.reps, easy: s.easy }));
}
