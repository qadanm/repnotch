// ============================================================
// Machine Day - pure domain logic (client and server safe)
// ============================================================
// Everything here is deterministic and free of DOM, database and Node
// imports: the page, the tracker reducer, the API routes and the tests all
// share these rules.
//
// Units: GymCoach stores kilograms, centimeters, meters and seconds. Machine
// Day displays pounds, inches and miles for its default imperial experience,
// converting only at the edges. One pound is exactly 0.45359237 kg, one inch
// is exactly 2.54 cm and one mile is exactly 1609.344 m.

import { nextPin } from './machines-decisions.mjs';

import { dateKeyInTimeZone } from './history-calendar';

export const STATION_IDS = [
  'leg-press',
  'chest-press',
  'lat-pulldown',
  'seated-row',
  'seated-leg-curl',
  'shoulder-press',
  'biceps-curl',
  'triceps-extension',
] as const;

export type StationId = (typeof STATION_IDS)[number];

export const VARIANTS = ['standard', 'alternative'] as const;
export type Variant = (typeof VARIANTS)[number];

export type StationMuscleGroup =
  | 'QUADS'
  | 'CHEST'
  | 'BACK_WIDTH'
  | 'BACK_THICKNESS'
  | 'HAMSTRINGS'
  | 'SHOULDERS_FRONT'
  | 'BICEPS'
  | 'TRICEPS';

export type StationCategory = 'COMPOUND' | 'ISOLATION';

export interface StationVariant {
  readonly id: Variant;
  // Display label for the exercise. Stable identity is station + variant, so
  // this label can change without breaking history.
  readonly name: string;
  readonly cue: string;
  readonly equipmentType: 'MACHINE' | 'CABLE';
}

export interface Station {
  readonly id: StationId;
  readonly index: number;
  readonly muscleGroup: StationMuscleGroup;
  readonly category: StationCategory;
  readonly variants: readonly [StationVariant, StationVariant];
}

export const stations: readonly Station[] = [
  {
    id: 'leg-press',
    index: 0,
    muscleGroup: 'QUADS',
    category: 'COMPOUND',
    variants: [
      {
        id: 'standard',
        name: 'Leg press',
        cue: 'Keep your hips against the pad and knees in line with your toes.',
        equipmentType: 'MACHINE',
      },
      {
        id: 'alternative',
        name: 'Horizontal leg press',
        cue: 'Settle your back on the pad and press through your whole foot.',
        equipmentType: 'MACHINE',
      },
    ],
  },
  {
    id: 'chest-press',
    index: 1,
    muscleGroup: 'CHEST',
    category: 'COMPOUND',
    variants: [
      {
        id: 'standard',
        name: 'Chest press',
        cue: 'Set the handles near mid-chest. Keep your back supported.',
        equipmentType: 'MACHINE',
      },
      {
        id: 'alternative',
        name: 'Converging chest press',
        cue: 'Set the handles near mid-chest and press forward until they nearly meet.',
        equipmentType: 'MACHINE',
      },
    ],
  },
  {
    id: 'lat-pulldown',
    index: 2,
    muscleGroup: 'BACK_WIDTH',
    category: 'COMPOUND',
    variants: [
      {
        id: 'standard',
        name: 'Lat pulldown',
        cue: 'Secure the thigh pad and pull toward your upper chest.',
        equipmentType: 'MACHINE',
      },
      {
        id: 'alternative',
        name: 'Neutral-grip pulldown',
        cue: 'Secure the thigh pad and use the parallel handles.',
        equipmentType: 'MACHINE',
      },
    ],
  },
  {
    id: 'seated-row',
    index: 3,
    muscleGroup: 'BACK_THICKNESS',
    category: 'COMPOUND',
    variants: [
      {
        id: 'standard',
        name: 'Seated row',
        cue: 'Reach comfortably and draw your elbows back without rocking.',
        equipmentType: 'MACHINE',
      },
      {
        id: 'alternative',
        name: 'Chest-supported row',
        cue: 'Rest your chest on the pad and row your elbows back without lifting.',
        equipmentType: 'MACHINE',
      },
    ],
  },
  {
    id: 'seated-leg-curl',
    index: 4,
    muscleGroup: 'HAMSTRINGS',
    category: 'ISOLATION',
    variants: [
      {
        id: 'standard',
        name: 'Seated leg curl',
        cue: 'Line up your knees with the pivot and place the roller above your heels.',
        equipmentType: 'MACHINE',
      },
      {
        id: 'alternative',
        name: 'Lying leg curl',
        cue: 'Lie face down with knees just off the pad and the roller above your heels.',
        equipmentType: 'MACHINE',
      },
    ],
  },
  {
    id: 'shoulder-press',
    index: 5,
    muscleGroup: 'SHOULDERS_FRONT',
    category: 'COMPOUND',
    variants: [
      {
        id: 'standard',
        name: 'Shoulder press',
        cue: 'Start at shoulder height and keep your back against the pad.',
        equipmentType: 'MACHINE',
      },
      {
        id: 'alternative',
        name: 'Neutral-grip shoulder press',
        cue: 'Start at shoulder height with palms facing each other and back against the pad.',
        equipmentType: 'MACHINE',
      },
    ],
  },
  {
    id: 'biceps-curl',
    index: 6,
    muscleGroup: 'BICEPS',
    category: 'ISOLATION',
    variants: [
      {
        id: 'standard',
        name: 'Biceps curl machine',
        cue: 'Align your elbows with the pivot and keep your upper arms still.',
        equipmentType: 'MACHINE',
      },
      {
        id: 'alternative',
        name: 'Cable curl',
        cue: 'Use a low pulley and keep your elbows by your sides.',
        equipmentType: 'CABLE',
      },
    ],
  },
  {
    id: 'triceps-extension',
    index: 7,
    muscleGroup: 'TRICEPS',
    category: 'ISOLATION',
    variants: [
      {
        id: 'standard',
        name: 'Triceps extension machine',
        cue: 'Align your elbows with the pivot and keep your shoulders relaxed.',
        equipmentType: 'MACHINE',
      },
      {
        id: 'alternative',
        name: 'Cable pushdown',
        cue: 'Use a high pulley and keep elbows close to your sides.',
        equipmentType: 'CABLE',
      },
    ],
  },
];

