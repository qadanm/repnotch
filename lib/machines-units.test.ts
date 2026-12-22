import { describe, expect, it } from 'vitest';
import {
  displayInputFromLb,
  displayWeightUnitLabel,
  formatDisplayWeight,
  parseDisplayWeightToLb,
  toDisplayWeight,
} from './machines-units';
import { lbToKg } from './machines';

describe('Machine Day display units', () => {
  it('round-trips canonical pounds through kilograms at the edges', () => {
    expect(formatDisplayWeight(50, 'LB')).toBe('50');
    expect(formatDisplayWeight(50, 'KG')).toBe('22.68');
    expect(toDisplayWeight(100, 'KG')).toBeCloseTo(45.359237, 6);
    expect(parseDisplayWeightToLb('50', 'LB')).toBe(50);
    expect(parseDisplayWeightToLb('22.68', 'KG')).toBe(50);
    expect(parseDisplayWeightToLb('100', 'KG')).toBeCloseTo(220.46, 2);
    // Server canonical kilograms agree with the UI conversion.
    expect(lbToKg(parseDisplayWeightToLb('100', 'KG')!)).toBeCloseTo(100, 1);
    expect(displayInputFromLb('55', 'KG')).toBe('24.95');
    expect(displayInputFromLb('', 'KG')).toBe('');
    expect(displayWeightUnitLabel('KG')).toBe('kg');
  });

  it('rejects empty, non-positive, malformed and out-of-range values', () => {
    for (const [text, unit] of [
      ['', 'LB'],
      ['0', 'LB'],
      ['-5', 'KG'],
      ['1.2.3', 'KG'],
      ['abc', 'KG'],
      ['1103', 'LB'],
      ['600', 'KG'],
      ['NaN', 'KG'],
    ] as const) {
      expect(parseDisplayWeightToLb(text, unit), `${text} ${unit}`).toBeNull();
    }
  });
});
