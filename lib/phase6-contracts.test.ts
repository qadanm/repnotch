import { describe, expect, it } from 'vitest';
import {
  CARDIO_TYPES,
  CARDIO_FAMILY,
  normalizeCardio,
  localDateTimeToInstant,
  machineToday,
  cardioOverlap,
  cardioProjection,
  equipmentCandidates,
  comparable,
  latestExact,
  canonical,
} from './phase6-contracts.mjs';
import {
  fingerprint,
  receiptDecision,
  resolutionDecision,
  relinkPortable,
} from './phase6-server.mjs';

const id = 'a1234567-abcd-4234-8123-abcdef123456';
const body = {
  kind: 'cardio' as const,
  version: 3 as const,
  opId: id,
  activity: 'walk' as const,
  durationSec: 600,
  localDate: '2026-12-22',
  zone: 'America/Los_Angeles',
};
const ctx = {
  now: new Date('2026-12-23T03:00:00Z'),
  ownsGym: (gymId: string) => gymId === 'gym-a',
};
const norm = (diff: Record<string, unknown>) => normalizeCardio({ ...body, ...diff }, ctx);

describe('Phase 6 cardio contract (reference parity)', () => {
  it('accepts each optional cardio type without inventing distance', () => {
    expect(CARDIO_TYPES).toEqual(['walk', 'treadmill', 'bike', 'elliptical']);
    expect(CARDIO_FAMILY).toEqual({
      walk: 'walking',
      treadmill: 'walking',
      bike: 'cycling',
      elliptical: 'elliptical',
    });
    for (const activity of CARDIO_TYPES) {
      const record = norm({ activity });
      expect(record.distanceM).toBeNull();
      expect(record.precision).toBe('date-only');
      expect(record.interval).toBeNull();
    }
  });

  it.each([
    ['missing duration', { durationSec: undefined }],
    ['zero duration', { durationSec: 0 }],
    ['fraction duration', { durationSec: 1.5 }],
    ['bad activity', { activity: 'run' }],
    ['bad unit', { distance: { value: 1, unit: 'm' } }],
    ['negative distance', { distance: { value: -1, unit: 'mi' } }],
    ['infinite distance', { distance: { value: Infinity, unit: 'km' } }],
    ['bad date', { localDate: '2026-02-30' }],
    ['future date', { localDate: '2026-12-23' }],
    ['bad zone', { zone: 'bad' }],
    ['bad operation', { version: 2 }],
    ['bad id', { opId: 'x' }],
    ['unknown field', { calories: 666 }],
    ['inapplicable details', { details: { resistanceLevel: 1 } }],
    ['foreign gym', { activity: 'bike', gymId: 'gym-b' }],
    ['walk gym', { gymId: 'gym-a' }],
    ['future endpoint', { startInstant: '2026-12-23T02:59:00Z' }],
    ['fake date clock', { startInstant: '2026-12-23T00:00:00' }],
  ])('rejects %s', (_label, diff) => {
    expect(() => norm(diff as Record<string, unknown>)).toThrow();
  });

  it('converts typed miles once and keeps the entered value/unit', () => {
    const record = norm({ distance: { value: 1, unit: 'mi' } });
    expect(record.distanceM).toBe(1609.344);
    expect(record.distance).toEqual({ value: 1, unit: 'mi' });
    expect(record.durationSec).toBe(600);
  });

  it('derives an interval only from an explicit UTC start + duration', () => {
    expect(norm({ startInstant: '2026-12-22T21:00:00Z' }).interval).toEqual({
      start: '2026-12-22T21:00:00.000Z',
      end: '2026-12-22T21:10:00.000Z',
    });
  });

  it('accepts explicit gym and applicable machine details only', () => {
    expect(
      norm({ activity: 'treadmill', gymId: 'gym-a', details: { inclinePct: 2 } }).details,
    ).toEqual({ inclinePct: 2 });
    expect(
      norm({ activity: 'bike', gymId: 'gym-a', details: { resistanceLevel: 8 } }).details,
    ).toEqual({ resistanceLevel: 8 });
  });

  it('rejects machine details outside actual console bounds', () => {
    expect(() => norm({ activity: 'treadmill', details: { inclinePct: 50 } })).toThrow();
    expect(() => norm({ activity: 'bike', details: { resistanceLevel: 1.5 } })).toThrow();
    expect(() => norm({ activity: 'treadmill', details: { speedKmh: 101 } })).toThrow();
  });
});