// Names written by the starter prototype before station/variant identity was
// stored. They are read-only aliases for early history, never accepted as new
// input identity.
const LEGACY_NAME_ALIASES: Readonly<Record<string, { station: StationId; variant: Variant }>> = {
  'Biceps curl': { station: 'biceps-curl', variant: 'standard' },
  'Triceps extension': { station: 'triceps-extension', variant: 'standard' },
};

export const MILE_M = 1609.344;
export const POUND_KG = 0.45359237;
export const INCH_CM = 2.54;

// Kept as short aliases used by earlier tests and callers.
export const mile = MILE_M;
export const pound = POUND_KG;

export const SETS_PER_STATION = 2;
export const TOTAL_STATIONS = 8;
export const TOTAL_SETS = SETS_PER_STATION * TOTAL_STATIONS;
export const REST_MS = 90_000;
export const TARGET_REPS_MIN = 10;
export const TARGET_REPS_MAX = 12;
export const MAX_LB = 1102;
export const MAX_REPS = 100;
export const MAX_STEP_PERCENT = 0.1;
export const MAX_SESSION_SPAN_MS = 24 * 60 * 60 * 1000;
export const FUTURE_SKEW_MS = 5 * 60 * 1000;
// A stale draft may be finished as recorded for this long. Older timestamps
// are refused so a clock or backfill error cannot rewrite far history.
export const MAX_STALE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_WALK_MILES = 100;
export const MAX_WALK_MINUTES = 1440;
export const MIN_WALK_MILES = 0.01;

export function lbToKg(lb: number): number {
  return lb * POUND_KG;
}

export function kgToLb(kg: number): number {
  return kg / POUND_KG;
}

export function inchesToCm(inches: number): number {
  return inches * INCH_CM;
}

export function cmToInches(cm: number): number {
  return cm / INCH_CM;
}

export function milesToMeters(miles: number): number {
  return miles * MILE_M;
}

export function metersToMiles(meters: number): number {
  return meters / MILE_M;
}

export function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function isStationId(value: unknown): value is StationId {
  return typeof value === 'string' && (STATION_IDS as readonly string[]).includes(value);
}

export function isVariant(value: unknown): value is Variant {
  return value === 'standard' || value === 'alternative';
}

export function getStation(id: StationId): Station {
  const station = stations.find((s) => s.id === id);
  if (!station) throw new Error(`Unknown station: ${id}`);
  return station;
}

export function getVariant(station: StationId, variant: Variant): StationVariant {
  return getStation(station).variants[variant === 'standard' ? 0 : 1];
}

