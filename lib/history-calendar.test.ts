import { describe, expect, it } from 'vitest';
import {
  buildHistoryCsvHref,
  buildMonthGrid,
  dateKeyInTimeZone,
  compareHistorySessions,
  formatMonthKey,
  getMonthDateKeyBounds,
  getMonthQueryRange,
  hasRecordedClock,
  historySessionDateKey,
  isDateKey,
  isDateOnlyHistorySession,
  parseMonthKey,
  resolveCalendarTimeZone,
  shiftCalendarMonth,
} from './history-calendar';

describe('history calendar helpers', () => {
  it('parses, formats and shifts month keys across year boundaries', () => {
    expect(parseMonthKey('2026-09', new Date('2000-01-01T00:00:00Z'), 'UTC')).toEqual({
      year: 2026,
      monthIndex: 8,
    });
    expect(formatMonthKey({ year: 2026, monthIndex: 8 })).toBe('2026-09');
    expect(shiftCalendarMonth({ year: 2026, monthIndex: 11 }, 1)).toEqual({
      year: 2027,
      monthIndex: 0,
    });
  });

  it('builds a fixed six-week grid with the requested week start', () => {
    const mondayGrid = buildMonthGrid({ year: 2026, monthIndex: 8 }, 1);
    expect(mondayGrid).toHaveLength(42);
    expect(mondayGrid[0]).toEqual({ dateKey: null, dayNumber: null });
    expect(mondayGrid[1]).toEqual({ dateKey: '2026-09-01', dayNumber: 1 });
    expect(mondayGrid[30]).toEqual({ dateKey: '2026-09-30', dayNumber: 30 });
    expect(mondayGrid[31]).toEqual({ dateKey: null, dayNumber: null });
  });

  it('pads the server query so client-local month boundaries are not dropped', () => {
    const range = getMonthQueryRange({ year: 2026, monthIndex: 8 });
    expect(range.gte.toISOString()).toBe('2026-08-30T12:00:00.000Z');
    expect(range.lt.toISOString()).toBe('2026-10-02T12:00:00.000Z');
  });

  it('resolves date keys in an explicit timezone', () => {
    const instant = new Date('2026-09-01T00:30:00.000Z');
    expect(dateKeyInTimeZone(instant, 'UTC')).toBe('2026-09-01');
    expect(dateKeyInTimeZone(instant, 'America/Los_Angeles')).toBe('2026-08-31');
  });

  it('validates real calendar day keys including leap years', () => {
    expect(isDateKey('2026-09-12')).toBe(true);
    expect(isDateKey('2024-02-29')).toBe(true);
    expect(isDateKey('2026-02-29')).toBe(false);
    expect(isDateKey('2026-13-01')).toBe(false);
    expect(isDateKey('2026-04-31')).toBe(false);
    expect(isDateKey('2026-9-12')).toBe(false);
    expect(isDateKey(undefined)).toBe(false);
  });

  it('uses the explicit timezone for the fallback month', () => {
    const fallback = new Date('2026-09-01T00:30:00.000Z');
    expect(parseMonthKey(undefined, fallback, 'America/Los_Angeles')).toEqual({
      year: 2026,
      monthIndex: 7,
    });
  });

  it('accepts a known IANA zone from the client and falls back otherwise', () => {
    expect(resolveCalendarTimeZone('America/Los_Angeles', 'UTC')).toBe('America/Los_Angeles');
    expect(resolveCalendarTimeZone('Europe/Paris', 'UTC')).toBe('Europe/Paris');
    expect(resolveCalendarTimeZone(undefined, 'Europe/Paris')).toBe('Europe/Paris');
    expect(resolveCalendarTimeZone('', 'Europe/Paris')).toBe('Europe/Paris');
    expect(resolveCalendarTimeZone('Mars/Olympus_Mons', 'UTC')).toBe('UTC');
    expect(resolveCalendarTimeZone('Europe/Paris; DROP', 'UTC')).toBe('UTC');
  });

  it('exports the full history, narrowed only by the program filter', () => {
    expect(buildHistoryCsvHref(undefined)).toBe('/api/history/csv');
    expect(buildHistoryCsvHref('program-1')).toBe('/api/history/csv?programId=program-1');
  });
});

describe('history date-only and month-boundary projection', () => {
  it('keeps date-only rows on their stored local date in every viewer zone', () => {
    const dateOnly = {
      id: 'a',
      startedAt: '2026-12-22T12:00:00.000Z',
      localDate: '2026-12-22',
      datePrecision: 'date-only',
    };
    for (const zone of ['UTC', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/Los_Angeles']) {
      expect(historySessionDateKey(dateOnly, zone)).toBe('2026-12-22');
    }
    expect(hasRecordedClock(dateOnly)).toBe(false);
    expect(isDateOnlyHistorySession(dateOnly)).toBe(true);
  });

  it('uses the real instant for timed and legacy sessions in the selected zone', () => {
    const timed = {
      id: 'b',
      startedAt: '2026-12-22T06:55:00.000Z',
      localDate: '2026-12-22',
      datePrecision: 'interval',
    };
    expect(historySessionDateKey(timed, 'America/Los_Angeles')).toBe('2026-12-21');
    expect(historySessionDateKey(timed, 'Asia/Tokyo')).toBe('2026-12-22');
    expect(hasRecordedClock(timed)).toBe(true);
    const legacy = { id: 'c', startedAt: '2026-12-22T06:55:00.000Z' };
    expect(historySessionDateKey(legacy, 'America/Los_Angeles')).toBe('2026-12-21');
    // Invalid/missing date-only metadata falls back to the real instant.
    expect(
      historySessionDateKey(
        {
          startedAt: '2026-12-22T06:55:00.000Z',
          localDate: '2026-02-30',
          datePrecision: 'date-only',
        },
        'UTC',
      ),
    ).toBe('2026-12-22');
  });

  it('sorts timed rows before date-only rows with a stable ID tie-break', () => {
    const rows = [
      {
        id: 'z',
        startedAt: '2026-12-22T12:00:00.000Z',
        localDate: '2026-12-22',
        datePrecision: 'date-only',
      },
      { id: 'b', startedAt: '2026-12-22T10:00:00.000Z' },
      { id: 'a', startedAt: '2026-12-22T10:00:00.000Z' },
    ];
    expect([...rows].sort(compareHistorySessions).map((r) => r.id)).toEqual(['a', 'b', 'z']);
  });

  it('builds exact localDate month bounds across year and leap boundaries', () => {
    expect(getMonthDateKeyBounds({ year: 2026, monthIndex: 11 })).toEqual({
      firstKey: '2026-12-01',
      nextFirstKey: '2027-01-01',
    });
    expect(getMonthDateKeyBounds({ year: 2024, monthIndex: 1 })).toEqual({
      firstKey: '2024-02-01',
      nextFirstKey: '2024-03-01',
    });
  });
});
