import { describe, expect, it } from 'vitest';
import {
  acceptMirror,
  applyMirrorEnvelope,
  createMirrorReceiverState,
  mirrorState,
  validateMirror,
  validateMirrorFence,
  validateMirrorLease,
  type WatchMirrorSnapshot,
} from './machines-watch-mirror.mjs';

const now = 1_000_000;
function snap(overrides: Partial<WatchMirrorSnapshot> = {}): WatchMirrorSnapshot {
  return {
    v: 1,
    generation: 1,
    mirrorId: 'wm_lease_1',
    sessionId: 'session-1',
    epoch: 1,
    seq: 1,
    sentAt: now,
    expiresAt: now + 60_000,
    mode: 'station',
    done: 1,
    total: 16,
    station: 'Leg press',
    restEndsAt: null,
    ...overrides,
  };
}

describe('Phase 5 Watch mirror ordered contract', () => {
  it('validates sparse lease-fenced snapshots and fences', () => {
    expect(validateMirror(snap())).toBe(true);
    expect(validateMirror(snap({ generation: 0 }))).toBe(false);
    expect(validateMirror(snap({ mirrorId: '' }))).toBe(false);
    expect(validateMirror(snap({ seq: 0 }))).toBe(false);
    expect(validateMirror(snap({ total: 17 }))).toBe(false);
    expect(validateMirror(snap({ expiresAt: now + 120_001 }))).toBe(false);
    expect(
      validateMirrorFence(
        {
          generation: 2,
          mirrorId: 'wm_2',
          sessionId: 's',
          epoch: 1,
          ownerGeneration: 1,
          active: true,
          stoppedAt: null,
          expiresAt: now + 10,
        },
        now,
      ),
    ).toBe(true);
    expect(
      validateMirrorLease({
        generation: 2,
        mirrorId: 'wm_2',
        sessionId: 's',
        epoch: 1,
        ownerGeneration: 1,
        seq: 0,
        expiresAt: now + 10,
      }),
    ).toBe(true);
  });

  it('orders snapshots by generation and strictly increasing seq', () => {
    let state = createMirrorReceiverState();
    let result = applyMirrorEnvelope(state, { kind: 'snapshot', snapshot: snap({ seq: 2 }) }, now);
    expect(result.accepted).toBe(true);
    state = result.state;
    expect(state.snapshot?.seq).toBe(2);
    // Same or older sequence, or different seq with stale expiry, is rejected.
    expect(
      applyMirrorEnvelope(state, { kind: 'snapshot', snapshot: snap({ seq: 2 }) }, now).accepted,
    ).toBe(false);
    expect(
      applyMirrorEnvelope(state, { kind: 'snapshot', snapshot: snap({ seq: 1 }) }, now).accepted,
    ).toBe(false);
    expect(
      applyMirrorEnvelope(
        state,
        { kind: 'snapshot', snapshot: snap({ seq: 3, expiresAt: now - 1 }) },
        now,
      ).accepted,
    ).toBe(false);
    result = applyMirrorEnvelope(
      state,
      { kind: 'snapshot', snapshot: snap({ seq: 3, station: 'Chest press' }) },
      now,
    );
    expect(result.accepted).toBe(true);
    expect(result.state.snapshot?.station).toBe('Chest press');
    // A new lease generation resets seq and wins over the old generation.
    result = applyMirrorEnvelope(
      result.state,
      {
        kind: 'snapshot',
        snapshot: snap({ generation: 2, mirrorId: 'wm_2', seq: 1, station: 'Seated row' }),
      },
      now,
    );
    expect(result.accepted).toBe(true);
    expect(result.state.generation).toBe(2);
    expect(result.state.snapshot?.station).toBe('Seated row');
    expect(
      applyMirrorEnvelope(
        result.state,
        { kind: 'snapshot', snapshot: snap({ generation: 1, mirrorId: 'wm_lease_1', seq: 99 }) },
        now,
      ).accepted,
    ).toBe(false);
  });

  it('persists a clear tombstone and rejects old clears/data and same-generation revival', () => {
    let state = createMirrorReceiverState();
    let result = applyMirrorEnvelope(
      state,
      { kind: 'clear', generation: 3, mirrorId: 'wm_3' },
      now,
    );
    expect(result.accepted).toBe(true);
    state = result.state;
    expect(state.clear).toBe(true);
    expect(state.snapshot).toBeNull();
    // Idempotent repeat is accepted, and same-generation data cannot revive.
    expect(
      applyMirrorEnvelope(state, { kind: 'clear', generation: 3, mirrorId: 'wm_3' }, now).accepted,
    ).toBe(true);
    expect(
      applyMirrorEnvelope(
        state,
        { kind: 'snapshot', snapshot: snap({ generation: 3, mirrorId: 'wm_3', seq: 1 }) },
        now,
      ).accepted,
    ).toBe(false);
    // A newer snapshot after a clear begins a new generation cleanly.
    result = applyMirrorEnvelope(
      state,
      { kind: 'snapshot', snapshot: snap({ generation: 4, mirrorId: 'wm_4', seq: 1 }) },
      now,
    );
    expect(result.accepted).toBe(true);
    state = result.state;
    expect(state.clear).toBe(false);
    expect(state.snapshot?.generation).toBe(4);
    // Delayed old clear and stale snapshot cannot wipe or override newer data.
    expect(
      applyMirrorEnvelope(state, { kind: 'clear', generation: 3, mirrorId: 'wm_3' }, now).accepted,
    ).toBe(false);
    expect(
      applyMirrorEnvelope(
        state,
        { kind: 'snapshot', snapshot: snap({ generation: 4, mirrorId: 'wm_4', seq: 1 }) },
        now,
      ).accepted,
    ).toBe(false);
    expect(state.snapshot?.generation).toBe(4);
    const afterClear = applyMirrorEnvelope(
      state,
      { kind: 'clear', generation: 4, mirrorId: 'wm_4' },
      now,
    );
    expect(afterClear.accepted).toBe(true);
    expect(afterClear.state.snapshot).toBeNull();
    expect(afterClear.state.clear).toBe(true);
  });

  it('reports honest station, rest, review, idle and stale states', () => {
    expect(mirrorState(snap(), now).kind).toBe('station');
    expect(mirrorState(snap({ mode: 'rest', restEndsAt: now + 25_000 }), now)).toEqual({
      kind: 'rest',
      remainingMs: 25_000,
    });
    expect(mirrorState(snap({ mode: 'rest', restEndsAt: now - 1 }), now)).toEqual({
      kind: 'rest',
      remainingMs: 0,
    });
    expect(mirrorState(snap({ mode: 'review' }), now).kind).toBe('review');
    expect(mirrorState(snap({ mode: 'ended' }), now).kind).toBe('idle');
    expect(mirrorState(snap({ expiresAt: now }), now)).toEqual({
      kind: 'stale',
      remainingMs: null,
    });
    expect(acceptMirror(null, snap(), { now })?.generation).toBe(1);
    expect(acceptMirror(snap({ seq: 4 }), snap({ seq: 3 }), { now })?.seq).toBe(4);
    expect(
      acceptMirror(snap({ generation: 2 }), snap({ generation: 1, seq: 99 }), { now })?.generation,
    ).toBe(2);
  });
});