export function variantName(station: StationId, variant: Variant): string {
  return getVariant(station, variant).name;
}

export function stationIndex(id: StationId): number {
  return getStation(id).index;
}

export function machineNumberPattern(value: string): boolean {
  return value === '' || /^[A-Za-z0-9-]{1,6}$/.test(value);
}

// Normalizes an optional machine number ("1", "2", ...) without inventing a
// number when none was given. Two physical copies can be told apart while an
// unconfigured machine still has one stable key.
export function normalizeMachineNumber(value: string | null | undefined): string {
  return (value ?? '').trim();
}

// Key of one physical machine inside a gym: station + variant + number.
export function machineKey(station: StationId, variant: Variant, machineNumber = ''): string {
  return `${station}:${variant}:${normalizeMachineNumber(machineNumber)}`;
}

export function parseMachineKey(
  key: string | null | undefined,
): { station: StationId; variant: Variant; machineNumber: string } | null {
  if (!key) return null;
  const parts = key.split(':');
  if (parts.length !== 3) return null;
  const [station, variant, machineNumber] = parts;
  if (!isStationId(station) || !isVariant(variant)) return null;
  if (!machineNumberPattern(machineNumber ?? '')) return null;
  return { station, variant, machineNumber: machineNumber ?? '' };
}

// Stable key of a station variant, used on Exercise.machineKey.
export function exerciseMachineKey(station: StationId, variant: Variant): string {
  return `${station}:${variant}`;
}

export function parseExerciseMachineKey(
  key: string | null | undefined,
): { station: StationId; variant: Variant } | null {
  if (!key) return null;
  const parts = key.split(':');
  if (parts.length !== 2) return null;
  const [station, variant] = parts;
  if (!isStationId(station) || !isVariant(variant)) return null;
  return { station, variant };
}

// ============================================================
// Serializable snapshot sent from the server page to the client
// ============================================================

export interface MachineSetupRecord {
  // machineKey(station, variant, machineNumber)
  readonly key: string;
  readonly equipmentId: string | null;
  readonly alias?: string | null;
  readonly archived?: boolean;
  readonly station: StationId;
  readonly variant: Variant;
  readonly machineNumber: string;
  readonly name: string;
  readonly seat: string;
  readonly adjustments: string;
  readonly stepLb: number | null;
  readonly stackPinsLb: readonly number[];
  // Phase 6 chooser ordering: most recently used exact equipment first.
  readonly lastUsedAt?: number | null;
}

export type CardioActivity = 'walk' | 'treadmill' | 'bike' | 'elliptical';

export interface CardioRecentEntry {
  readonly sessionId: string;
  readonly setId: string;
  readonly at: number;
  readonly localDate: string | null;
  readonly timeZone: string | null;
  readonly datePrecision: string | null;
  readonly activity: CardioActivity | null;
  readonly exerciseName: string;
  readonly durationSec: number;
  readonly distanceM: number | null;
  readonly enteredDistance: string | null;
  readonly enteredDistanceUnit: 'mi' | 'km' | null;
  readonly source: 'manual' | 'imported';
}

export interface PreviousResult {
  readonly key: string;
  readonly sessionId: string;
  readonly day: number;
  readonly sets: readonly LiftSummary[];
}

export interface WeekSessionData {
  readonly key: string | null;
  readonly sessionId: string;
  // Session start (or walk completion) timestamp in ms; fallback for legacy
  // rows. Phase 5 explicit localDate governs the intended local calendar day.
  readonly at: number;
  readonly localDate?: string | null;
  // Machine-day strength sets (empty for walks).
  readonly sets: readonly Lift[];
  // Total known Walking distance in meters.
  readonly walkMeters: number;
  // Number of Walking sets (with or without a recorded distance).
  readonly walkCount: number;
  // Walking sets recorded without a distance (shown honestly, not counted).
  readonly missingWalkDistance: number;
}

export interface WeightEntryData {
  readonly at: number;
  readonly kg: number;
  readonly source: 'manual' | 'apple-health' | 'other';
}

export interface WaistEntryData {
  readonly at: number;
  readonly cm: number;
}

export interface MachineGymData {
  readonly id: string;
  readonly name: string;
}

