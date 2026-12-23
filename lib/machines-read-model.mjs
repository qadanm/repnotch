// Phase 3 pure read-model contracts: Today's one primary action, sync status
// precedence and correction routing. No side effects, storage, clock, network
// or clinical decisions. Production adapts its stores to these inputs.
// Phase 6 machine-first primary action. Cardio (including legacy walk
// settings) is optional and never becomes the primary Today action; an
// off-plan day still offers starting a machine workout.
export function todayAction({ storage, draft, liftedToday, plannedLift }) {
  if (storage === 'loading') return { kind: 'loading', enabled: false };
  if (storage !== 'ready') return { kind: 'recover', enabled: true };
  if (draft) return { kind: 'resume', enabled: true, draftId: draft.id };
  if (liftedToday) return { kind: 'view-session', enabled: true };
  if (plannedLift) return { kind: 'start', enabled: true };
  return { kind: 'start-optional', enabled: true };
}

// Mutually exclusive precedence: action-required > pending/queued > syncing >
// idle. Saved operations are history, not an active status.
export function syncStatus(operations) {
  const active = (operations ?? []).filter(
    (operation) => operation.status !== 'saved' && operation.status !== 'resolved',
  );
  const count = active.length;
  if (!count) return { kind: 'idle', count: 0 };
  const actionRequired = active.filter(
    (operation) => operation.status === 'action-required',
  ).length;
  if (actionRequired) return { kind: 'action-required', count, actionRequired };
  const review = active.filter((operation) => operation.status === 'review-required').length;
  if (review) return { kind: 'review', count, review };
  const pending = active.filter((operation) => operation.status !== 'syncing').length;
  if (pending) return { kind: 'pending', count };
  return { kind: 'syncing', count };
}

// No outbox payload mutation is allowed; this only selects what a correction
// tap may do. An accepted server session is amended through history; an
// unconfirmed finish must be reconciled first.
export function correctionMode({ draftId, localId, submitted, receipt }) {
  if (!submitted && draftId && localId) return 'draft';
  if (receipt?.status === 'confirmed' && receipt.sessionId) return 'amend-history';
  return 'reconcile-before-edit';
}

// Weekday numbers follow Date#getDay (0 = Sunday ... 6 = Saturday). Missing or
// invalid preference lists mean "no planned lifting days", never a guessed
// schedule. Dates are compared on local calendar fields at noon so DST changes
// cannot skip or repeat a day.
export function normalizeTrainingDays(days) {
  if (!Array.isArray(days)) return [];
  return [...new Set(days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))].sort(
    (a, b) => a - b,
  );
}

export function isTrainingDay(now, trainingDays) {
  const days = normalizeTrainingDays(trainingDays);
  return days.includes(now.getDay());
}

export function nextPlannedDay(now, trainingDays) {
  const days = normalizeTrainingDays(trainingDays);
  if (days.length === 0) return null;
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + offset,
      12,
      0,
      0,
      0,
    );
    if (days.includes(candidate.getDay())) {
      return {
        weekday: candidate.getDay(),
        offsetDays: offset,
        dateKey: [
          candidate.getFullYear(),
          String(candidate.getMonth() + 1).padStart(2, '0'),
          String(candidate.getDate()).padStart(2, '0'),
        ].join('-'),
      };
    }
  }
  return null;
}

// ============================================================
// Phase 4 day projection contract (pure; production adapters supply
// verified server/IndexedDB state). Ported from the Phase 4 executable
// acceptance contract; keep in sync with repnotch/engineering tests.
// ============================================================
const ACTIVE_OP_STATUSES = new Set(['queued', 'syncing', 'action-required']);

