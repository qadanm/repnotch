import { describe, expect, it } from 'vitest';
import {
  allKnownExerciseNames,
  canonicalMachinePayload,
  complete,
  effortFromStored,
  exerciseMachineKey,
  getStation,
  inchesToCm,
  kgToLb,
  lbToKg,
  machineKey,
  milesToMeters,
  nextIncompleteStation,
  normalizeLiftSets,
  parseExerciseMachineKey,
  parseMachineKey,
  rirForEffort,
  rirForStoredEffort,
  stationCounts,
  stationVariantByName,
  stations,
  resolveWalkTimestamp,
  localDateInputValue,
  suggestion,
  validateLiftSets,
  variantNames,
  week,
  weeklySummary,
  type Lift,
  type LiftInput,
} from './machines';

const row: Lift = {
  station: 'leg-press',
  variant: 'standard',
  machineNumber: '',
  lb: 50,
  reps: 12,
  easy: true,
  at: 1,
};

const NOW = new Date(2026, 11, 20, 12, 0).getTime();

function fullCircuit(variant: 'standard' | 'alternative' = 'standard'): Lift[] {
  return stations.flatMap((station) =>
    [0, 1].map(() => ({
      ...row,
      station: station.id,
      variant,
      at: NOW - 10_000 + station.index,
    })),
  );
}