export interface MachineSnapshot {
  readonly now: number;
  readonly gym: MachineGymData | null;
  readonly gyms?: readonly MachineGymData[];
  readonly ownerGeneration?: number;
  readonly setups: readonly MachineSetupRecord[];
  readonly previous: readonly PreviousResult[];
  readonly weekSessions: readonly WeekSessionData[];
  readonly recentCardio?: readonly CardioRecentEntry[];
  readonly openCardioReviewCount?: number;
  readonly distanceUnit?: 'mi' | 'km';
  readonly weights: readonly WeightEntryData[];
  readonly waists: readonly WaistEntryData[];
  // Recent import keys (`machines:<uuid>`) for draft reconciliation.
  readonly finishedImportKeys: readonly string[];
}

export interface NameLookup {
  station: StationId;
  variant: Variant;
  legacy: boolean;
}

// Maps an exercise display name to its durable identity. Accepts the current
// labels and the starter prototype's two older names.
export function stationVariantByName(name: string): NameLookup | null {
  for (const station of stations) {
    for (const variant of station.variants) {
      if (variant.name === name) {
        return { station: station.id, variant: variant.id, legacy: false };
      }
    }
  }
  const alias = LEGACY_NAME_ALIASES[name];
  return alias ? { ...alias, legacy: true } : null;
}

export function variantNames(): string[] {
  return stations.flatMap((s) => s.variants.map((v) => v.name));
}

export function allKnownExerciseNames(): string[] {
  return [...variantNames(), ...Object.keys(LEGACY_NAME_ALIASES)];
}

export function legacyAliasFor(station: StationId, variant: Variant): string | null {
  for (const [name, alias] of Object.entries(LEGACY_NAME_ALIASES)) {
    if (alias.station === station && alias.variant === variant) return name;
  }
  return null;
}

// Structured effort: true means the user explicitly confirmed at least two
// reps were left on that set; false or null means that was not confirmed.
// Unknown effort stays unknown and never unlocks an increase.
export type Effort = boolean | null;

export interface LiftSummary {
  readonly lb: number;
  readonly reps: number;
  readonly easy: Effort;
}

export interface Lift extends LiftSummary {
  readonly station: StationId;
  readonly variant: Variant;
  readonly machineNumber: string;
  readonly at: number;
}

export interface LiftInput {
  readonly station: string;
  readonly variant: string;
  readonly machineNumber?: string | null;
  readonly lb: number;
  readonly reps: number;
  readonly easy?: Effort;
  // Phase 3 explicit optional effort (true/false/null). Absent on older
  // callers; easy=false without it stays unknown.
  readonly effort?: Effort;
  // Phase 5 optional frozen physical identity and exact typed load entry.
  readonly equipmentId?: string | null;
  readonly equipmentLabel?: string;
  readonly load?: { readonly value: string; readonly unit: 'lb' | 'kg' };
  readonly at: number;
}

export type LiftValidationCode =
  | 'empty'
  | 'too-many'
  | 'malformed'
  | 'unknown-station'
  | 'unknown-variant'
  | 'machine-number'
  | 'weight'
  | 'reps'
  | 'effort'
  | 'time-order'
  | 'time-range'
  | 'future'
  | 'duration'
  | 'mixed-variant'
  | 'mixed-machine'
  | 'extra-sets';

export type LiftValidation = { ok: true } | { ok: false; code: LiftValidationCode };

export interface LiftValidationOptions {
  // When given, bounds each set timestamp against the current time (future
  // clock skew and stale drafts).
  now?: number;
  // Allows 1..2 sets per station (unfinished stations); complete() requires
  // every station to reach exactly two.
  allowPartial?: boolean;
}

