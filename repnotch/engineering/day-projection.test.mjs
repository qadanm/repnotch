import test from 'node:test';
import assert from 'node:assert/strict';
import { projectDay, mayCreateNewDraft, walkTotals } from './read-model.mjs';
const base = {
  ownerId: 'a',
  verifiedOwnerId: 'a',
  storage: 'ready',
  today: '2026-12-21',
  plannedLift: true,
  walkEnabled: true,
  walkRemainingM: 1600,
};
const op = {
  kind: 'lift',
  userId: 'a',
  status: 'queued',
  opId: 'op',
  day: base.today,
  eventAt: 123,
  complete: true,
};
const p = (d) => projectDay({ ...base, ...d });
test('lift day keeps machine start primary and cardio available', () =>
  assert.deepEqual(p(), { primary: 'start', canCreateDraft: true, cardioAvailable: true }));
test('off-plan day starts a machine workout, never walk-first', () =>
  assert.equal(p({ plannedLift: false }).primary, 'start-optional'));
test('legacy walk goal never promotes cardio', () =>
  assert.equal(
    p({ plannedLift: false, walkEnabled: true, walkRemainingM: 1600 }).primary,
    'start-optional',
  ));
test('cardio remains available without any walk goal', () =>
  assert.equal(p({ plannedLift: false, walkEnabled: false }).cardioAvailable, true));
test('account mismatch blocks even cached data', () => {
  assert.equal(p({ verifiedOwnerId: 'b' }).primary, 'verify-account');
  assert.equal(p({ operations: [{ ...op, userId: 'b' }] }).primary, 'verify-account');
});
test('storage unavailable does not create new draft', () =>
  assert.equal(p({ storage: 'failed' }).canCreateDraft, false));
test('resume first, with unresolved operation still visible', () => {
  const s = p({ draft: { userId: 'a', id: 'd' }, operations: [op] });
  assert.equal(s.primary, 'resume');
  assert.equal(s.unresolvedFinish, 1);
  assert.equal(s.cardioAvailable, true);
});
test('pending/review cardio never blocks or changes machine action', () => {
  const cardio = { ...op, kind: 'cardio', status: 'review-required' };
  const s = p({ operations: [cardio] });
  assert.equal(s.primary, 'start');
  assert.equal(s.canCreateDraft, true);
});
test('queued finish blocks another start even after local draft deleted', () =>
  assert.equal(p({ operations: [op] }).primary, 'pending-finish'));
test('old ambiguous finish remains guarded until receipt', () =>
  assert.equal(p({ operations: [{ ...op, day: '2026-12-20' }] }).canCreateDraft, false));
test('action required is distinct from waiting', () =>
  assert.equal(p({ operations: [{ ...op, status: 'action-required' }] }).primary, 'review-finish'));
test('similar server session is not receipt', () =>
  assert.equal(
    p({
      operations: [op],
      confirmedSessions: [
        { sessionId: 'other', userId: 'a', day: base.today, setCount: 16, complete: true, at: 222 },
      ],
    }).primary,
    'pending-finish',
  ));
test('accepted exact receipt covers lagging snapshot', () =>
  assert.equal(p({ operations: [{ ...op, status: 'saved', serverId: 's' }] }).sessionId, 's'));
test('saved without ID must not be accepted', () =>
  assert.equal(
    p({ operations: [{ ...op, status: 'saved', serverId: null }] }).primary,
    'review-finish',
  ));
test('confirmed partial is viewable, not full circuit', () => {
  const s = p({
    confirmedSessions: [
      { sessionId: 's', userId: 'a', day: base.today, setCount: 4, complete: false, at: 123 },
    ],
  });
  assert.equal(s.primary, 'view-session');
  assert.equal(s.complete, false);
});
test('transaction start guard', () => {
  assert.equal(
    mayCreateNewDraft({ userId: 'a', draft: null, operations: [op] }),
    'unresolved-finish',
  );
  assert.equal(
    mayCreateNewDraft({ userId: 'a', draft: { userId: 'a' }, operations: [op] }),
    'resume-existing',
  );
  assert.equal(
    mayCreateNewDraft({
      userId: 'a',
      draft: null,
      operations: [{ ...op, status: 'saved', serverId: 's' }],
    }),
    'create-explicitly',
  );
});
test('walk queue totals separate pending and confirmed, never double count accepted', () => {
  const day = base.today,
    q = { kind: 'walk', day, walkMeters: 800 };
  assert.deepEqual(
    walkTotals({
      today: day,
      sessions: [{ sessionId: 's', day, walkMeters: 800 }],
      operations: [
        { ...q, status: 'saved', serverId: 's' },
        { ...q, status: 'queued' },
        { ...q, status: 'action-required' },
      ],
    }),
    { confirmed: 800, pending: 800, attention: 1 },
  );
});