describe('Phase 6 machine-first Today and cardio overlap/projection', () => {
  it.each([
    [{}, 'start-machine'],
    [{ planned: true }, 'start-planned-machine'],
    [{ workoutDraft: true, planned: false }, 'resume-machine'],
    [{ recoveryRequired: true, workoutDraft: true }, 'recover-machine'],
    [{ finishPending: true }, 'review-machine-finish'],
    [{ lastFinished: true }, 'view-machine-workout'],
    [{ cardioReview: true, cardioPending: true }, 'start-machine'],
  ])('machineToday(%j) = %s', (args, expected) => {
    expect(machineToday(args)).toBe(expected);
  });

  it('matches symmetric manual/native overlap and allows distinct manual records', () => {
    const manual = {
      owner: 'a',
      source: 'manual',
      family: 'walking',
      opId: '1',
      localDate: '2026-12-22',
    };
    const native = { ...manual, source: 'native' };
    expect(cardioOverlap(manual, native)).toBe(true);
    expect(cardioOverlap(native, manual)).toBe(true);
    expect(cardioOverlap(manual, { ...manual, opId: '2' })).toBe(false);
    expect(cardioOverlap(manual, { ...manual, owner: 'b', source: 'native' })).toBe(false);
    expect(cardioOverlap(manual, { ...manual, family: 'cycling', source: 'native' })).toBe(false);
    expect(
      cardioOverlap(
        { ...manual, interval: { start: '2026-12-22T10:00:00Z', end: '2026-12-22T10:30:00Z' } },
        {
          ...native,
          interval: { start: '2026-12-22T10:30:00Z', end: '2026-12-22T11:00:00Z' },
        },
      ),
    ).toBe(false);
  });

  it('projects confirmed once and keeps pending/review separate with no invented distance', () => {
    const record = {
      owner: 'a',
      opId: '1',
      sessionId: 's',
      state: 'committed',
      activity: 'bike',
      durationSec: 600,
      distanceM: null,
    };
    expect(
      cardioProjection(
        [
          record,
          { ...record, opId: '2', state: 'review_kept_existing' },
          { ...record, owner: 'b', opId: '3' },
          { owner: 'a', opId: '4', state: 'pending' },
          { owner: 'a', opId: '5', state: 'review_open' },
          { owner: 'a', opId: '6', state: 'review_dismissed' },
        ],
        'a',
      ),
    ).toEqual({
      confirmed: 1,
      pending: 1,
      review: 1,
      byType: {
        bike: { count: 1, durationSec: 600, measuredDistanceM: 0, measuredDistanceCount: 0 },
      },
    });
    expect(() => cardioProjection([record, { ...record, durationSec: 800 }], 'a')).toThrow();
  });
});

