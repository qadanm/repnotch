// Phase 3 pure read-model contracts: Today's one primary action, sync status
// precedence and correction routing. No side effects, storage, clock, network
// or clinical decisions. Production adapts its stores to these inputs.
export function todayAction({
  storage,
  draft,
  liftedToday,
  plannedLift,
  walkEnabled,
  walkRemainingM,
}) {
  if (storage === 'loading') return { kind: 'loading', enabled: false };
  if (storage !== 'ready') return { kind: 'recover', enabled: true };
  if (draft) return { kind: 'resume', enabled: true, draftId: draft.id };
  if (liftedToday) return { kind: 'view-session', enabled: true };
  if (plannedLift) return { kind: 'start', enabled: true };
  if (walkEnabled && Number.isFinite(walkRemainingM) && walkRemainingM > 0) {
    return { kind: 'walk', enabled: true };
  }
  return { kind: 'overview', enabled: true };
}

// Mutually exclusive precedence: action-required > pending/queued > syncing >
// idle. Saved operations are history, not an active status.
export function syncStatus(operations) {
  const active = (operations ?? []).filter((operation) => operation.status !== 'saved');
  const count = active.length;
  if (!count) return { kind: 'idle', count: 0 };
  const actionRequired = active.filter(
    (operation) => operation.status === 'action-required',
  ).length;
  if (actionRequired) return { kind: 'action-required', count, actionRequired };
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