export function validateLiftSets(
  sets: readonly LiftInput[],
  options: LiftValidationOptions = {},
): LiftValidation {
  if (!Array.isArray(sets) || sets.length === 0) return { ok: false, code: 'empty' };
  if (sets.length > TOTAL_SETS) return { ok: false, code: 'too-many' };

  const stationVariant = new Map<StationId, Variant>();
  const stationMachine = new Map<StationId, string>();
  const stationCounts = new Map<StationId, number>();
  let previousAt = -Infinity;
  let firstAt = Infinity;

  for (const raw of sets) {
    if (!raw || typeof raw !== 'object') return { ok: false, code: 'malformed' };
    const { station, variant, lb, reps, easy, at } = raw;
    if (!isStationId(station)) return { ok: false, code: 'unknown-station' };
    if (!isVariant(variant)) return { ok: false, code: 'unknown-variant' };
    const machineNumber = normalizeMachineNumber(raw.machineNumber);
    if (!machineNumberPattern(machineNumber)) return { ok: false, code: 'machine-number' };
    if (typeof lb !== 'number' || !Number.isFinite(lb) || lb <= 0 || lb > MAX_LB) {
      return { ok: false, code: 'weight' };
    }
    if (typeof reps !== 'number' || !Number.isInteger(reps) || reps < 1 || reps > MAX_REPS) {
      return { ok: false, code: 'reps' };
    }
    if (easy !== undefined && easy !== null && typeof easy !== 'boolean') {
      return { ok: false, code: 'effort' };
    }
    if (raw.effort !== undefined && raw.effort !== null && typeof raw.effort !== 'boolean') {
      return { ok: false, code: 'effort' };
    }
    if (typeof at !== 'number' || !Number.isFinite(at) || !Number.isInteger(at)) {
      return { ok: false, code: 'malformed' };
    }
    if (options.now !== undefined) {
      // Only future clock skew is bounded; old drafts stay savable (as
      // recorded) so a stale draft is never stranded behind validation.
      if (at > options.now + FUTURE_SKEW_MS) return { ok: false, code: 'future' };
    }
    if (at < previousAt) return { ok: false, code: 'time-order' };
    if (at < firstAt) firstAt = at;
    if (at - firstAt > MAX_SESSION_SPAN_MS) return { ok: false, code: 'duration' };
    previousAt = at;

    const chosenVariant = stationVariant.get(station);
    if (chosenVariant !== undefined && chosenVariant !== variant) {
      return { ok: false, code: 'mixed-variant' };
    }
    stationVariant.set(station, variant);
    const chosenMachine = stationMachine.get(station);
    if (chosenMachine !== undefined && chosenMachine !== machineNumber) {
      return { ok: false, code: 'mixed-machine' };
    }
    stationMachine.set(station, machineNumber);
    const count = (stationCounts.get(station) ?? 0) + 1;
    if (count > SETS_PER_STATION) return { ok: false, code: 'extra-sets' };
    stationCounts.set(station, count);
  }

  if (!options.allowPartial) {
    const completeAll = stations.every(
      (station) => (stationCounts.get(station.id) ?? 0) === SETS_PER_STATION,
    );
    if (!completeAll) return { ok: false, code: 'empty' };
  }
  return { ok: true };
}

export function stationKeyOf(set: Pick<Lift, 'station' | 'variant'>): string {
  return exerciseMachineKey(set.station, set.variant);
}

// True when the workout is a complete eight-station circuit: every station has
// exactly two valid sets of one variant on one physical machine.
export function complete(sets: readonly LiftInput[]): boolean {
  return validateLiftSets(sets).ok;
}

export function setsForStation<T extends Pick<LiftInput, 'station'>>(
  sets: readonly T[],
  station: StationId,
): T[] {
  return sets.filter((s) => s.station === station);
}

export function stationCounts(
  sets: readonly Pick<LiftInput, 'station'>[],
): Record<StationId, number> {
  const counts = Object.fromEntries(STATION_IDS.map((id) => [id, 0])) as Record<StationId, number>;
  for (const set of sets) {
    if (isStationId(set.station) && counts[set.station] < SETS_PER_STATION)
      counts[set.station] += 1;
  }
  return counts;
}

export function nextIncompleteStation(
  counts: Readonly<Record<StationId, number>>,
  order: readonly StationId[],
  afterIndex: number,
): StationId | null {
  for (let step = 1; step <= order.length; step++) {
    const candidate = order[(afterIndex + step + order.length) % order.length]!;
    if ((counts[candidate] ?? 0) < SETS_PER_STATION) return candidate;
  }
  return null;
}

export interface SuggestionConfig {
  // Smallest weight increase the user configured for this machine, in pounds.
  stepLb?: number | null;
  // Real stack pins if configured, in pounds. When present the next real pin
  // is used instead of the manual increment.
  stackPinsLb?: readonly number[] | null;
}

export interface Suggestion {
  readonly lb: number;
  readonly up: boolean;
  // Increment actually proposed, in pounds; null when holding or repeating.
  readonly stepLb: number | null;
}

