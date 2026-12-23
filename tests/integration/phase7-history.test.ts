import { describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { historyMonthOrFilter, historySessionDateKey } from '@/lib/history-calendar';

async function account(email = `p7-history-${Date.now()}-${Math.random()}@test.dev`) {
  return db.user.create({
    data: { email, passwordHash: 'fixture' },
    select: { id: true },
  });
}

describe('Phase 7 history month boundary projection', () => {
  it('includes exact localDate date-only rows, excludes adjacent padded days and respects viewer zone', async () => {
    const user = await account();
    const base = {
      userId: user.id,
      freestyle: true,
      finishedAt: new Date('2026-12-01T12:00:00Z'),
    };
    // Date-only row with a localDate in December but a deliberately adjacent
    // placeholder instant: only the localDate OR branch can find it.
    await db.session.create({
      data: {
        ...base,
        startedAt: new Date('2026-11-15T12:00:00Z'),
        localDate: '2026-12-01',
        timeZone: 'Pacific/Kiritimati',
        datePrecision: 'date-only',
      },
    });
    // Date-only row in November with a noon placeholder inside the padded
    // instant range: must be excluded by post-filter.
    await db.session.create({
      data: {
        ...base,
        startedAt: new Date('2026-11-30T12:00:00Z'),
        finishedAt: new Date('2026-11-30T12:10:00Z'),
        localDate: '2026-11-30',
        timeZone: 'America/Los_Angeles',
        datePrecision: 'date-only',
      },
    });
    // Timed interval near midnight UTC: Dec 1 in Tokyo, Nov 30 in Los Angeles.
    await db.session.create({
      data: {
        ...base,
        startedAt: new Date('2026-12-01T06:55:00Z'),
        finishedAt: new Date('2026-12-01T07:15:00Z'),
        localDate: '2026-12-01',
        timeZone: 'Asia/Tokyo',
        datePrecision: 'interval',
      },
    });
    // February leap boundary fixture next year.
    await db.session.create({
      data: {
        userId: user.id,
        freestyle: true,
        startedAt: new Date('2027-01-15T12:00:00Z'),
        finishedAt: new Date('2027-01-15T12:10:00Z'),
        localDate: '2027-02-01',
        timeZone: 'UTC',
        datePrecision: 'date-only',
      },
    });

    const rows = await db.session.findMany({
      where: {
        userId: user.id,
        finishedAt: { not: null },
        OR: historyMonthOrFilter({ year: 2026, monthIndex: 11 }) as never,
      },
      select: { id: true, startedAt: true, localDate: true, datePrecision: true },
      orderBy: { startedAt: 'asc' },
    });
    const inLa = rows.filter((row) =>
      historySessionDateKey(row, 'America/Los_Angeles').startsWith('2026-12-'),
    );
    const inTokyo = rows.filter((row) =>
      historySessionDateKey(row, 'Asia/Tokyo').startsWith('2026-12-'),
    );
    expect(inLa.map((row) => row.localDate)).toEqual(['2026-12-01']);
    expect(inTokyo.map((row) => row.localDate)).toEqual(['2026-12-01', '2026-12-01']);
    // The November date-only placeholder never leaks into December even
    // though its padded instant range included it.
    expect(rows.some((row) => row.localDate === '2026-11-30')).toBe(true);
    expect(inTokyo.some((row) => row.localDate === '2026-11-30')).toBe(false);

    const feb = await db.session.findMany({
      where: {
        userId: user.id,
        finishedAt: { not: null },
        OR: historyMonthOrFilter({ year: 2027, monthIndex: 1 }) as never,
      },
      select: { id: true, startedAt: true, localDate: true, datePrecision: true },
    });
    expect(
      feb
        .filter((row) => historySessionDateKey(row, 'UTC').startsWith('2027-02-'))
        .map((row) => row.localDate),
    ).toEqual(['2027-02-01']);
  });
});
