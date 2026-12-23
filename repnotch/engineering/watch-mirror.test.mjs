import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMirror, acceptMirror, mirrorState } from '../../lib/machines-watch-mirror.mjs';

const now = 1_000_000;
const snapshot = {
  v: 1,
  generation: 1,
  mirrorId: 'wm_lease_1',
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

test('valid lease-fenced mirror and absolute timer', () => {
  assert.ok(validateMirror(snapshot));
  assert.deepEqual(mirrorState(snapshot, now + 5000), { kind: 'rest', remainingMs: 25000 });
  assert.deepEqual(mirrorState(snapshot, now + 31000), { kind: 'rest', remainingMs: 0 });
  assert.equal(validateMirror({ ...snapshot, generation: 0 }), false);
  assert.equal(validateMirror({ ...snapshot, mirrorId: '' }), false);
  assert.equal(validateMirror({ ...snapshot, seq: 0 }), false);
});
test('stale context hides expired timer', () =>
  assert.equal(mirrorState(snapshot, now + 60000).kind, 'stale'));
test('old order, mirror lease and mismatched generation cannot overwrite', () => {
  for (const patch of [
    { seq: 3 },
    { seq: 4 },
    { mirrorId: 'wm_other' },
    { expiresAt: now - 1 },
    { generation: 0 },
  ]) {
    assert.equal(acceptMirror(snapshot, { ...snapshot, ...patch }, { now }), snapshot);
  }
  assert.equal(acceptMirror(snapshot, { ...snapshot, seq: 3 }, { now, generation: 1 }), snapshot);
  const newerGeneration = { ...snapshot, generation: 2, mirrorId: 'wm_new', seq: 1 };
  assert.equal(acceptMirror(snapshot, newerGeneration, { now }), newerGeneration);
  assert.equal(acceptMirror(snapshot, newerGeneration, { now, generation: 3 }), snapshot);
});
test('newer valid snapshot accepted, ended resets display', () => {
  const next = { ...snapshot, seq: 5, mode: 'ended' };
  assert.equal(acceptMirror(snapshot, next, { now }), next);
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
    { seq: 0 },
    { seq: -1 },
  ]) {
    assert.equal(validateMirror({ ...snapshot, ...patch }), false);
  }
  assert.equal(validateMirror(null), false);
  assert.equal(acceptMirror(null, { ...snapshot, sentAt: now + 31000 }, { now }), null);
});
