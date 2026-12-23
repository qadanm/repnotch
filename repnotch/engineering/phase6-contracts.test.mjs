// Phase 6 production contract parity checks (no DB, no browser).
// These execute the real lib/phase6-contracts.mjs and lib/phase6-server.mjs
// modules against the same reference vectors published in the Phase 6 kit.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARDIO_TYPES,
  CARDIO_FAMILY,
  normalizeCardio,
  machineToday,
  cardioOverlap,
  cardioProjection,
  canonical,
  equipmentCandidates,
  equipmentChoices,
  comparable,
  latestExact,
  localDateTimeToInstant,
} from '../../lib/phase6-contracts.mjs';
import {
  fingerprint,
  receiptDecision,
  resolutionDecision,
  relinkPortable,
} from '../../lib/phase6-server.mjs';

const ID = 'a1234567-abcd-4234-8123-abcdef123456';
const NOW = new Date('2026-12-23T03:00:00Z');
const ctx = { now: NOW, ownsGym: (gymId) => gymId === 'gym-a' };
const base = {
  kind: 'cardio',
  version: 3,
  opId: ID,
  activity: 'walk',
  durationSec: 600,
  localDate: '2026-12-22',
  zone: 'America/Los_Angeles',
};
const norm = (extra) => normalizeCardio({ ...base, ...extra }, ctx);

test('optional cardio types/families and strict validation match the reference', () => {
  assert.deepEqual(CARDIO_TYPES, ['walk', 'treadmill', 'bike', 'elliptical']);
  assert.deepEqual(CARDIO_FAMILY, {
    walk: 'walking',
    treadmill: 'walking',
    bike: 'cycling',
    elliptical: 'elliptical',
  });
  for (const activity of CARDIO_TYPES) {
    const record = norm({ activity });
    assert.equal(record.distanceM, null);
    assert.equal(record.precision, 'date-only');
    assert.equal(record.interval, null);
  }
  const bad = [
    { durationSec: 0 },
    { durationSec: 1.5 },
    { activity: 'run' },
    { distance: { value: 1, unit: 'm' } },
    { distance: { value: -1, unit: 'mi' } },
    { distance: { value: Infinity, unit: 'km' } },
    { localDate: '2026-02-30' },
    { localDate: '2026-12-23' },
    { zone: 'bad' },
    { version: 2 },
    { opId: 'x' },
    { calories: 666 },
    { details: { resistanceLevel: 1 } },
    { activity: 'bike', gymId: 'gym-b' },
    { gymId: 'gym-a' },
    { startInstant: '2026-12-23T02:59:00Z' },
    { startInstant: '2026-12-23T00:00:00' },
  ];
  for (const extra of bad) assert.throws(() => norm(extra), JSON.stringify(extra));
  assert.deepEqual(norm({ distance: { value: 1, unit: 'mi' } }).distanceM, 1609.344);
  assert.deepEqual(
    norm({ startInstant: '2026-12-22T21:00:00Z' }).interval,
    { start: '2026-12-22T21:00:00.000Z', end: '2026-12-22T21:10:00.000Z' },
  );
  assert.equal(norm({ activity: 'bike', gymId: 'gym-a', details: { resistanceLevel: 8 } }).details.resistanceLevel, 8);
});

test('explicit local clock conversion rejects DST gaps and ambiguities', () => {
  assert.deepEqual(localDateTimeToInstant('2026-12-22', '10:30', 'America/Los_Angeles'), {
    ok: true,
    instant: '2026-12-22T18:30:00.000Z',
  });
  assert.equal(localDateTimeToInstant('2026-03-08', '02:30', 'America/Los_Angeles').ok, false);
  assert.equal(localDateTimeToInstant('2026-11-01', '01:30', 'America/Los_Angeles').ok, false);
});

test('machine-first day precedence never promotes cardio over strength', () => {
  assert.equal(machineToday({}), 'start-machine');
  assert.equal(machineToday({ planned: true }), 'start-planned-machine');
  assert.equal(machineToday({ workoutDraft: true }), 'resume-machine');
  assert.equal(machineToday({ recoveryRequired: true, workoutDraft: true }), 'recover-machine');
  assert.equal(machineToday({ finishPending: true }), 'review-machine-finish');
  assert.equal(machineToday({ lastFinished: true }), 'view-machine-workout');
  assert.equal(machineToday({ cardioReview: true, cardioPending: true }), 'start-machine');
});

test('symmetric overlap, projection and no double count', () => {
  const manual = { owner: 'a', source: 'manual', family: 'walking', opId: '1', localDate: '2026-12-22' };
  const native = { ...manual, source: 'native' };
  assert.equal(cardioOverlap(manual, native), true);
  assert.equal(cardioOverlap(native, manual), true);
  assert.equal(cardioOverlap(manual, { ...manual, opId: '2' }), false);
  assert.equal(cardioOverlap(manual, { ...manual, owner: 'b', source: 'native' }), false);
  assert.equal(cardioOverlap(manual, { ...manual, family: 'cycling', source: 'native' }), false);
  const record = {
    owner: 'a', opId: '1', sessionId: 's', state: 'committed',
    activity: 'bike', durationSec: 600, distanceM: null,
  };
  assert.deepEqual(
    cardioProjection(
      [
        record,
        { ...record, opId: '2', state: 'review_kept_existing' },
        { ...record, owner: 'b', opId: '3' },
        { owner: 'a', opId: '4', state: 'pending' },
        { owner: 'a', opId: '5', state: 'review_open' },
      ],
      'a',
    ),
    {
      confirmed: 1,
      pending: 1,
      review: 1,
      byType: { bike: { count: 1, durationSec: 600, measuredDistanceM: 0, measuredDistanceCount: 0 } },
    },
  );
  assert.throws(() => cardioProjection([record, { ...record, durationSec: 800 }], 'a'));
});