describe('Machine Day stations', () => {
  it('defines eight ordered pairs with durable ids', () => {
    expect(stations).toHaveLength(8);
    expect(stations.map((s) => s.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(stations.map((s) => s.id)).size).toBe(8);
    expect(stations.every((s) => s.variants.length === 2)).toBe(true);
    expect(stations[0]!.variants[0]!.name).toBe('Leg press');
    expect(stations[0]!.variants[1]!.name).toBe('Horizontal leg press');
    expect(stations[2]!.variants[1]!.cue).toContain('parallel handles');
    expect(stations[7]!.variants[1]!.name).toBe('Cable pushdown');
  });

  it('maps every display label, including starter legacy names, to station and variant', () => {
    expect(variantNames()).toHaveLength(16);
    expect(stationVariantByName('Leg press')).toEqual({
      station: 'leg-press',
      variant: 'standard',
      legacy: false,
    });
    expect(stationVariantByName('Cable pushdown')).toEqual({
      station: 'triceps-extension',
      variant: 'alternative',
      legacy: false,
    });
    expect(stationVariantByName('Biceps curl')).toEqual({
      station: 'biceps-curl',
      variant: 'standard',
      legacy: true,
    });
    expect(stationVariantByName('Triceps extension')).toEqual({
      station: 'triceps-extension',
      variant: 'standard',
      legacy: true,
    });
    expect(stationVariantByName('Walking')).toBeNull();
    expect(allKnownExerciseNames()).toHaveLength(18);
  });

  it('round-trips machine and exercise keys', () => {
    const key = machineKey('lat-pulldown', 'alternative', ' 2 ');
    expect(key).toBe('lat-pulldown:alternative:2');
    expect(parseMachineKey(key)).toEqual({
      station: 'lat-pulldown',
      variant: 'alternative',
      machineNumber: '2',
    });
    expect(parseMachineKey('lat-pulldown:alternative:')).toEqual({
      station: 'lat-pulldown',
      variant: 'alternative',
      machineNumber: '',
    });
    expect(parseMachineKey('nope:standard:')).toBeNull();
    expect(parseMachineKey('lat-pulldown:weird:')).toBeNull();
    expect(parseExerciseMachineKey(exerciseMachineKey('seated-row', 'standard'))).toEqual({
      station: 'seated-row',
      variant: 'standard',
    });
    expect(parseExerciseMachineKey('seated-row')).toBeNull();
  });
});

describe('walk event date', () => {
  it('keeps today as now and a past day at local noon', () => {
    const now = new Date(2026, 11, 21, 9, 30, 0).getTime();
    expect(resolveWalkTimestamp('2026-12-21', now)).toEqual({ ok: true, at: now });
    expect(resolveWalkTimestamp('2026-12-20', now)).toEqual({
      ok: true,
      at: new Date(2026, 11, 20, 12, 0, 0, 0).getTime(),
    });
    expect(localDateInputValue(now)).toBe('2026-12-21');
  });

  it('refuses future or impossible dates', () => {
    const now = new Date(2026, 11, 21, 9, 30, 0).getTime();
    expect(resolveWalkTimestamp('2026-12-22', now)).toEqual({ ok: false, reason: 'future' });
    expect(resolveWalkTimestamp('2026-02-31', now)).toEqual({ ok: false, reason: 'invalid' });
    expect(resolveWalkTimestamp('', now)).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('load suggestion', () => {
  it('leaves the starting weight blank', () => expect(suggestion([], 5)).toBeNull());

  it('advances one available step after two easy sets', () =>
    expect(suggestion([row, row], 5)).toEqual({ lb: 55, up: true, stepLb: 5 }));

  it('accepts a configured object as well as a bare step', () =>
    expect(suggestion([row, row], { stepLb: 5, stackPinsLb: [] })).toEqual({
      lb: 55,
      up: true,
      stepLb: 5,
    }));

  it('holds when effort, weight, step or reps are unsuitable', () => {
    for (const patch of [{ easy: false }, { easy: null }, { reps: 11 }, { lb: 55 }]) {
      expect(suggestion([{ ...row, ...patch }, row], 5)?.up).toBe(false);
    }
    for (const step of [0, 10, NaN, -1]) {
      expect(suggestion([row, row], step)?.up).toBe(false);
    }
    expect(suggestion([row], 5)?.up).toBe(false);
    expect(suggestion([row, row], 0)?.lb).toBe(50);
  });

  it('caps the offered increase at ten percent', () => {
    const heavy = { ...row, lb: 60, reps: 12, easy: true };
    expect(suggestion([heavy, heavy], 6)).toEqual({ lb: 66, up: true, stepLb: 6 });
    expect(suggestion([heavy, heavy], 6.01)?.up).toBe(false);
    expect(suggestion([heavy, heavy], 5.999)?.up).toBe(true);
  });

  it('matches the next real stack pin when configured', () => {
    expect(suggestion([row, row], { stepLb: 2.5, stackPinsLb: [50, 55, 60] })).toEqual({
      lb: 55,
      up: true,
      stepLb: 5,
    });
    expect(suggestion([row, row], { stepLb: 5, stackPinsLb: [50, 62] })?.up).toBe(false);
    expect(suggestion([row, row], { stepLb: 5, stackPinsLb: [50, 70] })?.up).toBe(false);
    expect(suggestion([row, row], { stepLb: 5, stackPinsLb: [40, 50] })?.up).toBe(false);
    expect(suggestion([{ ...row, easy: null }, row], { stackPinsLb: [50, 55] })?.up).toBe(false);
  });

  it('keeps unknown effort unknown in both directions', () => {
    expect(effortFromStored({ rir: null, notes: null })).toBeNull();
    expect(effortFromStored({ rir: 2, notes: null })).toBe(true);
    expect(effortFromStored({ rir: 1, notes: null })).toBe(false);
    expect(effortFromStored({ rir: null, notes: 'Two or more reps left' })).toBe(true);
    expect(effortFromStored({ rir: null, notes: 'felt fine' })).toBeNull();
    expect(rirForEffort(true)).toBe(2);
    expect(rirForEffort(false)).toBeNull();
    expect(rirForEffort(null)).toBeNull();
  });
});

describe('complete() and validation', () => {
  it('counts alternatives once per station', () => {
    expect(complete(fullCircuit('alternative'))).toBe(true);
    expect(complete(fullCircuit('standard'))).toBe(true);
    expect(complete(fullCircuit('standard').slice(1))).toBe(false);
  });

  it('rejects mixed variants on one station', () => {
    const sets = fullCircuit();
    sets[1] = { ...sets[1]!, variant: 'alternative' };
    expect(complete(sets)).toBe(false);
    expect(validateLiftSets(sets)).toEqual({ ok: false, code: 'mixed-variant' });
  });

  it('rejects mixed machine numbers on one station', () => {
    const sets = fullCircuit();
    sets[1] = { ...sets[1]!, machineNumber: '2' };
    expect(complete(sets)).toBe(false);
    expect(validateLiftSets(sets)).toEqual({ ok: false, code: 'mixed-machine' });
  });

  it('rejects repeated extra sets, unknown stations, and malformed input', () => {
    const sets = fullCircuit();
    expect(complete([...sets, sets[0]!])).toBe(false);
    expect(
      complete([
        { ...sets[0]!, station: 'Leg press' as unknown as Lift['station'] },
        ...sets.slice(1),
      ]),
    ).toBe(false);
    expect(
      complete([{ ...sets[0]!, variant: 'other' as unknown as Lift['variant'] }, ...sets.slice(1)]),
    ).toBe(false);
    expect(complete(null as unknown as Lift[])).toBe(false);
    expect(complete([{ ...sets[0]!, reps: 1.5 }, ...sets.slice(1)])).toBe(false);
    expect(complete([{ ...sets[0]!, lb: -5 }, ...sets.slice(1)])).toBe(false);
    expect(complete([{ ...sets[0]!, reps: 101 }, ...sets.slice(1)])).toBe(false);
    expect(complete([{ ...sets[0]!, at: 'now' as unknown as number }, ...sets.slice(1)])).toBe(
      false,
    );
  });

  it('accepts an early partial workout but not a complete check', () => {
    const partial: LiftInput[] = [row];
    expect(validateLiftSets(partial, { allowPartial: true }).ok).toBe(true);
    expect(complete(partial)).toBe(false);
    expect(validateLiftSets([], { allowPartial: true })).toEqual({ ok: false, code: 'empty' });
  });

  it('bounds order, span, future skew and stale drafts', () => {
    const base = { ...row, at: NOW };
    expect(validateLiftSets([base], { now: NOW, allowPartial: true }).ok).toBe(true);
    expect(
      validateLiftSets([{ ...base, at: NOW + 10 * 60_000 }], { now: NOW, allowPartial: true }),
    ).toEqual({ ok: false, code: 'future' });
    expect(
      validateLiftSets([{ ...base, at: NOW + 60_000 }], { now: NOW, allowPartial: true }).ok,
    ).toBe(true);
    // Old drafts stay savable as recorded so recovery never strands them.
    expect(
      validateLiftSets([{ ...base, at: NOW - 400 * 24 * 60 * 60_000 }], {
        now: NOW,
        allowPartial: true,
      }).ok,
    ).toBe(true);
    expect(
      validateLiftSets(
        [
          { ...base, at: NOW - 2 * 24 * 60 * 60_000 },
          { ...base, station: 'chest-press', at: NOW - 2 * 24 * 60 * 60_000 + 1000 },
        ],
        { now: NOW, allowPartial: true },
      ).ok,
    ).toBe(true);
    expect(
      validateLiftSets(
        [
          { ...base, at: NOW - 60_000 },
          { ...base, station: 'chest-press', at: NOW - 120_000 },
        ],
        { now: NOW, allowPartial: true },
      ),
    ).toEqual({ ok: false, code: 'time-order' });
    expect(
      validateLiftSets(
        [
          { ...base, at: NOW - 25 * 60 * 60_000 },
          { ...base, station: 'chest-press', at: NOW },
        ],
        { now: NOW, allowPartial: true },
      ),
    ).toEqual({ ok: false, code: 'duration' });
  });
});

describe('station navigation and units', () => {
  it('selects the next unfinished station in order, wrapping around', () => {
    const counts = stationCounts([]);
    expect(
      nextIncompleteStation(
        counts,
        stations.map((s) => s.id),
        0,
      ),
    ).toBe('chest-press');
    counts['chest-press'] = 2;
    counts['leg-press'] = 2;
    counts['lat-pulldown'] = 2;
    counts['seated-row'] = 2;
    counts['seated-leg-curl'] = 2;
    counts['shoulder-press'] = 2;
    counts['biceps-curl'] = 2;
    expect(
      nextIncompleteStation(
        counts,
        stations.map((s) => s.id),
        6,
      ),
    ).toBe('triceps-extension');
    counts['triceps-extension'] = 2;
    expect(
      nextIncompleteStation(
        counts,
        stations.map((s) => s.id),
        7,
      ),
    ).toBeNull();
  });

  it('keeps exact unit conversions and does not double convert', () => {
    expect(lbToKg(200)).toBeCloseTo(90.718474, 9);
    expect(kgToLb(lbToKg(200))).toBeCloseTo(200, 9);
    expect(inchesToCm(40)).toBeCloseTo(101.6, 9);
    expect(milesToMeters(0.5)).toBeCloseTo(804.672, 9);
    expect(getStation('biceps-curl').variants[1].equipmentType).toBe('CABLE');
  });

  it('normalizes lift sets without changing identity', () => {
    const normalized = normalizeLiftSets([
      { ...row, station: 'leg-press', variant: 'standard', machineNumber: ' 2 ' },
    ]);
    expect(normalized[0]).toEqual({
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '2',
      lb: 50,
      reps: 12,
      easy: true,
      at: 1,
    });
    const a = canonicalMachinePayload({ kind: 'lift', id: 'x', sets: normalized });
    const b = canonicalMachinePayload({
      kind: 'lift',
      id: 'x',
      sets: normalizeLiftSets([
        { ...row, station: 'leg-press', variant: 'standard', machineNumber: '2', easy: true },
      ]),
    });
    expect(a).toBe(b);
    expect(
      canonicalMachinePayload({ kind: 'walk', id: 'y', miles: 1, minutes: 20, at: 5 }),
    ).not.toBe(canonicalMachinePayload({ kind: 'walk', id: 'y', miles: 1, minutes: 20, at: 6 }));
  });
});

describe('weekly progress', () => {
  it('keeps Sunday in the same local week across New Year', () => {
    expect(week(new Date(2027, 0, 3, 23, 59))).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
  });

  it('keeps Monday to Sunday across the DST spring forward', () => {
    const previous = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      expect(week(new Date(2026, 2, 8, 12, 0))).toEqual([
        '2026-03-02',
        '2026-03-03',
        '2026-03-04',
        '2026-03-05',
        '2026-03-06',
        '2026-03-07',
        '2026-03-08',
      ]);
      expect(week(new Date(2026, 10, 1, 23, 30))[0]).toBe('2026-10-26');
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });

  it('totals two half-mile walks into one mile and keeps partial days separate', () => {
    const now = new Date(2026, 11, 20, 12, 0);
    // Monday 2026-12-14 .. Sunday 2026-12-20.
    const monday = new Date(2026, 11, 14, 9, 0).getTime();
    const tuesday = new Date(2026, 11, 15, 9, 0).getTime();
    const wednesday = new Date(2026, 11, 16, 9, 0).getTime();
    const full = fullCircuit();
    const summary = weeklySummary(
      [
        // Two full sessions on Monday count as one full day.
        { at: monday, sets: full, walkMeters: 0 },
        { at: monday + 3600_000, sets: full, walkMeters: 0 },
        // Tuesday partial session is separate and not a full day.
        { at: tuesday, sets: full.slice(0, 6), walkMeters: 0 },
        // Two half-mile walks on Wednesday make the mile goal.
        { at: wednesday, sets: [], walkMeters: milesToMeters(0.5) },
        { at: wednesday + 3600_000, sets: [], walkMeters: milesToMeters(0.5) },
        // Session outside the week is ignored.
        { at: monday - 7 * 24 * 3600_000, sets: full, walkMeters: 100_000 },
      ],
      now,
    );
    expect(summary.fullDays).toBe(1);
    expect(summary.mileDays).toBe(1);
    expect(summary.partialDays).toBe(1);
    expect(summary.days[0]).toMatchObject({ day: '2026-12-14', full: true, partial: false });
    expect(summary.days[1]).toMatchObject({ day: '2026-12-15', full: false, partial: true });
    expect(summary.days[2]).toMatchObject({ day: '2026-12-16', full: false, walkGoal: true });
    expect(summary.strengthSets).toBe(32 + 6);
    expect(summary.strengthVolumeLb).toBeCloseTo((32 + 6) * 50 * 12, 6);
    // Walking does not inflate strength totals.
    expect(summary.walkMeters).toBeCloseTo(milesToMeters(1), 6);
    expect(summary.walkSessions).toBe(2);
  });

  it('builds an explicit-zone week with seven distinct days across year boundaries', () => {
    expect(week(new Date('2026-12-23T03:00:00.000Z'), 'America/Los_Angeles')).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ]);
    expect(week(new Date('2027-01-01T02:00:00.000Z'), 'Asia/Tokyo')[0]).toBe('2026-12-28');
    const summary = weeklySummary(
      [
        {
          at: Date.parse('2026-12-23T03:00:00.000Z'),
          localDate: '2026-12-22',
          sets: [],
          walkMeters: milesToMeters(1),
        },
      ],
      new Date('2026-12-23T03:00:00.000Z'),
      'America/Los_Angeles',
    );
    expect(summary.days.map((d) => d.day)).toHaveLength(7);
    expect(summary.days[1]).toMatchObject({ day: '2026-12-22', walkGoal: true });
  });

  it('does not mark a mile goal below one mile', () => {
    const now = new Date(2026, 11, 20, 12, 0);
    const summary = weeklySummary(
      [{ at: new Date(2026, 11, 20, 8, 0).getTime(), sets: [], walkMeters: milesToMeters(0.99) }],
      now,
    );
    expect(summary.mileDays).toBe(0);
    expect(summary.days[6]!.walkGoal).toBe(false);
    expect(
      weeklySummary(
        [{ at: new Date(2026, 11, 20, 8, 0).getTime(), sets: [], walkMeters: milesToMeters(1.01) }],
        now,
      ).mileDays,
    ).toBe(1);
  });

  it('counts a 1.00 mile Apple Health walk rounded to whole meters', () => {
    const now = new Date(2026, 11, 20, 12, 0);
    for (const stored of [1609, 1609.34, 1609.344]) {
      const summary = weeklySummary(
        [{ at: new Date(2026, 11, 20, 8, 0).getTime(), sets: [], walkMeters: stored }],
        now,
      );
      expect(summary.mileDays, String(stored)).toBe(1);
      expect(summary.days[6]!.walkGoal).toBe(true);
    }
    // 0.999 miles is still short of the goal.
    expect(
      weeklySummary(
        [{ at: new Date(2026, 11, 20, 8, 0).getTime(), sets: [], walkMeters: 1607 }],
        now,
      ).mileDays,
    ).toBe(0);
  });
});

describe('Phase 3 optional effort encoding', () => {
  it('keeps legacy easy=false unknown and stores explicit hard effort separately', () => {
    const base = {
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
      lb: 50,
      reps: 10,
      at: 1000,
    } as const;
    const legacy = normalizeLiftSets([{ ...base, easy: false }]);
    expect(legacy[0]?.easy).toBe(false);
    expect(legacy[0]?.effort).toBeUndefined();
    expect(canonicalMachinePayload({ kind: 'lift', id: 'x', sets: legacy })).not.toContain(
      'effort',
    );
    const explicit = normalizeLiftSets([{ ...base, easy: false, effort: false }]);
    expect(explicit[0]?.effort).toBe(false);
    expect(canonicalMachinePayload({ kind: 'lift', id: 'x', sets: explicit })).toContain(
      '"effort":false',
    );
    expect(rirForStoredEffort({ easy: false })).toBeNull();
    expect(rirForStoredEffort({ easy: true })).toBe(2);
    expect(rirForStoredEffort({ easy: false, effort: false })).toBe(1);
    expect(rirForStoredEffort({ easy: true, effort: true })).toBe(2);
    expect(rirForStoredEffort({ easy: false, effort: null })).toBeNull();
  });
});