// Conservative load proposal from the previous completed session for the same
// machine variant. No history: null (no fabricated starting load). Partial
// history, a weight or rep shortfall, unknown effort, or no configured
// increment: repeat the previous load. The increase never exceeds 10 percent.
export function suggestion(
  history: readonly LiftSummary[],
  config: SuggestionConfig | number = {},
): Suggestion | null {
  const last = history.at(-1);
  if (!last) return null;
  const { stepLb = null, stackPinsLb = [] } =
    typeof config === 'number' ? { stepLb: config, stackPinsLb: [] } : config;
  const hold: Suggestion = { lb: last.lb, up: false, stepLb: null };

  const pins = (stackPinsLb ?? []).filter((pin) => Number.isFinite(pin) && pin > 0);
  if (pins.length > 0) {
    // Real stack pins always go through the shared nextPin rule. Only an
    // actual next pin within the 10 percent cap is offered; a changed stack
    // or a missing pin holds the previous load instead of inventing one.
    const decision = nextPin(
      'machine',
      pins,
      history.map((set) => ({
        machine: 'machine',
        load: set.lb,
        reps: set.reps,
        reserve: set.easy === true,
      })),
    );
    if (decision.reason !== 'one-notch' || decision.load == null) return hold;
    return {
      lb: decision.load,
      up: true,
      stepLb: roundTo(decision.load - last.lb, 2),
    };
  }

  if (history.length !== 2) return hold;
  const qualifying = history.every(
    (set) =>
      set.easy === true &&
      typeof set.reps === 'number' &&
      Number.isFinite(set.reps) &&
      set.reps >= TARGET_REPS_MAX &&
      set.lb === last.lb,
  );
  if (!qualifying) return hold;

  const maxIncrease = last.lb * MAX_STEP_PERCENT;
  if (
    typeof stepLb === 'number' &&
    Number.isFinite(stepLb) &&
    stepLb > 0 &&
    stepLb <= maxIncrease + 1e-9
  ) {
    return { lb: roundTo(last.lb + stepLb, 2), up: true, stepLb: roundTo(stepLb, 2) };
  }
  return hold;
}

// ============================================================
// Local calendar and weekly progress
// ============================================================

export function localDay(d: Date, timeZone?: string): string {
  if (timeZone) return dateKeyInTimeZone(d, timeZone);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

// Monday through Sunday of the user's local calendar week, including DST and
// year boundaries. Built from local calendar fields, never by adding 24h.
export function week(d: Date, timeZone?: string): string[] {
  if (!timeZone) {
    const mondayOffset = (d.getDay() + 6) % 7;
    return Array.from({ length: 7 }, (_, i) =>
      localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - mondayOffset + i)),
    );
  }
  const todayKey = dateKeyInTimeZone(d, timeZone);
  const [year, month, day] = todayKey.split('-').map(Number);
  const noon = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1, 12));
  const mondayOffset = (noon.getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) =>
    new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) - mondayOffset + i))
      .toISOString()
      .slice(0, 10),
  );
}

export interface DaySessionSummary {
  // Session start timestamp; fallback when no explicit localDate exists.
  readonly at: number;
  // Phase 5 intended local calendar day (YYYY-MM-DD) captured at entry.
  readonly localDate?: string | null;
  readonly sets: readonly Lift[];
  // Known Walking distance of the session in meters (0 when none).
  readonly walkMeters?: number;
}

export interface WeekDaySummary {
  readonly day: string;
  readonly full: boolean;
  readonly partial: boolean;
  readonly walkMeters: number;
  readonly walkGoal: boolean;
}

export interface WeekSummary {
  readonly days: WeekDaySummary[];
  readonly fullDays: number;
  readonly mileDays: number;
  readonly partialDays: number;
  readonly partialSessions: number;
  readonly strengthSets: number;
  readonly strengthVolumeLb: number;
  readonly walkMeters: number;
  readonly walkSessions: number;
}

// One meter of tolerance (the Apple Health importer rounds distances to whole
// meters, so a 1.00 mile walk is stored as 1609 m): still far below any real
// walking shortfall, and two half-mile walks recorded in meters also reach the
// exact 1609.344 m goal despite binary floating point.
export const WALK_GOAL_EPSILON_M = 1;

