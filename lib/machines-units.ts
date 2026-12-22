// Display-unit helpers for Machine Day. Drafts, outbox payloads, the API and
// backups remain canonical pounds/kilograms at the boundary; only the UI
// converts at its edges. 1 lb = 0.45359237 kg exactly.
import { MAX_LB, POUND_KG, roundTo } from '@/lib/machines';
import type { MachineWeightUnit } from '@/lib/machines-preferences';

export const KG_PER_LB = POUND_KG;

export function displayWeightUnitLabel(unit: MachineWeightUnit): 'lb' | 'kg' {
  return unit === 'KG' ? 'kg' : 'lb';
}

export function toDisplayWeight(lb: number, unit: MachineWeightUnit): number {
  return unit === 'KG' ? lb * POUND_KG : lb;
}

export function formatDisplayWeight(lb: number, unit: MachineWeightUnit): string {
  return String(roundTo(toDisplayWeight(lb, unit), 2));
}

// Parses a positive decimal entered in the display unit and returns canonical
// pounds rounded to 2 decimals, or null when invalid/out of range.
export function parseDisplayWeightToLb(text: string, unit: MachineWeightUnit): number | null {
  const trimmed = text.trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value <= 0) return null;
  const lb = roundTo(unit === 'KG' ? value / POUND_KG : value, 2);
  if (!Number.isFinite(lb) || lb <= 0 || lb > MAX_LB) return null;
  return lb;
}

// Formats a canonical pounds number for an input after a load change.
export function displayInputFromLb(lbText: string, unit: MachineWeightUnit): string {
  if (unit === 'LB') return lbText;
  if (lbText.trim() === '') return '';
  const lb = Number(lbText);
  return Number.isFinite(lb) && lb > 0 ? formatDisplayWeight(lb, unit) : '';
}
