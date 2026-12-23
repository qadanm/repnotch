export interface CalendarMonth {
  year: number;
  monthIndex: number;
}

export interface CalendarDayCell {
  dateKey: string | null;
  dayNumber: number | null;
}

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_ZONE_PATTERN = /^[A-Za-z0-9_+/-]{1,64}$/;
const QUERY_PADDING_MS = 36 * 60 * 60 * 1000;

// The calendar buckets sessions by the lifter's day, not the server's. The
// client sends its IANA zone as `?tz=`; anything the runtime does not know
// (or a missing param on the first paint) falls back to the server zone.
export function resolveCalendarTimeZone(value: string | undefined, fallback: string): string {
  if (!value || !TIME_ZONE_PATTERN.test(value)) return fallback;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return fallback;
  }
}

// Full-history CSV export, narrowed only by the program filter. The month
// shown in the calendar is a view, not an export scope (review of #351).
export function buildHistoryCsvHref(programId: string | undefined): string {
  const params = new URLSearchParams();
  if (programId) params.set('programId', programId);
  const qs = params.toString();
  return qs ? `/api/history/csv?${qs}` : '/api/history/csv';
}

export function formatMonthKey(month: CalendarMonth): string {
  return `${month.year}-${String(month.monthIndex + 1).padStart(2, '0')}`;
}

export function parseMonthKey(
  value: string | undefined,
  fallback = new Date(),
  timeZone?: string,
): CalendarMonth {
  const match = value?.match(MONTH_PATTERN);
  if (match) {
    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    if (year >= 1970 && year <= 9999 && monthIndex >= 0 && monthIndex <= 11) {
      return { year, monthIndex };
    }
  }

  const fallbackDateKey = dateKeyInTimeZone(fallback, timeZone);
  return {
    year: Number(fallbackDateKey.slice(0, 4)),
    monthIndex: Number(fallbackDateKey.slice(5, 7)) - 1,
  };
}

export function shiftCalendarMonth(month: CalendarMonth, delta: number): CalendarMonth {
  const shifted = new Date(Date.UTC(month.year, month.monthIndex + delta, 1));
  return { year: shifted.getUTCFullYear(), monthIndex: shifted.getUTCMonth() };
}

export function buildMonthGrid(month: CalendarMonth, weekStartsOn: 0 | 1): CalendarDayCell[] {
  const firstWeekday = new Date(Date.UTC(month.year, month.monthIndex, 1)).getUTCDay();
  const leadingCells = (firstWeekday - weekStartsOn + 7) % 7;
  const daysInMonth = new Date(Date.UTC(month.year, month.monthIndex + 1, 0)).getUTCDate();
  const cells: CalendarDayCell[] = [];

  for (let index = 0; index < 42; index += 1) {
    const dayNumber = index - leadingCells + 1;
    if (dayNumber < 1 || dayNumber > daysInMonth) {
      cells.push({ dateKey: null, dayNumber: null });
      continue;
    }

    cells.push({
      dateKey: `${month.year}-${String(month.monthIndex + 1).padStart(2, '0')}-${String(dayNumber).padStart(2, '0')}`,
      dayNumber,
    });
  }

  return cells;
}

export function getMonthQueryRange(month: CalendarMonth): { gte: Date; lt: Date } {
  const start = Date.UTC(month.year, month.monthIndex, 1);
  const end = Date.UTC(month.year, month.monthIndex + 1, 1);
  return {
    gte: new Date(start - QUERY_PADDING_MS),
    lt: new Date(end + QUERY_PADDING_MS),
  };
}

// Exact `YYYY-MM-DD` bounds for date-only sessions kept in localDate. Used by
// the server query so date-only rows never depend on their placeholder UTC
// noon timestamp or a viewer timezone.
export function getMonthDateKeyBounds(month: CalendarMonth): {
  firstKey: string;
  nextFirstKey: string;
} {
  const first = new Date(Date.UTC(month.year, month.monthIndex, 1));
  const next = new Date(Date.UTC(month.year, month.monthIndex + 1, 1));
  return {
    firstKey: first.toISOString().slice(0, 10),
    nextFirstKey: next.toISOString().slice(0, 10),
  };
}

// Server query filter shared with integration tests: padded real-instant range
// plus an exact localDate range for date-only rows. Callers still post-filter
// with historySessionDateKey in the viewer zone to exclude adjacent days.
export function historyMonthOrFilter(month: CalendarMonth): Array<Record<string, unknown>> {
  const range = getMonthQueryRange(month);
  const keys = getMonthDateKeyBounds(month);
  return [
    { startedAt: range },
    {
      datePrecision: 'date-only',
      localDate: { gte: keys.firstKey, lt: keys.nextFirstKey },
    },
  ];
}

export interface HistorySessionTimeFields {
  startedAt: string | Date;
  localDate?: string | null;
  datePrecision?: string | null;
}

export function isValidTimeZone(value: string | null | undefined): value is string {
  if (!value || !TIME_ZONE_PATTERN.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

// Date-only records always use their stored local calendar date in every
// viewer timezone; timed/legacy records use the real instant in the viewer's
// selected calendar zone. No invented clock is ever projected onto a date-only
// record.
export function isDateOnlyHistorySession(session: HistorySessionTimeFields): boolean {
  return session.datePrecision === 'date-only' && isDateKey(session.localDate ?? undefined);
}

export function historySessionDateKey(
  session: HistorySessionTimeFields,
  viewerZone?: string,
): string {
  if (isDateOnlyHistorySession(session)) return session.localDate!;
  return dateKeyInTimeZone(session.startedAt, viewerZone);
}

export function hasRecordedClock(session: HistorySessionTimeFields): boolean {
  return !isDateOnlyHistorySession(session);
}

// Timed sessions keep their real chronological order; date-only sessions have
// no recorded clock and sort after timed rows within a day, with a stable ID
// tie-break so server/client ordering never varies.
export function compareHistorySessions(
  a: HistorySessionTimeFields & { id: string },
  b: HistorySessionTimeFields & { id: string },
): number {
  const aDateOnly = isDateOnlyHistorySession(a);
  const bDateOnly = isDateOnlyHistorySession(b);
  if (aDateOnly !== bDateOnly) return aDateOnly ? 1 : -1;
  if (!aDateOnly) {
    const aTime = a.startedAt instanceof Date ? a.startedAt.getTime() : Date.parse(a.startedAt);
    const bTime = b.startedAt instanceof Date ? b.startedAt.getTime() : Date.parse(b.startedAt);
    if (aTime !== bTime) return aTime - bTime;
  }
  return a.id.localeCompare(b.id);
}

export function dateKeyInTimeZone(value: Date | string, timeZone?: string): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const formatter = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error('Unable to resolve a calendar date.');
  }

  return `${year}-${month}-${day}`;
}

export function isDateKey(value: string | undefined): value is string {
  if (!value || !DATE_KEY_PATTERN.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (year < 1970 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}
