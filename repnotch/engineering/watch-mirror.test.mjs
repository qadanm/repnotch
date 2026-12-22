import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateMirror,
  acceptMirror,
  mirrorState,
} from '../../lib/machines-watch-mirror.mjs';

const now = 1_000_000;
const snapshot = {
  v: 1,
  sessionId: 's',
  epoch: 2,
  seq: 4,
  sentAt: now,
  expiresAt: now + 60000,
  mode: 'rest',
  done: 1,
  total: 16,
  station: 'Leg press',
  restEndsAt: now + 30000,
};

test('valid mirror and absolute timer', () => {
  assert.ok(validateMirror(snapshot));
  assert.deepEqual(mirrorState(snapshot, now + 5000), { kind: 'rest', remainingMs: 25000 });
  assert.deepEqual(mirrorState(snapshot, now + 31000), { kind: 'rest', remainingMs: 0 });
});
test('stale context hides expired timer', () =>
  assert.equal(mirrorState(snapshot, now + 60000).kind, 'stale'));
test('old order, epoch and wrong session cannot overwrite', () => {
  for (const patch of [{ seq: 3 }, { epoch: 1 }, { sessionId: 'x' }, { expiresAt: now - 1 }]) {
    assert.equal(
      acceptMirror(snapshot, { ...snapshot, ...patch }, { sessionId: 's', epoch: 2, now }),
      snapshot,
    );
  }
});
test('newer valid snapshot accepted, ended resets display', () => {
  const next = { ...snapshot, seq: 5, mode: 'ended' };
  assert.equal(acceptMirror(snapshot, next, { sessionId: 's', epoch: 2, now }), next);
  assert.equal(mirrorState(next, now).kind, 'idle');
});
test('rejects overlong expiry, out-of-range progress and foreign shapes', () => {
  for (const patch of [
    { expiresAt: now + 120001 },
    { total: 17 },
    { done: 17 },
    { mode: 'logging' },
    { station: 'x'.repeat(121) },
    { epoch: 0 },
    { seq: -1 },
  ]) {
    assert.equal(validateMirror({ ...snapshot, ...patch }), false);
  }
  assert.equal(validateMirror(null), false);
  assert.equal(
    acceptMirror(null, { ...snapshot, sentAt: now + 31000 }, { sessionId: 's', epoch: 2, now }),
    null,
  );
});