describe('Phase 6 receipt/resolution/portable contracts', () => {
  it('canonical fingerprints are stable and reject non-canonical values', () => {
    expect(fingerprint({ b: 1, a: 2 })).toBe(fingerprint({ a: 2, b: 1 }));
    expect(() => canonical({ a: undefined })).toThrow();
  });

  const req = { owner: 'a', generation: 3, opId: '1', body: { x: 1 } };
  const row = {
    owner: 'a',
    generation: 3,
    opId: '1',
    fingerprint: fingerprint(req.body),
    state: 'review_open',
    reviewId: 'r',
  };

  it('fences receipt scope, generation and changed body', () => {
    expect(receiptDecision({ ...req, owner: 'b' }, row, 3)).toEqual({ state: 'not_found' });
    expect(receiptDecision(req, row, 4)).toEqual({ state: 'stale_generation' });
    expect(receiptDecision({ ...req, body: { x: 2 } }, row, 3)).toEqual({ state: 'conflict' });
    for (const state of [
      'review_open',
      'review_imported',
      'review_kept_existing',
      'review_dismissed',
      'committed',
    ]) {
      expect(receiptDecision(req, { ...row, state }, 3).state).toBe(state);
    }
  });

  const resolution = {
    owner: 'a',
    reviewId: 'r',
    key: 'key',
    body: { action: 'keep_existing', note: 'yes' },
  };
  const review = {
    owner: 'a',
    id: 'r',
    state: 'open',
    targetId: 's',
    targetRevision: 2,
    targetKind: 'walk',
    sourceIdentity: 'sample',
  };
  const target = {
    owner: 'a',
    id: 's',
    revision: 2,
    kind: 'walk',
    finished: true,
    provenance: 'manual',
  };

  it('requires an owned, unchanged target and rejects manual deletion', () => {
    expect(resolutionDecision(resolution, review, target)).toBe('apply');
    for (const [label, change] of [
      ['foreign', { owner: 'b' }],
      ['stale', { revision: 3 }],
      ['wrong type', { kind: 'bike' }],
      ['unfinished', { finished: false }],
    ] as const) {
      expect(resolutionDecision(resolution, review, { ...target, ...change }), label).toBe(
        'conflict',
      );
    }
    expect(
      resolutionDecision({ ...resolution, body: { action: 'delete_imported' } }, review, target),
    ).toBe('conflict');
    expect(
      resolutionDecision({ ...resolution, body: { action: 'delete_imported' } }, review, {
        ...target,
        provenance: 'native-import',
        sourceIdentity: 'sample',
      }),
    ).toBe('apply');
  });

  it('replays exact resolution and conflicts on changed body', () => {
    const resolved = {
      ...review,
      state: 'resolved',
      resolutionKey: 'key',
      resolutionFingerprint: fingerprint(resolution.body),
    };
    expect(resolutionDecision(resolution, resolved, null)).toBe('replay');
    expect(
      resolutionDecision(
        { ...resolution, body: { ...resolution.body, note: 'changed' } },
        resolved,
        null,
      ),
    ).toBe('conflict');
  });

  it('relinks only validated portable indexes and rejects raw ids', () => {
    expect(relinkPortable({ note: 'x' }, { existingSessionId: 0 }, ['new-id'], ['note'])).toEqual({
      note: 'x',
      existingSessionId: 'new-id',
    });
    expect(() =>
      relinkPortable({ existingSessionId: 'foreign' }, {}, ['new-id'], ['note']),
    ).toThrow();
    expect(() => relinkPortable({}, { existingSessionId: 2 }, ['new-id'], [])).toThrow();
  });
});

describe('Phase 6 equipment insights', () => {
  const gear = {
    owner: 'a',
    gymId: 'gym',
    station: 'leg',
    variant: 'std',
    alias: 'Window',
    id: 'id',
  };

  it('scopes exact candidates and sorts recent then label then id', () => {
    expect(
      equipmentCandidates(
        [
          gear,
          { ...gear, id: 'id2' },
          { ...gear, id: 'recent', lastUsed: '2026-12-22' },
          { ...gear, id: 'other', gymId: 'other' },
          { ...gear, id: 'arch', archived: true },
        ],
        gear,
      ).map((x) => x.id),
    ).toEqual(['recent', 'id', 'id2']);
  });

  const set = {
    owner: 'a',
    gymId: 'gym',
    equipmentId: 'id',
    kind: 'weight',
    canonicalKg: 20,
    reps: 12,
    date: '2026-12-22',
    id: 'set',
  };

  it('compares only same exact equipment/owner/gym/kind and equal reps', () => {
    expect(comparable(set, { ...set, canonicalKg: 21 })).toBe(true);
    for (const change of [
      { equipmentId: null },
      { equipmentId: 'other' },
      { gymId: 'other' },
      { reps: 10 },
      { kind: 'ordinal' },
      { owner: 'b' },
    ]) {
      expect(comparable(set, { ...set, ...change }), JSON.stringify(change)).toBe(false);
    }
  });

  it('does not chart single points, unknown gear or other-gym records', () => {
    expect(
      latestExact(
        [
          set,
          { ...set, id: 'another', date: '2026-12-21', reps: 10 },
          { ...set, date: '2026-12-23', gymId: 'other' },
        ],
        set,
      ).chart,
    ).toBe(false);
    expect(latestExact([set], { ...set, equipmentId: null })).toEqual({
      latest: null,
      prior: null,
      chart: false,
    });
  });
});

