// Versioned, deterministic machine plan and display preferences. Pure module
// shared by Today, Machine Day, Progress, Settings and backups.
import {
  MILE_M,
  STATION_IDS,
  VARIANTS,
  exerciseMachineKey,
  isStationId,
  isVariant,
  machineNumberPattern,
  normalizeMachineNumber,
  parseExerciseMachineKey,
  type StationId,
  type Variant,
} from '@/lib/machines';
import { newDraft, type MachineDraft } from '@/lib/machines-state';

export const MACHINE_PREFERENCES_SCHEMA_VERSION = 1 as const;
export const DEFAULT_TRAINING_DAYS = [1, 3, 5] as const;
export const DEFAULT_WALK_GOAL_METERS = MILE_M;
export const WALK_GOAL_MIN_METERS = 100;
export const WALK_GOAL_MAX_METERS = 100_000;
export type MachineWeightUnit = 'LB' | 'KG';

export interface MachinePlanPreferences {
  schemaVersion: typeof MACHINE_PREFERENCES_SCHEMA_VERSION;
  // Local weekdays (0 Sunday ... 6 Saturday), sorted and unique.
  trainingDays: number[];
  walkGoalEnabled: boolean;
  walkGoalMeters: number;
  weightUnit: MachineWeightUnit;
  // Station -> variant for a new draft.
  preferredVariants: Partial<Record<StationId, Variant>>;
  // "<station>:<variant>" -> physical machine label for a new draft.
  preferredMachines: Record<string, string>;
  // Full permutation of the eight stations used for a new draft.
  stationOrder: StationId[];
}

export function defaultMachinePreferences(): MachinePlanPreferences {
  return {
    schemaVersion: MACHINE_PREFERENCES_SCHEMA_VERSION,
    trainingDays: [...DEFAULT_TRAINING_DAYS],
    // Phase 6: optional cardio only; new accounts have no walking goal.
    walkGoalEnabled: false,
    walkGoalMeters: DEFAULT_WALK_GOAL_METERS,
    weightUnit: 'LB',
    preferredVariants: {},
    preferredMachines: {},
    stationOrder: [...STATION_IDS],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validTrainingDays(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const days = value.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6);
  if (days.length !== value.length) return null;
  if (new Set(days).size !== days.length) return null;
  return [...days].sort((a, b) => a - b);
}

function validVariants(value: unknown): Partial<Record<StationId, Variant>> | null {
  if (!isRecord(value)) return null;
  const out: Partial<Record<StationId, Variant>> = {};
  for (const [station, variant] of Object.entries(value)) {
    if (!isStationId(station) || !isVariant(variant)) return null;
    out[station] = variant;
  }
  return out;
}

function validMachines(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    const parsed = parseExerciseMachineKey(key);
    if (!parsed || typeof raw !== 'string') return null;
    const machineNumber = normalizeMachineNumber(raw);
    if (!machineNumberPattern(machineNumber)) return null;
    out[exerciseMachineKey(parsed.station, parsed.variant)] = machineNumber;
  }
  return out;
}

function validOrder(value: unknown): StationId[] | null {
  if (!Array.isArray(value) || value.length !== STATION_IDS.length) return null;
  if (!value.every(isStationId)) return null;
  if (new Set(value).size !== STATION_IDS.length) return null;
  return [...value];
}

export type PreferenceParseResult =
  | { ok: true; value: MachinePlanPreferences }
  | { ok: false; reason: string };

// Strict validation for writes (API PUT, backup import). Every field is
// required and must be valid; no silent coercion of a bad request.
export function parseMachinePreferencesInput(input: unknown): PreferenceParseResult {
  if (!isRecord(input)) return { ok: false, reason: 'Preferences must be an object.' };
  if (input.schemaVersion !== MACHINE_PREFERENCES_SCHEMA_VERSION) {
    return { ok: false, reason: 'Unsupported preferences schema version.' };
  }
  const trainingDays = validTrainingDays(input.trainingDays);
  if (!trainingDays)
    return { ok: false, reason: 'Training days must be unique weekdays from 0 to 6.' };
  if (typeof input.walkGoalEnabled !== 'boolean') {
    return { ok: false, reason: 'Walk goal enabled must be true or false.' };
  }
  if (
    typeof input.walkGoalMeters !== 'number' ||
    !Number.isFinite(input.walkGoalMeters) ||
    input.walkGoalMeters < WALK_GOAL_MIN_METERS ||
    input.walkGoalMeters > WALK_GOAL_MAX_METERS
  ) {
    return { ok: false, reason: 'Walk goal must be between 100 and 100000 metres.' };
  }
  if (input.weightUnit !== 'LB' && input.weightUnit !== 'KG') {
    return { ok: false, reason: 'Weight unit must be LB or KG.' };
  }
  const preferredVariants = validVariants(input.preferredVariants ?? {});
  if (!preferredVariants) return { ok: false, reason: 'Invalid preferred variants.' };
  const preferredMachines = validMachines(input.preferredMachines ?? {});
  if (!preferredMachines) return { ok: false, reason: 'Invalid preferred machines.' };
  const stationOrder = validOrder(input.stationOrder);
  if (!stationOrder)
    return { ok: false, reason: 'Station order must list all eight stations once.' };
  return {
    ok: true,
    value: {
      schemaVersion: MACHINE_PREFERENCES_SCHEMA_VERSION,
      trainingDays,
      walkGoalEnabled: input.walkGoalEnabled,
      walkGoalMeters: input.walkGoalMeters,
      weightUnit: input.weightUnit,
      preferredVariants,
      preferredMachines,
      stationOrder,
    },
  };
}

