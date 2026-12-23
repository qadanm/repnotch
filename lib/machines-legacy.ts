// ============================================================
// Machine Day stored data validation and starter migration (pure)
// ============================================================
// The starter prototype kept a single JSON blob under localStorage key
// `machine-day:<userId>`, including base64 photos. This module validates that
// blob and converts it to the account-scoped IndexedDB shapes (draft, setup
// payloads, photo data URLs). The caller only removes the legacy key after
// every converted record has been written successfully.

import {
  STATION_IDS,
  exerciseMachineKey,
  isStationId,
  isVariant,
  machineNumberPattern,
  stationVariantByName,
  stations,
  validateLiftSets,
  type Lift,
  type StationId,
  type Variant,
} from '@/lib/machines';
import {
  formatEntryNumber,
  newDraft,
  type DraftSet,
  type Entry,
  type MachineDraft,
} from '@/lib/machines-state';

export const LEGACY_KEY_PREFIX = 'machine-day:';

export class MachineStorageError extends Error {
  constructor(
    public readonly code:
      | 'malformed'
      | 'insecure-context'
      | 'conflict'
      | 'lease'
      | 'unavailable'
      | 'unresolved-finish',
    message: string,
  ) {
    super(message);
    this.name = 'MachineStorageError';
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validStoredSet(value: unknown): value is DraftSet {
  if (!isRecord(value)) return false;
  if (typeof value.localId !== 'string' || value.localId.length === 0) return false;
  return (
    isStationId(value.station) &&
    isVariant(value.variant) &&
    typeof value.machineNumber === 'string' &&
    machineNumberPattern(value.machineNumber) &&
    typeof value.lb === 'number' &&
    Number.isFinite(value.lb) &&
    value.lb > 0 &&
    value.lb <= 1102 &&
    typeof value.reps === 'number' &&
    Number.isInteger(value.reps) &&
    value.reps >= 1 &&
    value.reps <= 100 &&
    (value.easy === true || value.easy === false || value.easy === null) &&
    typeof value.at === 'number' &&
    Number.isFinite(value.at) &&
    Number.isInteger(value.at) &&
    (value.equipmentId === undefined ||
      value.equipmentId === null ||
      (typeof value.equipmentId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value.equipmentId))) &&
    (value.equipmentLabel === undefined ||
      (typeof value.equipmentLabel === 'string' && value.equipmentLabel.length <= 120)) &&
    (value.gymId === undefined || value.gymId === null || typeof value.gymId === 'string') &&
    (value.load === undefined ||
      (isRecord(value.load) &&
        typeof value.load.value === 'string' &&
        value.load.value.length <= 10 &&
        (value.load.unit === 'lb' || value.load.unit === 'kg')))
  );
}

function validEntry(value: unknown): value is Entry {
  return (
    isRecord(value) &&
    typeof value.lb === 'string' &&
    value.lb.length <= 12 &&
    typeof value.reps === 'string' &&
    value.reps.length <= 6 &&
    typeof value.easy === 'boolean'
  );
}

// Strict validation of a persisted MachineDraft. Anything that does not match
// the current shape is malformed storage (a distinct error from missing
// crypto.randomUUID on an insecure origin).
export function isValidMachineDraft(value: unknown): value is MachineDraft {
  if (!isRecord(value)) return false;
  if (!isUuid(value.id)) return false;
  if (typeof value.startedAt !== 'number' || !Number.isFinite(value.startedAt)) return false;
  if (!Array.isArray(value.sets) || value.sets.length > 16) return false;
  if (!value.sets.every(validStoredSet)) return false;
  if (value.sets.length > 0) {
    const liftCheck = validateLiftSets(value.sets as Lift[], { allowPartial: true });
    if (!liftCheck.ok) return false;
  }
  if (!isStationId(value.current)) return false;
  if (!Array.isArray(value.order) || value.order.length !== STATION_IDS.length) return false;
  if (!value.order.every(isStationId)) return false;
  if (new Set(value.order).size !== STATION_IDS.length) return false;
  if (!isRecord(value.variants)) return false;
  for (const [key, variant] of Object.entries(value.variants)) {
    if (!isStationId(key) || !isVariant(variant)) return false;
  }
  if (!isRecord(value.machines)) return false;
  for (const [key, number] of Object.entries(value.machines)) {
    if (!key || typeof number !== 'string' || !machineNumberPattern(number)) return false;
  }
  if (
    value.restEndsAt !== null &&
    (typeof value.restEndsAt !== 'number' || !Number.isFinite(value.restEndsAt))
  ) {
    return false;
  }
  if (!validEntry(value.entry)) return false;
  if (value.entryStation !== null && !isStationId(value.entryStation)) return false;
  if (value.plan !== undefined) {
    if (!isRecord(value.plan)) return false;
    if (value.plan.schemaVersion !== 1) return false;
    if (
      !Array.isArray(value.plan.trainingDays) ||
      value.plan.trainingDays.length > 7 ||
      !value.plan.trainingDays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6) ||
      new Set(value.plan.trainingDays).size !== value.plan.trainingDays.length
    ) {
      return false;
    }
    if (typeof value.plan.walkGoalEnabled !== 'boolean') return false;
    if (
      typeof value.plan.walkGoalMeters !== 'number' ||
      !Number.isFinite(value.plan.walkGoalMeters) ||
      value.plan.walkGoalMeters <= 0 ||
      value.plan.walkGoalMeters > 1_000_000
    ) {
      return false;
    }
    if (value.plan.weightUnit !== 'LB' && value.plan.weightUnit !== 'KG') return false;
  }
  if (value.version !== undefined && value.version !== 2) return false;
  if (value.ownerContext !== undefined) {
    if (
      !isRecord(value.ownerContext) ||
      typeof value.ownerContext.ownerId !== 'string' ||
      value.ownerContext.ownerId.length === 0 ||
      value.ownerContext.ownerId.length > 80 ||
      !Number.isInteger(value.ownerContext.generation) ||
      (value.ownerContext.generation as number) < 1
    ) {
      return false;
    }
  }
  if (value.gymId !== undefined && value.gymId !== null && typeof value.gymId !== 'string') {
    return false;
  }
  if (
    value.gymName !== undefined &&
    (typeof value.gymName !== 'string' || value.gymName.length > 80)
  ) {
    return false;
  }
  if (value.unknownStations !== undefined) {
    if (!isRecord(value.unknownStations)) return false;
    for (const [key, flag] of Object.entries(value.unknownStations)) {
      if (!isStationId(key) || typeof flag !== 'boolean') return false;
    }
  }
  return true;
}

