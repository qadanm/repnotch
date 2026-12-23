import { describe, expect, it } from 'vitest';
import {
  candidateOverlap,
  eventDate,
  isValidLocalDate,
  normalizeAlias,
  typedLoad,
  typedLoadFromLb,
  zonedDateKey,
} from './machines-identity.mjs';

describe('Phase 5 calendar and walk overlap policy', () => {
  it('computes IANA local days across midnight, travel and DST', () => {
    expect(eventDate({ completedAt: '2026-12-23T08:01:00Z', zone: 'America/Los_Angeles' })).toBe('2026-12-23');
    expect(eventDate({ completedAt: '2026-12-23T07:59:00Z', zone: 'America/Los_Angeles' })).toBe('2026-12-22');
    expect(eventDate({ completedAt: '2026-12-23T07:59:00Z', zone: 'Asia/Tokyo' })).toBe('2026-12-23');
    expect(eventDate({ completedAt: '2026-03-08T10:01:00Z', zone: 'America/Los_Angeles' })).toBe('2026-03-08');
    expect(eventDate({ completedAt: '2026-11-01T09:30:00Z', zone: 'America/Los_Angeles' })).toBe('2026-11-01');
    expect(zonedDateKey(Date.parse('2026-01-01T00:00:00Z'), 'UTC')).toBe('2026-01-01');
    expect(() => eventDate({ completedAt: '2026-12-23T08:01:00Z', zone: 'Not/AZone' })).toThrow();
  });

  it('keeps explicit date-only days and rejects impossible dates', () => {
    expect(eventDate({ precision: 'date-only', localDate: '2026-12-21' })).toBe('2026-12-21');
    expect(isValidLocalDate('2026-02-31')).toBe(false);
    expect(() => eventDate({ precision: 'date-only', localDate: '2026-02-31' })).toThrow();
    expect(isValidLocalDate('2024-02-29')).toBe(true);
  });

  it('centralizes overlap symmetrically: imported vs manual date-only and measured intervals', () => {
    const manual = { id: 'a', owner: 'A', kind: 'walk', source: 'manual', precision: 'date-only', localDate: '2026-12-22', zone: 'America/Los_Angeles' };
    const native = { id: 'b', owner: 'A', kind: 'walk', source: 'native', startedAt: '2026-12-22T17:00:00Z', completedAt: '2026-12-22T18:00:00Z', zone: 'America/Los_Angeles' };
    expect(candidateOverlap(manual, native)).toBe(true);
    expect(candidateOverlap(native, manual)).toBe(true);
    expect(candidateOverlap(manual, { ...native, owner: 'B' })).toBe(false);
    expect(candidateOverlap(manual, { ...native, completedAt: '2026-12-23T18:00:00Z', startedAt: '2026-12-23T17:00:00Z', zone: 'America/Los_Angeles' })).toBe(false);
    const a = { id: 'a', owner: 'A', kind: 'walk', source: 'native', startedAt: '2026-12-22T17:00:00Z', completedAt: '2026-12-22T17:30:00Z' };
    const b = { id: 'b', owner: 'A', kind: 'walk', source: 'manual', startedAt: '2026-12-22T17:25:00Z', completedAt: '2026-12-22T17:55:00Z' };
    expect(candidateOverlap(a, b)).toBe(true);
    expect(candidateOverlap(b, a)).toBe(true);
    expect(candidateOverlap(a, { ...b, startedAt: '2026-12-22T18:00:00Z', completedAt: '2026-12-22T18:20:00Z' })).toBe(false);
  });

  it('allows multiple explicit manual walks in one day while still treating import/native as candidate', () => {
    const first = { id: 'a', owner: 'A', kind: 'walk', source: 'manual', precision: 'date-only', localDate: '2026-12-22' };
    const second = { ...first, id: 'b' };
    expect(candidateOverlap(first, second)).toBe(false);
    expect(candidateOverlap(first, { ...first })).toBe(true);
    const imported = { ...first, id: 'c', source: 'import' };
    expect(candidateOverlap(first, imported)).toBe(true);
    expect(candidateOverlap(imported, first)).toBe(true);
  });
});

describe('Phase 5 exact typed load', () => {
  it('preserves 40 kg and 55 lb as exact rational kg without display round-trip drift', () => {
    expect(typedLoad('40', 'kg')).toMatchObject({ value: '40', unit: 'kg', kg: 40 });
    expect(typedLoad('55', 'lb').kg).toBe(24.94758035);
    expect(typedLoad('55', 'lb').kgScaled).toBe('249475803500');
    expect(typedLoadFromLb(55)?.kg).toBe(24.94758035);
    expect(typedLoad('0.25', 'lb').kg).toBe(0.1133980925);
    expect(typedLoad('0.01', 'kg').kg).toBe(0.01);
    expect(typedLoad('1102', 'lb').kg).toBeCloseTo(499.8588, 4);
  });

  it('rejects invalid, negative, excessive precision and out-of-range loads', () => {
    for (const value of ['-1', 'NaN', 'Infinity', '4.333', '1e2', '', '0', '1103', '1,000', '1 2']) {
      expect(() => typedLoad(value, 'lb')).toThrow();
    }
    expect(() => typedLoad('501', 'kg')).toThrow();
    expect(() => typedLoad('500', 'kg')).not.toThrow();
    expect(() => typedLoad('1', 'stone' as never)).toThrow();
    expect(typedLoadFromLb(-1)).toBeNull();
    expect(typedLoadFromLb(2000)).toBeNull();
  });

  it('normalizes optional aliases and rejects overlong values', () => {
    expect(normalizeAlias('  Near   window ')).toBe('Near window');
    expect(normalizeAlias('')).toBeNull();
    expect(normalizeAlias('x'.repeat(61))).toBeNull();
    expect(normalizeAlias(null)).toBeNull();
  });
});
