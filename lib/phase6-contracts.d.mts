export const CARDIO_TYPES: readonly ['walk', 'treadmill', 'bike', 'elliptical'];
export type CardioActivity = (typeof CARDIO_TYPES)[number];
export const CARDIO_FAMILY: Readonly<Record<CardioActivity, 'walking' | 'cycling' | 'elliptical'>>;
export function cardioFamilyOf(activity: string): 'walking' | 'cycling' | 'elliptical' | null;
export function cardioFamilyForExerciseName(
  name: string,
): 'walking' | 'cycling' | 'elliptical' | null;
export function localDateTimeToInstant(
  localDate: string,
  hhmm: string,
  zone: string,
): { ok: true; instant: string } | { ok: false; reason: 'invalid' | 'ambiguous' };
export interface NormalizedCardio {
  kind: 'cardio';
  version: 3;
  opId: string;
  activity: CardioActivity;
  family: 'walking' | 'cycling' | 'elliptical';
  durationSec: number;
  distance: { value: number; unit: 'mi' | 'km' } | null;
  distanceM: number | null;
  localDate: string;
  zone: string;
  generation: number | null;
  precision: 'date-only' | 'interval';
  interval: { start: string; end: string } | null;
  gymId: string | null;
  details: { speedKmh?: number; inclinePct?: number; resistanceLevel?: number };
}
export function calendarDate(value: unknown): string;
export function normalizeCardio(
  input: unknown,
  options?: { now?: Date; ownsGym?: (gymId: string) => boolean },
): NormalizedCardio;
export function machineToday(input?: {
  workoutDraft?: boolean;
  finishPending?: boolean;
  recoveryRequired?: boolean;
  lastFinished?: boolean;
  planned?: boolean;
  cardioReview?: boolean;
  cardioPending?: boolean;
}): string;
export function cardioOverlap(
  a: {
    owner: string;
    family: string;
    source: string;
    opId?: string;
    localDate?: string | null;
    interval?: { start: string; end: string } | null;
  },
  b: {
    owner: string;
    family: string;
    source: string;
    opId?: string;
    localDate?: string | null;
    interval?: { start: string; end: string } | null;
  },
): boolean;
export function cardioProjection(
  receipts: unknown[],
  owner: string,
): {
  confirmed: number;
  pending: number;
  review: number;
  byType: Record<
    string,
    { count: number; durationSec: number; measuredDistanceM: number; measuredDistanceCount: number }
  >;
};
export function canonical(value: unknown): string;
export function equipmentCandidates<T extends Record<string, any>>(
  rows: readonly T[],
  scope: { owner: string; gymId: string; station: string; variant: string },
): T[];
export interface EquipmentChoice {
  id: string;
  machineNumber: string;
  label: string;
  detailParts: Array<{ kind: 'number' | 'seat' | 'adjustments' | 'id'; value: string }>;
  detail: string;
  lastUsedAt: number | null;
  recent: boolean;
  current: boolean;
}
export function equipmentChoices<T extends Record<string, any>>(
  rows: readonly T[],
  scope: { station: string; variant: string },
): EquipmentChoice[];
export function comparable(a: any, b: any): boolean;
export function latestExact<T extends Record<string, any>>(
  rows: readonly T[],
  scope: { owner: string; gymId: string; equipmentId: string | null | undefined },
): { latest: T | null; prior: T | null; chart: boolean };
