// Phase 5 read-only Watch mirror contract. Pure and side-effect free; shared
// by server validation, PWA state and tests. A snapshot is sparse, opt-in,
// server-lease-fenced, short-lived and contains no token, weight, reps, body
// mass, health sample, notes or private identifier. It can never mutate a
// workout. Server generation is the durable fence; seq is monotonic only
// within one generation.
export const MIRROR_MAX_TTL_MS = 120000;
export const MIRROR_CLOCK_SKEW_MS = 30000;

export function validateMirror(snapshot) {
  return (
    !!snapshot &&
    snapshot.v === 1 &&
    Number.isInteger(snapshot.generation) &&
    snapshot.generation >= 1 &&
    typeof snapshot.mirrorId === 'string' &&
    snapshot.mirrorId.length > 0 &&
    snapshot.mirrorId.length <= 120 &&
    typeof snapshot.sessionId === 'string' &&
    snapshot.sessionId.length > 0 &&
    Number.isInteger(snapshot.epoch) &&
    snapshot.epoch > 0 &&
    Number.isInteger(snapshot.seq) &&
    snapshot.seq >= 1 &&
    Number.isFinite(snapshot.sentAt) &&
    Number.isFinite(snapshot.expiresAt) &&
    snapshot.expiresAt > snapshot.sentAt &&
    snapshot.expiresAt - snapshot.sentAt <= MIRROR_MAX_TTL_MS &&
    ['station', 'rest', 'review', 'ended'].includes(snapshot.mode) &&
    Number.isInteger(snapshot.done) &&
    snapshot.done >= 0 &&
    snapshot.done <= 16 &&
    Number.isInteger(snapshot.total) &&
    snapshot.total >= 1 &&
    snapshot.total <= 16 &&
    snapshot.done <= snapshot.total &&
    typeof snapshot.station === 'string' &&
    snapshot.station.length <= 120 &&
    (snapshot.restEndsAt === null || Number.isFinite(snapshot.restEndsAt))
  );
}

export function validateMirrorFence(fence, now = Date.now()) {
  return (
    !!fence &&
    Number.isInteger(fence.generation) &&
    fence.generation >= 0 &&
    (fence.mirrorId === null ||
      (typeof fence.mirrorId === 'string' && fence.mirrorId.length <= 120)) &&
    typeof fence.active === 'boolean' &&
    (fence.stoppedAt === null || Number.isFinite(fence.stoppedAt)) &&
    (fence.expiresAt === null || Number.isFinite(fence.expiresAt)) &&
    (fence.expiresAt === null || fence.active === fence.expiresAt > now)
  );
}

export function validateMirrorLease(lease) {
  return (
    !!lease &&
    Number.isInteger(lease.generation) &&
    lease.generation >= 1 &&
    typeof lease.mirrorId === 'string' &&
    lease.mirrorId.length > 0 &&
    lease.mirrorId.length <= 120 &&
    typeof lease.sessionId === 'string' &&
    lease.sessionId.length > 0 &&
    Number.isInteger(lease.epoch) &&
    lease.epoch >= 1 &&
    Number.isInteger(lease.ownerGeneration) &&
    lease.ownerGeneration >= 1 &&
    Number.isInteger(lease.seq) &&
    lease.seq >= 0 &&
    Number.isFinite(lease.expiresAt)
  );
}

export function createMirrorReceiverState() {
  return { generation: 0, mirrorId: null, seq: 0, clear: false, snapshot: null };
}

// Ordered receiver for snapshots and explicit generation-fenced clears.
// `state` is persistable (watch UserDefaults / phone memory): a higher
// generation resets seq + tombstone, a matching clear is idempotent, a stale
// clear can never wipe a newer generation, and a clear is never revived by a
// later snapshot of the same generation.
export function applyMirrorEnvelope(state, envelope, nowMs = Date.now()) {
  const current = state ?? createMirrorReceiverState();
  if (!envelope) return { accepted: false, state: current };
  if (envelope.kind !== 'snapshot' && envelope.kind !== 'clear') {
    return { accepted: false, state: current };
  }
  const generation =
    envelope.kind === 'snapshot' ? envelope.snapshot?.generation : envelope.generation;
  if (!Number.isInteger(generation) || generation < 1) {
    return { accepted: false, state: current };
  }
  if (generation < current.generation) {
    return { accepted: false, state: current };
  }
  if (envelope.kind === 'clear') {
    if (typeof envelope.mirrorId !== 'string' || envelope.mirrorId.length === 0) {
      return { accepted: false, state: current };
    }
    if (envelope.generation === current.generation) {
      if (current.mirrorId && current.mirrorId !== envelope.mirrorId) {
        return { accepted: false, state: current };
      }
      if (current.clear) return { accepted: true, state: current };
      return {
        accepted: true,
        state: {
          generation: current.generation,
          mirrorId: envelope.mirrorId,
          seq: 0,
          clear: true,
          snapshot: null,
        },
      };
    }
    return {
      accepted: true,
      state: {
        generation: envelope.generation,
        mirrorId: envelope.mirrorId,
        seq: 0,
        clear: true,
        snapshot: null,
      },
    };
  }
  if (!validateMirror(envelope.snapshot)) {
    return { accepted: false, state: current };
  }
  const next = envelope.snapshot;
  if (next.generation !== generation) return { accepted: false, state: current };
  if (next.expiresAt <= nowMs || next.sentAt > nowMs + MIRROR_CLOCK_SKEW_MS) {
    return { accepted: false, state: current };
  }
  if (generation === current.generation) {
    if (current.mirrorId && current.mirrorId !== next.mirrorId) {
      return { accepted: false, state: current };
    }
    if (current.clear || next.seq <= current.seq) return { accepted: false, state: current };
    return {
      accepted: true,
      state: { ...current, mirrorId: next.mirrorId, seq: next.seq, snapshot: next },
    };
  }
  return {
    accepted: true,
    state: {
      generation: next.generation,
      mirrorId: next.mirrorId,
      seq: next.seq,
      clear: false,
      snapshot: next,
    },
  };
}

// Compatibility helper for callers that only compare live snapshots (no
// tombstone). Ordering is generation first, then sequence within the lease.
export function acceptMirror(current, next, { now, generation } = {}) {
  if (!validateMirror(next) || next.expiresAt <= now || next.sentAt > now + MIRROR_CLOCK_SKEW_MS) {
    return current;
  }
  if (generation !== undefined && next.generation < generation) return current;
  if (!current) return next;
  if (next.generation < current.generation) return current;
  if (next.generation > current.generation) return next;
  if (next.mirrorId !== current.mirrorId) return current;
  if (current.seq >= next.seq) return current;
  return next;
}

export function mirrorState(snapshot, now) {
  if (!snapshot || snapshot.mode === 'ended') return { kind: 'idle' };
  if (snapshot.expiresAt <= now) return { kind: 'stale', remainingMs: null };
  if (snapshot.mode === 'rest') {
    return {
      kind: 'rest',
      remainingMs: Math.max(0, (snapshot.restEndsAt ?? now) - now),
    };
  }
  return { kind: snapshot.mode, remainingMs: null };
}
