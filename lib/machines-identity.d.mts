export const PHASE5_MAX_LB: number;
export const PHASE5_MAX_KG: number;
export const WALK_OVERLAP_MARGIN_MS: number;
export interface TypedLoad { value: string; unit: 'lb' | 'kg'; kgScaled: string; kg: number; }
export interface WalkEventInput {
  owner?: string;
  kind?: string;
  id?: string;
  source?: 'manual' | 'native' | 'import' | string;
  precision?: string | null;
  datePrecision?: string | null;
  localDate?: string | null;
  zone?: string | null;
  timeZone?: string | null;
  completedAt?: string | number | null;
  finishedAt?: string | number | null;
  startedAt?: string | null;
}
export function isValidLocalDate(value: unknown): value is string;
export function zonedDateKey(ms: number, zone: string): string;
export function eventDate(event: WalkEventInput): string;
export function candidateOverlap(a: WalkEventInput, b: WalkEventInput, options?: { marginMs?: number }): boolean;
export function typedLoad(value: string, unit: 'lb' | 'kg'): TypedLoad;
export function typedLoadFromLb(lb: number): TypedLoad | null;
export function normalizeAlias(alias: unknown): string | null;