export function weeklySummary(
  sessions: readonly DaySessionSummary[],
  now: Date,
  timeZone?: string,
): WeekSummary {
  const days = week(now, timeZone);
  const daySet = new Set(days);
  const stats = new Map(
    days.map((day) => [
      day,
      {
        full: false,
        partial: false,
        walkMeters: 0,
        strengthSets: 0,
        strengthVolumeLb: 0,
        walkSessions: 0,
      },
    ]),
  );

  for (const session of sessions) {
    const day = session.localDate ?? localDay(new Date(session.at), timeZone);
    const bucket = stats.get(day);
    if (!bucket || !daySet.has(day)) continue;
    const liftSets = session.sets.filter(
      (set) => isStationId(set.station) && isVariant(set.variant),
    );
    if (liftSets.length > 0) {
      bucket.strengthSets += liftSets.length;
      if (complete(liftSets)) bucket.full = true;
      else bucket.partial = true;
      for (const set of liftSets) {
        if (Number.isFinite(set.lb) && Number.isFinite(set.reps)) {
          bucket.strengthVolumeLb += set.lb * set.reps;
        }
      }
    }
    const meters = session.walkMeters ?? 0;
    if (Number.isFinite(meters) && meters > 0) {
      bucket.walkMeters += meters;
      bucket.walkSessions += 1;
    }
  }

  const summaries: WeekDaySummary[] = days.map((day) => {
    const bucket = stats.get(day)!;
    return {
      day,
      full: bucket.full,
      partial: bucket.partial,
      walkMeters: bucket.walkMeters,
      walkGoal: bucket.walkMeters + WALK_GOAL_EPSILON_M >= MILE_M,
    };
  });

  return {
    days: summaries,
    fullDays: summaries.filter((d) => d.full).length,
    mileDays: summaries.filter((d) => d.walkGoal).length,
    partialDays: summaries.filter((d) => d.partial).length,
    partialSessions: summaries.reduce((count, d) => count + (stats.get(d.day)!.partial ? 1 : 0), 0),
    strengthSets: summaries.reduce((n, d) => n + stats.get(d.day)!.strengthSets, 0),
    strengthVolumeLb: summaries.reduce((n, d) => n + stats.get(d.day)!.strengthVolumeLb, 0),
    walkMeters: summaries.reduce((n, d) => n + d.walkMeters, 0),
    walkSessions: summaries.reduce((n, d) => n + stats.get(d.day)!.walkSessions, 0),
  };
}

// Weekday keys suggested for full-body days: Monday (1), Wednesday (3),
// Friday (5). Other days are walking days; the full-body plan stays available.
export function isSuggestedLiftDay(date: Date): boolean {
  return [1, 3, 5].includes(date.getDay());
}

// ============================================================
// Structured effort and canonical machine payloads
// ============================================================

// Reads structured effort first (Set.rir), accepting the starter's English
// note only for early rows. Null/unknown stays null.
export function effortFromStored(set: { rir?: number | null; notes?: string | null }): Effort {
  if (typeof set.rir === 'number') return set.rir >= 2;
  if (set.notes === 'Two or more reps left') return true;
  return null;
}

// Stores explicit confirmation as 2 reps in reserve; anything not confirmed
// stays unknown (null) rather than inventing a precise effort.
export function rirForEffort(easy: Effort | undefined): number | null {
  return easy === true ? 2 : null;
}

// Server-side persistence of optional effort. Older callers send easy=false
// for "not confirmed"; that stays unknown (null RIR). Only an explicit Phase 3
// effort=false means "fewer than 2 reps left" and is stored as 1 RIR.
export function rirForStoredEffort(set: { easy?: Effort; effort?: Effort }): number | null {
  if (set.effort === false) return 1;
  if (set.effort === true || set.easy === true) return 2;
  return null;
}

export interface CanonicalLiftSet {
  readonly station: StationId;
  readonly variant: Variant;
  readonly machineNumber: string;
  readonly lb: number;
  readonly reps: number;
  readonly easy: boolean | null;
  // Present only when the caller sent Phase 3 explicit effort; omitted on
  // older payloads so their canonical fingerprint stays byte-identical.
  readonly effort?: boolean | null;
  // Present only for Phase 5 v2 payloads; omitted on legacy payloads so their
  // v1 canonical fingerprints stay byte-identical.
  readonly equipmentId?: string | null;
  readonly equipmentLabel?: string;
  readonly load?: { readonly value: string; readonly unit: 'lb' | 'kg' };
  readonly at: number;
}

export interface NormalizedLiftInput {
  readonly kind: 'lift';
  readonly id: string;
  readonly version?: 2;
  readonly gymId?: string | null;
  readonly generation?: number;
  readonly sets: readonly CanonicalLiftSet[];
}

export interface NormalizedWalkInput {
  readonly kind: 'walk';
  readonly id: string;
  readonly version?: 2;
  readonly generation?: number;
  readonly localDate?: string | null;
  readonly timeZone?: string | null;
  readonly datePrecision?: 'date-only' | 'interval' | null;
  readonly at: number;
  readonly miles: number;
  readonly minutes: number;
}