describe('Phase 6 explicit local clock conversion', () => {
  it('converts a normal local time and rejects DST gaps/ambiguities', async () => {
    const { localDateTimeToInstant } = await import('./phase6-contracts.mjs');
    expect(localDateTimeToInstant('2026-12-22', '10:30', 'America/Los_Angeles')).toEqual({
      ok: true,
      instant: '2026-12-22T18:30:00.000Z',
    });
    expect(localDateTimeToInstant('2026-03-08', '02:30', 'America/Los_Angeles')).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(localDateTimeToInstant('2026-11-01', '01:30', 'America/Los_Angeles')).toEqual({
      ok: false,
      reason: 'ambiguous',
    });
  });
});

describe('Phase 6 exact equipment quick chooser', () => {
  it('offers recency-first equipment for the current station/variant only, hiding archived/unknown', async () => {
    const { equipmentChoices } = await import('./phase6-contracts.mjs');
    const setup = (id: string, extra: Record<string, unknown> = {}) => ({
      equipmentId: id,
      station: 'chest-press',
      variant: 'standard',
      machineNumber: id,
      name: `Chest press ${id}`,
      alias: null,
      seat: '',
      adjustments: '',
      lastUsedAt: null,
      ...extra,
    });
    const rows = [
      setup('b', { alias: 'Near window' }),
      setup('a', { alias: 'Near window' }),
      setup('recent', { alias: 'By the mirror', lastUsedAt: 1000 }),
      setup('old', { lastUsedAt: 500 }),
      setup('archived', { archived: true, lastUsedAt: 9999 }),
      setup('other-variant', { variant: 'alternative', lastUsedAt: 9999 }),
      setup('other-station', { station: 'leg-press', lastUsedAt: 9999 }),
      setup('no-id', { equipmentId: null, lastUsedAt: 9999 }),
    ];
    const choices = equipmentChoices(rows, { station: 'chest-press', variant: 'standard' });
    expect(choices.map((c: { id: string }) => c.id)).toEqual(['recent', 'old', 'a', 'b']);
    // Duplicate labels are disambiguated with known details, not just alias.
    const a = choices.find((c: { id: string }) => c.id === 'a')!;
    const b = choices.find((c: { id: string }) => c.id === 'b')!;
    expect(a.label).toBe('Near window');
    expect(a.detail).toContain('#a');
    expect(b.detail).toContain('#b');
    expect(a.detail).not.toBe(b.detail);
    expect(choices[0]!.label).toBe('By the mirror');
    expect(choices[0]!.recent).toBe(true);
  });

  it('shows seat/pad details when two units share a label and machine number', async () => {
    const { equipmentChoices } = await import('./phase6-contracts.mjs');
    const base = {
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '2',
      name: 'Leg press #2',
      alias: 'Leg press',
      lastUsedAt: null,
      archived: false,
    };
    const rows = [
      { ...base, equipmentId: 'one', seat: '4', adjustments: 'Pad 2' },
      { ...base, equipmentId: 'two', seat: '6', adjustments: 'Pad 4' },
    ];
    const choices = equipmentChoices(rows, { station: 'leg-press', variant: 'standard' });
    expect(choices).toHaveLength(2);
    expect(choices[0]!.label).toBe('Leg press');
    expect(choices[0]!.detail).not.toBe(choices[1]!.detail);
    expect(`${choices[0]!.detail} ${choices[1]!.detail}`).toMatch(/Seat 4|Seat 6/);
  });
});

describe('Phase 7 wall-time regressions', () => {
  it.each([
    ['2026-04-05', '01:45', 'Australia/Lord_Howe', 'ambiguous'],
    ['2026-10-04', '02:15', 'Australia/Lord_Howe', 'invalid'],
    ['2026-11-01', '01:30', 'America/Los_Angeles', 'ambiguous'],
    ['2026-03-08', '02:30', 'America/Los_Angeles', 'invalid'],
    ['2026-02-30', '12:00', 'UTC', 'invalid'],
    ['2011-12-30', '12:00', 'Pacific/Apia', 'invalid'],
  ])('rejects %s %s %s (%s)', (date, clock, zone, reason) => {
    expect(localDateTimeToInstant(date, clock, zone)).toEqual({ ok: false, reason });
  });
  it('accepts a normal fractional-offset local time', () => {
    expect(localDateTimeToInstant('2026-12-22', '15:45', 'Asia/Kathmandu')).toEqual({
      ok: true,
      instant: '2026-12-22T10:00:00.000Z',
    });
  });
});