test('receipt/resolution/portable decisions fence ownership, generation and changed bodies', () => {
  assert.equal(fingerprint({ b: 1, a: 2 }), fingerprint({ a: 2, b: 1 }));
  assert.throws(() => canonical({ a: undefined }));
  const req = { owner: 'a', generation: 3, opId: '1', body: { x: 1 } };
  const row = {
    owner: 'a', generation: 3, opId: '1', fingerprint: fingerprint(req.body),
    state: 'review_open', reviewId: 'r',
  };
  assert.deepEqual(receiptDecision({ ...req, owner: 'b' }, row, 3), { state: 'not_found' });
  assert.deepEqual(receiptDecision(req, row, 4), { state: 'stale_generation' });
  assert.deepEqual(receiptDecision({ ...req, body: { x: 2 } }, row, 3), { state: 'conflict' });
  assert.equal(receiptDecision(req, { ...row, state: 'review_kept_existing' }, 3).state, 'review_kept_existing');

  const resolution = { owner: 'a', reviewId: 'r', key: 'key', body: { action: 'keep_existing', note: 'yes' } };
  const review = {
    owner: 'a', id: 'r', state: 'open', targetId: 's', targetRevision: 2,
    targetKind: 'walk', sourceIdentity: 'sample',
  };
  const target = { owner: 'a', id: 's', revision: 2, kind: 'walk', finished: true, provenance: 'manual' };
  assert.equal(resolutionDecision(resolution, review, target), 'apply');
  assert.equal(resolutionDecision(resolution, review, { ...target, owner: 'b' }), 'conflict');
  assert.equal(resolutionDecision(resolution, review, { ...target, revision: 3 }), 'conflict');
  assert.equal(resolutionDecision(resolution, review, { ...target, finished: false }), 'conflict');
  assert.equal(
    resolutionDecision({ ...resolution, body: { action: 'delete_imported' } }, review, target),
    'conflict',
  );
  const resolved = {
    ...review, state: 'resolved', resolutionKey: 'key',
    resolutionFingerprint: fingerprint(resolution.body),
  };
  assert.equal(resolutionDecision(resolution, resolved, null), 'replay');
  assert.equal(
    resolutionDecision({ ...resolution, body: { ...resolution.body, note: 'changed' } }, resolved, null),
    'conflict',
  );
  assert.deepEqual(relinkPortable({ note: 'x' }, { existingSessionId: 0 }, ['new-id'], ['note']), {
    note: 'x', existingSessionId: 'new-id',
  });
  assert.throws(() => relinkPortable({ existingSessionId: 'foreign' }, {}, ['new-id'], ['note']));
});

test('exact equipment chooser and conservative progress comparability', () => {
  const gear = { owner: 'a', gymId: 'gym', station: 'leg', variant: 'std', alias: 'Window', id: 'id' };
  assert.deepEqual(
    equipmentCandidates(
      [gear, { ...gear, id: 'id2' }, { ...gear, id: 'recent', lastUsed: '2026-12-22' }, { ...gear, id: 'other', gymId: 'other' }, { ...gear, id: 'arch', archived: true }],
      gear,
    ).map((x) => x.id),
    ['recent', 'id', 'id2'],
  );
  const rows = [
    { equipmentId: 'b', station: 'leg', variant: 'std', machineNumber: '2', name: 'Leg press', alias: 'Leg press', seat: '', adjustments: '', lastUsedAt: null, archived: false },
    { equipmentId: 'a', station: 'leg', variant: 'std', machineNumber: '1', name: 'Leg press', alias: 'Leg press', seat: '4', adjustments: 'Pad 2', lastUsedAt: 1000, archived: false },
    { equipmentId: 'arch', station: 'leg', variant: 'std', machineNumber: '3', name: 'Leg press', archived: true, lastUsedAt: 9999 },
    { equipmentId: 'alt', station: 'leg', variant: 'alternative', machineNumber: '4', name: 'Leg press alt', lastUsedAt: 9999 },
  ];
  const choices = equipmentChoices(rows, { station: 'leg', variant: 'std' });
  assert.deepEqual(choices.map((c) => c.id), ['a', 'b']);
  assert.notEqual(choices[0].detail, choices[1].detail);
  assert.match(choices[0].detail, /Seat 4/);

  const set = {
    owner: 'a', gymId: 'gym', equipmentId: 'id', kind: 'weight',
    canonicalKg: 20, reps: 12, date: '2026-12-22', id: 'set',
  };
  assert.equal(comparable(set, { ...set, canonicalKg: 21 }), true);
  assert.equal(comparable(set, { ...set, reps: 10 }), false);
  assert.equal(comparable(set, { ...set, equipmentId: null }), false);
  assert.equal(comparable(set, { ...set, gymId: 'other' }), false);
  assert.equal(
    latestExact([set, { ...set, id: 'old', date: '2026-12-21' }, { ...set, id: 'other', gymId: 'other' }], set).chart,
    true,
  );
  assert.equal(latestExact([set], { ...set, equipmentId: null }).chart, false);
});
