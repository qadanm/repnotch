import test from 'node:test';
import assert from 'node:assert/strict';
import {
  todayAction,
  syncStatus,
  correctionMode,
  isTrainingDay,
  nextPlannedDay,
  normalizeTrainingDays,
} from './read-model.mjs';

const base = {
  storage: 'ready',
  draft: null,
  liftedToday: false,
  plannedLift: true,
  walkEnabled: true,
  walkRemainingM: 1609,
};

for (const [name, patch, kind] of [
  ['loading cannot invent draft', { storage: 'loading' }, 'loading'],
  ['storage failure takes precedence', { storage: 'failed', draft: { id: 'd' } }, 'recover'],
  [
    'resume draft even if planned rest or previous completion',
    { draft: { id: 'd' }, plannedLift: false, liftedToday: true },
    'resume',
  ],
  ['finished workout view', { liftedToday: true }, 'view-session'],
  ['planned lift', {}, 'start'],
  ['off-plan day still offers machine start', { plannedLift: false }, 'start-optional'],
  [
    'legacy walk goal never takes over non-lift day',
    { plannedLift: false, walkEnabled: true, walkRemainingM: 1609 },
    'start-optional',
  ],
  [
    'disabled walk keeps machine start optional',
    { plannedLift: false, walkEnabled: false },
    'start-optional',
  ],
]) {
  test(name, () => assert.equal(todayAction({ ...base, ...patch }).kind, kind));
}
test('resume preserves ID', () =>
  assert.equal(todayAction({ ...base, draft: { id: 'd' } }).draftId, 'd'));
test('sync mutually exclusive precedence', () => {
  assert.deepEqual(syncStatus([]), { kind: 'idle', count: 0 });
  assert.equal(syncStatus([{ status: 'saved' }]).kind, 'idle');
  assert.equal(syncStatus([{ status: 'syncing' }]).kind, 'syncing');
  assert.equal(syncStatus([{ status: 'syncing' }, { status: 'pending' }]).kind, 'pending');
  assert.equal(syncStatus([{ status: 'syncing' }, { status: 'queued' }]).kind, 'pending');
  assert.deepEqual(syncStatus([{ status: 'action-required' }, { status: 'pending' }]), {
    kind: 'action-required',
    count: 2,
    actionRequired: 1,
  });
});
test('draft vs immutable outbox vs accepted session', () => {
  assert.equal(correctionMode({ draftId: 'd', localId: 's', submitted: false }), 'draft');
  assert.equal(correctionMode({ submitted: true }), 'reconcile-before-edit');
  assert.equal(
    correctionMode({ submitted: true, receipt: { status: 'confirmed', sessionId: 's' } }),
    'amend-history',
  );
});
test('training day preferences are normalized without guessing', () => {
  assert.deepEqual(normalizeTrainingDays([5, 1, 3, 3, 9, -1, 1.5, '2']), [1, 3, 5]);
  assert.deepEqual(normalizeTrainingDays(null), []);
  const monday = new Date(2026, 11, 21, 23, 59, 0);
  assert.equal(isTrainingDay(monday, [1, 3, 5]), true);
  assert.equal(isTrainingDay(monday, []), false);
  assert.equal(isTrainingDay(monday, [0, 6]), false);
});
test('next planned day crosses midnight, month and DST boundaries by local calendar', () => {
  const mondayLate = new Date(2026, 11, 21, 23, 59, 0);
  assert.deepEqual(nextPlannedDay(mondayLate, [1, 3, 5]), {
    weekday: 3,
    offsetDays: 2,
    dateKey: '2026-12-23',
  });
  // Europe/London spring forward is 2026-03-29; a Saturday 23:30 with a
  // Sunday plan must resolve to the next local date, not +86400000 arithmetic.
  const saturdayLate = new Date(2026, 2, 28, 23, 30, 0);
  assert.deepEqual(nextPlannedDay(saturdayLate, [0]), {
    weekday: 0,
    offsetDays: 1,
    dateKey: '2026-03-29',
  });
  assert.equal(nextPlannedDay(mondayLate, []), null);
  assert.deepEqual(nextPlannedDay(mondayLate, [1]), {
    weekday: 1,
    offsetDays: 7,
    dateKey: '2026-12-28',
  });
});