export function projectDay({
  ownerId,
  verifiedOwnerId,
  storage,
  draft = null,
  operations = [],
  confirmedSessions = [],
  today,
  plannedLift,
  walkEnabled,
  walkRemainingM,
}) {
  const blocked = (primary) => ({
    primary,
    canCreateDraft: false,
    cardioAvailable: false,
  });
  if (!ownerId || verifiedOwnerId !== ownerId) return blocked('verify-account');
  if (storage === 'loading') return blocked('loading');
  if (storage !== 'ready') return blocked('recover-storage');
  if (draft && draft.userId !== ownerId) return blocked('verify-account');
  if (
    operations.some((o) => o.userId !== ownerId) ||
    confirmedSessions.some((s) => s.userId !== undefined && s.userId !== ownerId)
  ) {
    return blocked('verify-account');
  }
  const sessionIds = new Set(confirmedSessions.map((s) => s.sessionId));
  // Queue status is authoritative for pending. Even if the snapshot happens to
  // contain a similar session, reconcile the exact owner receipt before
  // unblocking. A saved row with a valid serverId is accepted; if the snapshot
  // lagged, link to that exact serverId rather than guessing another session.
  const unresolved = operations.filter(
    (o) =>
      o.kind === 'lift' &&
      (ACTIVE_OP_STATUSES.has(o.status) || o.status !== 'saved' || !o.serverId),
  );
  const acceptedToday = operations.filter(
    (o) =>
      o.kind === 'lift' &&
      o.status === 'saved' &&
      typeof o.serverId === 'string' &&
      o.serverId.length > 0 &&
      o.day === today,
  );
  const latest = confirmedSessions
    .filter((s) => s.day === today && s.setCount > 0)
    .map((s) => ({ sessionId: s.sessionId, at: s.at, complete: s.complete === true }))
    .concat(
      acceptedToday
        .filter((o) => !sessionIds.has(o.serverId))
        .map((o) => ({
          sessionId: o.serverId,
          at: o.eventAt,
          complete: o.complete === true,
        })),
    )
    .sort((a, b) => b.at - a.at)[0];

  if (draft) {
    return {
      primary: 'resume',
      draftId: draft.id,
      canCreateDraft: false,
      cardioAvailable: true,
      unresolvedFinish: unresolved.length,
    };
  }
  if (unresolved.length) {
    const attention = unresolved.some(
      (o) => o.status === 'action-required' || !ACTIVE_OP_STATUSES.has(o.status),
    );
    return {
      primary: attention ? 'review-finish' : 'pending-finish',
      canCreateDraft: false,
      cardioAvailable: true,
      unresolvedFinish: unresolved.length,
    };
  }
  if (latest) {
    return {
      primary: 'view-session',
      sessionId: latest.sessionId,
      complete: latest.complete,
      canCreateDraft: true,
      cardioAvailable: true,
    };
  }
  if (plannedLift) {
    return {
      primary: 'start',
      canCreateDraft: true,
      cardioAvailable: true,
    };
  }
  // No planned lifting day: never promote walking/cardio. Offer the machine
  // start explicitly; optional cardio remains a separate secondary control.
  return {
    primary: 'start-optional',
    canCreateDraft: true,
    cardioAvailable: true,
  };
}

export function mayCreateNewDraft({ userId, draft, operations }) {
  if (
    !userId ||
    (draft && draft.userId !== userId) ||
    operations.some((o) => o.userId !== userId)
  ) {
    return 'account-mismatch';
  }
  if (draft) return 'resume-existing';
  if (operations.some((o) => o.kind === 'lift' && (o.status !== 'saved' || !o.serverId))) {
    return 'unresolved-finish';
  }
  return 'create-explicitly';
}

export function walkTotals({ today, sessions, operations }) {
  const known = new Set(sessions.map((s) => s.sessionId));
  let confirmed = sessions.filter((s) => s.day === today).reduce((sum, s) => sum + s.walkMeters, 0);
  let pending = 0;
  let attention = 0;
  for (const o of operations) {
    if (
      o.kind !== 'walk' ||
      o.day !== today ||
      !Number.isFinite(o.walkMeters) ||
      o.walkMeters < 0
    ) {
      continue;
    }
    if (o.status === 'saved' && o.serverId) {
      if (!known.has(o.serverId)) {
        confirmed += o.walkMeters;
        known.add(o.serverId);
      }
    } else if (o.status === 'action-required') attention += 1;
    else if (ACTIVE_OP_STATUSES.has(o.status)) pending += o.walkMeters;
    else attention += 1;
  }
  return { confirmed, pending, attention };
}
