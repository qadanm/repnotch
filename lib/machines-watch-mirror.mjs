// Phase 4 view-only Watch mirror contract. Pure and side-effect free; shared
// by server validation, the PWA projection builder and tests. A snapshot is
// sparse, short-lived, opt-in and contains no token, weight, reps, body mass,
// health sample, notes or private identifier. It can never mutate a workout.
export function validateMirror(snapshot) {
  return (
    !!snapshot &&
    snapshot.v === 1 &&
    typeof snapshot.sessionId === 'string' &&
    snapshot.sessionId.length > 0 &&
    Number.isInteger(snapshot.epoch) &&
    snapshot.epoch > 0 &&
    Number.isInteger(snapshot.seq) &&
    snapshot.seq >= 0 &&
    Number.isFinite(snapshot.sentAt) &&
    Number.isFinite(snapshot.expiresAt) &&
    snapshot.expiresAt > snapshot.sentAt &&
    snapshot.expiresAt - snapshot.sentAt <= 120000 &&
    ['station', 'rest', 'review', 'ended'].includes(snapshot.mode) &&
    Number.isInteger(snapshot.done) &&
    snapshot.done >= 0 &&
    Number.isInteger(snapshot.total) &&
    snapshot.total >= 1 &&
    snapshot.total <= 16 &&
    snapshot.done <= snapshot.total &&
    typeof snapshot.station === 'string' &&
    snapshot.station.length <= 120 &&
    (snapshot.restEndsAt === null || Number.isFinite(snapshot.restEndsAt))
  );
}

export function acceptMirror(current, next, { sessionId, epoch, now }) {
  if (
    !validateMirror(next) ||
    next.sessionId !== sessionId ||
    next.epoch !== epoch ||
    next.expiresAt <= now ||
    next.sentAt > now + 30000
  ) {
    return current;
  }
  if (
    current &&
    current.sessionId === next.sessionId &&
    current.epoch === next.epoch &&
    current.seq >= next.seq
  ) {
    return current;
  }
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