export interface LegacySetupPayload {
  kind: 'setup';
  id: string;
  station: StationId;
  variant: Variant;
  machineNumber: string;
  seat: string;
  adjustments: string;
  stepLb: number | null;
  stackPinsLb: number[];
}

export interface LegacyPhotoPayload {
  station: StationId;
  variant: Variant;
  machineNumber: string;
  dataUrl: string;
}

export interface LegacyMigration {
  draft: MachineDraft;
  setups: Array<Omit<LegacySetupPayload, 'id'>>;
  photos: LegacyPhotoPayload[];
}

function legacyString(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function legacyStep(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  if (text === '' || !/^\d+(?:\.\d+)?$/.test(text)) return null;
  const step = Number(text);
  return Number.isFinite(step) && step > 0 && step <= 1102 ? step : null;
}

// Converts the starter localStorage blob. Returns null only when there is no
// legacy value; throws MachineStorageError('malformed') when the value exists
// but cannot be validated, so the original key is left untouched.
export function parseLegacyMachineDay(raw: string | null, now: number): LegacyMigration | null {
  if (raw == null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new MachineStorageError('malformed', 'Legacy Machine Day data is not valid JSON.');
  }
  if (!isRecord(parsed) || !isRecord(parsed.draft)) {
    throw new MachineStorageError('malformed', 'Legacy Machine Day draft is missing.');
  }
  const legacyDraft = parsed.draft;
  if (!isUuid(legacyDraft.id)) {
    throw new MachineStorageError('malformed', 'Legacy Machine Day draft has no valid id.');
  }
  const rawSets = legacyDraft.sets;
  if (!Array.isArray(rawSets) || rawSets.length > 16) {
    throw new MachineStorageError('malformed', 'Legacy Machine Day sets are invalid.');
  }
  const rawSwaps = legacyDraft.swaps;
  const swapBooleans: boolean[] = Array.isArray(rawSwaps)
    ? STATION_IDS.map((_, i) => rawSwaps[i] === true)
    : STATION_IDS.map(() => false);

  const sets: DraftSet[] = [];
  const variants: Partial<Record<StationId, Variant>> = {};
  for (const [index, rawSet] of rawSets.entries()) {
    if (!isRecord(rawSet)) {
      throw new MachineStorageError('malformed', 'Legacy Machine Day set is invalid.');
    }
    const name = rawSet.name;
    const identity = typeof name === 'string' ? stationVariantByName(name) : null;
    const { lb, reps, easy, at } = rawSet;
    if (
      !identity ||
      typeof lb !== 'number' ||
      !Number.isFinite(lb) ||
      lb <= 0 ||
      lb > 1102 ||
      typeof reps !== 'number' ||
      !Number.isInteger(reps) ||
      reps < 1 ||
      reps > 100 ||
      typeof easy !== 'boolean' ||
      typeof at !== 'number' ||
      !Number.isFinite(at) ||
      !Number.isInteger(at)
    ) {
      throw new MachineStorageError('malformed', 'Legacy Machine Day set is invalid.');
    }
    const existing = sets.find((s) => s.station === identity.station);
    if (existing && existing.variant !== identity.variant) {
      throw new MachineStorageError(
        'malformed',
        'Legacy Machine Day mixes variants on one station.',
      );
    }
    if (sets.filter((s) => s.station === identity.station).length >= 2) {
      throw new MachineStorageError('malformed', 'Legacy Machine Day has too many sets.');
    }
    sets.push({
      localId: `legacy-${index}`,
      station: identity.station,
      variant: identity.variant,
      machineNumber: '',
      lb,
      reps,
      easy,
      at,
    } satisfies DraftSet);
    variants[identity.station] = identity.variant;
  }
  if (sets.length > 0) {
    const check = validateLiftSets(sets, { allowPartial: true });
    if (!check.ok) {
      throw new MachineStorageError('malformed', 'Legacy Machine Day sets are invalid.');
    }
  }
  // Swap choices without a logged set carry over from the starter array.
  for (const station of stations) {
    if (!variants[station.id] && swapBooleans[station.index]) {
      variants[station.id] = 'alternative';
    }
  }
  const rawIndex = typeof legacyDraft.index === 'number' ? Math.trunc(legacyDraft.index) : 0;
  const current = STATION_IDS[Math.min(7, Math.max(0, Number.isFinite(rawIndex) ? rawIndex : 0))]!;
  const currentVariant = variants[current] ?? 'standard';
  const lastOnCurrent = [...sets].reverse().find((s) => s.station === current);
  const entry: Entry = lastOnCurrent
    ? {
        lb: formatEntryNumber(lastOnCurrent.lb),
        reps: String(lastOnCurrent.reps),
        easy: false,
      }
    : { lb: '', reps: '10', easy: false };
  const rest = legacyDraft.rest;
  const restEndsAt = typeof rest === 'number' && Number.isFinite(rest) && rest > now ? rest : null;
  const draft: MachineDraft = {
    ...newDraft(legacyDraft.id, sets[0]?.at ?? now),
    sets,
    variants,
    machines: { [exerciseMachineKey(current, currentVariant)]: '' },
    current,
    entry,
    entryStation: current,
    restEndsAt,
  };
  if (!isValidMachineDraft(draft)) {
    throw new MachineStorageError('malformed', 'Legacy Machine Day draft did not validate.');
  }

  const setups: Array<Omit<LegacySetupPayload, 'id'>> = [];
  const photos: LegacyPhotoPayload[] = [];
  const rawConfig = isRecord(parsed.config) ? parsed.config : {};
  for (const [name, rawConfigValue] of Object.entries(rawConfig)) {
    const identity = stationVariantByName(name);
    if (!identity || !isRecord(rawConfigValue)) continue;
    const seat = legacyString(rawConfigValue.seat, 35);
    const adjustments = legacyString(rawConfigValue.notes, 200);
    const stepLb = legacyStep(rawConfigValue.step);
    const photo = rawConfigValue.photo;
    if (seat || adjustments || stepLb != null) {
      setups.push({
        kind: 'setup',
        station: identity.station,
        variant: identity.variant,
        machineNumber: '',
        seat,
        adjustments,
        stepLb,
        stackPinsLb: [],
      });
    }
    if (typeof photo === 'string' && photo.startsWith('data:image/') && photo.length <= 400_000) {
      photos.push({
        station: identity.station,
        variant: identity.variant,
        machineNumber: '',
        dataUrl: photo,
      });
    }
  }
  return { draft, setups, photos };
}

// Decodes a legacy base64 data URL into a Blob. Returns null for anything that
// is not a base64 image payload, so one broken photo cannot block the draft.
export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  try {
    const binary = atob(match[2]!);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: match[1]!.toLowerCase() });
  } catch {
    return null;
  }
}