// Lenient normalization for values read from storage (database JSON, older
// backups, tests). Invalid or missing fields fall back to the documented
// defaults; valid fields are preserved. Future schema versions are read with
// known fields only — unknown future fields are ignored, never trusted.
export function normalizeMachinePreferences(input: unknown): MachinePlanPreferences {
  const defaults = defaultMachinePreferences();
  if (!isRecord(input)) return defaults;
  const trainingDays = validTrainingDays(input.trainingDays);
  const walkGoalEnabled =
    typeof input.walkGoalEnabled === 'boolean' ? input.walkGoalEnabled : defaults.walkGoalEnabled;
  const walkGoalMeters =
    typeof input.walkGoalMeters === 'number' &&
    Number.isFinite(input.walkGoalMeters) &&
    input.walkGoalMeters >= WALK_GOAL_MIN_METERS &&
    input.walkGoalMeters <= WALK_GOAL_MAX_METERS
      ? input.walkGoalMeters
      : defaults.walkGoalMeters;
  return {
    schemaVersion: MACHINE_PREFERENCES_SCHEMA_VERSION,
    trainingDays: trainingDays ?? defaults.trainingDays,
    walkGoalEnabled,
    walkGoalMeters,
    weightUnit: input.weightUnit === 'KG' ? 'KG' : 'LB',
    preferredVariants: validVariants(input.preferredVariants) ?? {},
    preferredMachines: validMachines(input.preferredMachines) ?? {},
    stationOrder: validOrder(input.stationOrder) ?? defaults.stationOrder,
  };
}

export interface PreferenceRowLike {
  schemaVersion: number;
  trainingDays: number[];
  walkGoalEnabled: boolean;
  walkGoalMeters: number;
  weightUnit: string;
  preferredVariants: unknown;
  preferredMachines: unknown;
  stationOrder: string[];
}

export function preferencesFromRow(row: PreferenceRowLike): MachinePlanPreferences {
  return normalizeMachinePreferences({
    schemaVersion: row.schemaVersion,
    trainingDays: row.trainingDays,
    walkGoalEnabled: row.walkGoalEnabled,
    walkGoalMeters: row.walkGoalMeters,
    weightUnit: row.weightUnit,
    preferredVariants: row.preferredVariants,
    preferredMachines: row.preferredMachines,
    stationOrder: row.stationOrder,
  });
}

export function preferencesToRow(prefs: MachinePlanPreferences) {
  return {
    schemaVersion: prefs.schemaVersion,
    trainingDays: prefs.trainingDays,
    walkGoalEnabled: prefs.walkGoalEnabled,
    walkGoalMeters: prefs.walkGoalMeters,
    weightUnit: prefs.weightUnit,
    preferredVariants: prefs.preferredVariants,
    preferredMachines: prefs.preferredMachines,
    stationOrder: prefs.stationOrder,
  };
}

// Creates a fresh draft that freezes the plan and display preferences into an
// immutable snapshot. Existing drafts are never rebuilt by this function.
export function newDraftWithPlan(
  id: string,
  now: number,
  prefs: MachinePlanPreferences,
): MachineDraft {
  const base = newDraft(id, now);
  const variants: Partial<Record<StationId, Variant>> = {};
  const machines: Record<string, string> = {};
  for (const station of STATION_IDS) {
    const variant = prefs.preferredVariants[station] ?? 'standard';
    variants[station] = variant;
    const key = exerciseMachineKey(station, variant);
    const preferred = prefs.preferredMachines[key];
    if (preferred) machines[key] = normalizeMachineNumber(preferred);
  }
  const order = [...prefs.stationOrder];
  return {
    ...base,
    order,
    current: order[0]!,
    variants,
    machines,
    plan: {
      schemaVersion: 1,
      trainingDays: [...prefs.trainingDays],
      walkGoalEnabled: prefs.walkGoalEnabled,
      walkGoalMeters: prefs.walkGoalMeters,
      weightUnit: prefs.weightUnit,
    },
  };
}

export { VARIANTS };
