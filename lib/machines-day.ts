// Browser-side adapter from account-scoped IndexedDB/server snapshot rows to
// the pure Phase 4 day projection contract. It never authorizes anything: the
// server session supplies the verified owner id, and every local row is keyed
// by that owner before it reaches the projection.
import { complete, localDay, MILE_M, type WeekSessionData } from '@/lib/machines';
import type { MachineOutboxRecord } from '@/lib/indexeddb';

export interface ProjectedOperation {
  key: string;
  opId: string;
  userId: string;
  kind: 'lift' | 'walk' | 'cardio' | 'setup';
  status: string;
  serverId: string | null;
  day: string | null;
  eventAt: number;
  walkMeters?: number;
  cardioActivity?: string | null;
  cardioDurationSec?: number;
  cardioDistanceM?: number | null;
  complete?: boolean;
  setCount?: number;
}

export interface ProjectedWeekSession {
  sessionId: string;
  day: string;
  setCount: number;
  complete: boolean;
  at: number;
  walkMeters: number;
}

// Parses an immutable outbox row once for the projection. A malformed row is
// kept visible as a non-projectable operation (never silently treated as
// absent); callers still show the raw row in recovery.
export function projectOutboxRow(row: MachineOutboxRecord): ProjectedOperation {
  const base: ProjectedOperation = {
    key: row.key,
    opId: row.opId,
    userId: row.userId,
    kind: row.kind,
    status: row.status,
    serverId: row.serverId,
    day: null,
    eventAt: row.createdAt,
  };
  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(row.body);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return base;
    payload = parsed as Record<string, unknown>;
  } catch {
    return base;
  }
  if (row.kind === 'lift' && Array.isArray(payload.sets)) {
    const sets = payload.sets.filter(
      (set): set is Record<string, unknown> =>
        typeof set === 'object' && set !== null && typeof (set as { at?: unknown }).at === 'number',
    );
    if (sets.length === 0) return base;
    const at = Math.min(...sets.map((set) => set.at as number));
    let isComplete = false;
    try {
      isComplete = complete(sets as never);
    } catch {
      isComplete = false;
    }
    return {
      ...base,
      day: localDay(new Date(at)),
      eventAt: at,
      complete: isComplete,
      setCount: sets.length,
    };
  }
  if (row.kind === 'walk') {
    const at = typeof payload.at === 'number' ? payload.at : row.createdAt;
    const miles = typeof payload.miles === 'number' ? payload.miles : NaN;
    const explicit =
      typeof payload.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.localDate)
        ? payload.localDate
        : null;
    return {
      ...base,
      day: explicit ?? localDay(new Date(at)),
      eventAt: at,
      walkMeters: Number.isFinite(miles) && miles >= 0 ? miles * MILE_M : NaN,
    };
  }
  if (row.kind === 'cardio') {
    const explicit =
      typeof payload.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.localDate)
        ? payload.localDate
        : null;
    const distance =
      payload.distance && typeof payload.distance === 'object' && !Array.isArray(payload.distance)
        ? (payload.distance as { value?: unknown; unit?: unknown })
        : null;
    const distanceM =
      distance &&
      typeof distance.value === 'number' &&
      Number.isFinite(distance.value) &&
      (distance.unit === 'mi' || distance.unit === 'km')
        ? distance.value * (distance.unit === 'mi' ? MILE_M : 1000)
        : null;
    return {
      ...base,
      day: explicit ?? localDay(new Date(row.createdAt)),
      eventAt: row.createdAt,
      cardioActivity: typeof payload.activity === 'string' ? payload.activity : null,
      cardioDurationSec:
        typeof payload.durationSec === 'number' && Number.isFinite(payload.durationSec)
          ? payload.durationSec
          : 0,
      cardioDistanceM: distanceM,
    };
  }
  return base;
}

export function projectWeekSession(session: WeekSessionData): ProjectedWeekSession {
  return {
    sessionId: session.sessionId,
    day: session.localDate ?? localDay(new Date(session.at)),
    setCount: session.sets.length,
    // Complete means one full circuit in this session; unrelated partial
    // sessions are never unioned into a fabricated full workout.
    complete: session.sets.length > 0 && complete(session.sets),
    at: session.at,
    walkMeters: session.walkMeters,
  };
}

export function projectOutbox(rows: readonly MachineOutboxRecord[]): ProjectedOperation[] {
  return rows.map(projectOutboxRow);
}