export type NormalizedMachineInput = NormalizedLiftInput | NormalizedWalkInput;

export function normalizeLiftSets(sets: readonly LiftInput[]): CanonicalLiftSet[] {
  return sets.map((set) => ({
    station: set.station as StationId,
    variant: set.variant as Variant,
    machineNumber: normalizeMachineNumber(set.machineNumber),
    lb: set.lb,
    reps: set.reps,
    easy: set.easy === true ? true : set.easy === false ? false : null,
    ...(set.effort !== undefined
      ? { effort: set.effort === true ? true : set.effort === false ? false : null }
      : {}),
    ...(set.equipmentId !== undefined ? { equipmentId: set.equipmentId } : {}),
    ...(set.equipmentLabel !== undefined ? { equipmentLabel: set.equipmentLabel } : {}),
    ...(set.load !== undefined ? { load: set.load } : {}),
    at: set.at,
  }));
}

// Canonical JSON with fixed field order. The server hashes this string with
// SHA-256 and stores it as Session.importFingerprint, so key order or omitted
// defaults in the client payload never change identity.
export function canonicalMachinePayload(data: NormalizedMachineInput): string {
  if (data.kind === 'walk') {
    if (data.version !== 2) {
      return JSON.stringify({
        kind: 'walk',
        id: data.id,
        miles: data.miles,
        minutes: data.minutes,
        at: data.at,
      });
    }
    return JSON.stringify({
      version: 2,
      kind: 'walk',
      id: data.id,
      miles: data.miles,
      minutes: data.minutes,
      at: data.at,
      generation: data.generation ?? null,
      localDate: data.localDate ?? null,
      timeZone: data.timeZone ?? null,
      datePrecision: data.datePrecision ?? null,
    });
  }
  if (data.version !== 2) {
    return JSON.stringify({
      kind: 'lift',
      id: data.id,
      sets: data.sets.map((set) => ({
        station: set.station,
        variant: set.variant,
        machineNumber: set.machineNumber,
        lb: set.lb,
        reps: set.reps,
        easy: set.easy,
        ...(set.effort !== undefined ? { effort: set.effort } : {}),
        at: set.at,
      })),
    });
  }
  return JSON.stringify({
    version: 2,
    kind: 'lift',
    id: data.id,
    gymId: data.gymId ?? null,
    generation: data.generation ?? null,
    sets: data.sets.map((set) => ({
      station: set.station,
      variant: set.variant,
      machineNumber: set.machineNumber,
      lb: set.lb,
      reps: set.reps,
      easy: set.easy,
      ...(set.effort !== undefined ? { effort: set.effort } : {}),
      equipmentId: set.equipmentId ?? null,
      equipmentLabel: set.equipmentLabel ?? null,
      load: set.load ?? null,
      at: set.at,
    })),
  });
}

export function walkInputError(input: {
  miles: number;
  minutes: number;
  at: number;
}): 'miles' | 'minutes' | 'time-range' | 'duration' | null {
  if (
    !Number.isFinite(input.miles) ||
    input.miles < MIN_WALK_MILES ||
    input.miles > MAX_WALK_MILES
  ) {
    return 'miles';
  }
  if (!Number.isFinite(input.minutes) || input.minutes < 1 || input.minutes > MAX_WALK_MINUTES) {
    return 'minutes';
  }
  if (!Number.isFinite(input.at) || !Number.isInteger(input.at)) return 'time-range';
  return null;
}

// ============================================================
// Walk event date (editable, today or earlier, local calendar day)
// ============================================================

export function localDateInputValue(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export type WalkTimestampResult =
  | { ok: true; at: number }
  | { ok: false; reason: 'invalid' | 'future' };

// Resolves the walk form's date field to the client event timestamp kept in
// the outbox. Today uses the current time; a past day uses local noon so the
// walk cannot jump days across a DST boundary; future or impossible dates are
// refused instead of silently rewritten.
export function resolveWalkTimestamp(dateText: string, now: number): WalkTimestampResult {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText.trim());
  if (!match) return { ok: false, reason: 'invalid' };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return { ok: false, reason: 'invalid' };
  }
  const todayKey = localDay(new Date(now));
  const chosenKey = localDay(date);
  if (chosenKey > todayKey) return { ok: false, reason: 'future' };
  if (chosenKey === todayKey) return { ok: true, at: now };
  return { ok: true, at: date.getTime() };
}
