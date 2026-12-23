// ============================================================
// Machine Day outbox flush (client)
// ============================================================
// Sends queued operations one at a time, using the immutable body stored at
// creation. Workouts and walks keep the same operation UUID and client event
// timestamps across retries, tab reloads and network changes. The server
// answers an identical replay with the original session id and refuses changed
// content on the same key with 409, so a lost response can never duplicate a
// session.

import { isSignedInAccount } from '@/lib/signed-in-account';
import {
  claimOutboxOp,
  listOutbox,
  newOperationId,
  outboxKey,
  settleOutboxOp,
} from '@/lib/machines-store';
import type { MachineOutboxRecord } from '@/lib/indexeddb';

export const REQUEST_TIMEOUT_MS = 25_000;
export const MAX_RETRYABLE_ATTEMPTS = 8;
const MAX_BACKOFF_MS = 60_000;

export type OutboxOutcome =
  | { kind: 'saved'; serverId: string | null; response: unknown }
  | { kind: 'account-changed' }
  | {
      kind: 'retry';
      error: string;
      nextAttemptAt: number;
      attempts: number;
    }
  | { kind: 'action-required'; error: string; attempts: number };

export function retryDelayMs(attempts: number, retryAfterSec?: number | null): number {
  if (retryAfterSec != null && Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
    return Math.min(10 * 60_000, Math.ceil(retryAfterSec) * 1000);
  }
  return Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(Math.max(attempts, 1), 6));
}

export function parseOperationBody(op: Pick<MachineOutboxRecord, 'kind' | 'body'>): {
  endpoint: string;
  payload: Record<string, unknown>;
} | null {
  let payload: unknown;
  try {
    payload = JSON.parse(op.body);
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  if (op.kind === 'setup') {
    if (
      record.kind !== 'setup' ||
      typeof record.station !== 'string' ||
      typeof record.variant !== 'string'
    ) {
      return null;
    }
    return { endpoint: '/api/machines/setup', payload: record };
  }
  if (record.kind !== op.kind || typeof record.id !== 'string') return null;
  return { endpoint: '/api/machines', payload: record };
}

export interface ClassifiedResponse {
  outcome: 'saved' | 'retry' | 'action-required' | 'review-required' | 'resolved';
  serverId?: string | null;
  error?: string;
  status: number;
  retryAfterSec?: number | null;
  response?: unknown;
  reviewId?: string | null;
  resolution?: string | null;
}

function asError(value: unknown, fallback: string): string {
  if (typeof value === 'object' && value !== null) {
    const error = (value as { error?: unknown }).error;
    if (typeof error === 'string' && error.length > 0) return error.slice(0, 300);
  }
  return fallback;
}

// Classifies one HTTP response for the outbox. 400/409/422 and other 4xx are
// permanent and need the user (action-required, never auto-retried). 401 means
// the session expired. 403 is the stale-account guard: keep the operation for
// when this account signs back in. 408/429 and 5xx are retryable with bounded
// attempts.
export function classifyResponse(
  kind: MachineOutboxRecord['kind'],
  status: number,
  json: unknown,
  retryAfterHeader: string | null,
  attemptsSoFar: number,
): ClassifiedResponse {
  if (status >= 200 && status < 300) {
    if (typeof json !== 'object' || json === null) {
      return { outcome: 'retry', error: 'Unexpected response from the server.', status };
    }
    if (kind === 'setup') {
      const setup = (json as { setup?: unknown }).setup;
      if (typeof setup !== 'object' || setup === null) {
        return { outcome: 'retry', error: 'Unexpected response from the server.', status };
      }
      return { outcome: 'saved', serverId: null, status, response: json };
    }
    if ((json as { reviewRequired?: unknown }).reviewRequired === true) {
      const reviewId = (json as { reviewId?: unknown }).reviewId;
      if (typeof reviewId !== 'string' || reviewId.length === 0) {
        return { outcome: 'retry', error: 'Unexpected response from the server.', status };
      }
      return {
        outcome: 'review-required',
        reviewId,
        error:
          'This activity may overlap an existing cardio record. Review it in Settings → Imports to review.',
        status,
        response: json,
      };
    }
    if ((json as { reviewResolved?: unknown }).reviewResolved === true) {
      const reviewId = (json as { reviewId?: unknown }).reviewId;
      const resolution = (json as { resolution?: unknown }).resolution;
      const id = (json as { id?: unknown }).id;
      if (typeof id === 'string' && id.length > 0) {
        return {
          outcome: 'saved',
          serverId: id,
          reviewId: typeof reviewId === 'string' ? reviewId : null,
          resolution: typeof resolution === 'string' ? resolution : null,
          status,
          response: json,
        };
      }
      return {
        outcome: 'resolved',
        serverId: null,
        reviewId: typeof reviewId === 'string' ? reviewId : null,
        resolution: typeof resolution === 'string' ? resolution : 'dismissed',
        status,
        response: json,
      };
    }
    const id = (json as { id?: unknown }).id;
    if (typeof id !== 'string' || id.length === 0) {
      return { outcome: 'retry', error: 'Unexpected response from the server.', status };
    }
    return { outcome: 'saved', serverId: id, status, response: json };
  }
  if (status === 401) {
    return {
      outcome: 'action-required',
      error: asError(json, 'Session expired. Sign in again to save.'),
      status,
    };
  }
  if (status === 408 || status === 429) {
    if (attemptsSoFar >= MAX_RETRYABLE_ATTEMPTS) {
      return {
        outcome: 'action-required',
        error: asError(json, 'The server is busy. Try again later.'),
        status,
      };
    }
    const fromHeader = retryAfterHeader != null ? Number(retryAfterHeader) : NaN;
    const fromJson =
      typeof json === 'object' && json !== null
        ? Number((json as { retryAfterSec?: unknown }).retryAfterSec)
        : NaN;
    const retryAfterSec = Number.isFinite(fromJson)
      ? fromJson
      : Number.isFinite(fromHeader)
        ? fromHeader
        : null;
    return {
      outcome: 'retry',
      error: asError(json, 'The server is busy. Retrying shortly.'),
      status,
      retryAfterSec,
    };
  }
  if (status >= 500) {
    if (attemptsSoFar >= MAX_RETRYABLE_ATTEMPTS) {
      return {
        outcome: 'action-required',
        error: asError(json, 'The server could not save this. Try again later.'),
        status,
      };
    }
    return {
      outcome: 'retry',
      error: asError(json, 'The server is unavailable. Retrying shortly.'),
      status,
    };
  }
  return {
    outcome: 'action-required',
    error: asError(json, `Could not save (HTTP ${status}).`),
    status,
  };
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface FlushResult {
  saved: number;
  retried: number;
  actionRequired: number;
  accountChanged: boolean;
  offline: boolean;
  processed: number;
  reviewRequired: number;
  resolved: number;
  // Server responses for saved operations, for callers that merge setup data.
  savedOps: Array<{ op: MachineOutboxRecord; response: unknown }>;
}

export interface FlushOptions {
  userId: string;
  tabId: string;
  now?: () => number;
  onSaved?: (op: MachineOutboxRecord, response: unknown) => void;
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
  timeoutMs?: number;
}

// Flushes every eligible operation of one account in order. Stops immediately
// on an account switch, offline transition, or a network failure.
export async function flushMachineOutbox(options: FlushOptions): Promise<FlushResult> {
  const now = options.now ?? (() => Date.now());
  const doFetch = options.fetchImpl ?? fetch;
  const online =
    options.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const result: FlushResult = {
    saved: 0,
    retried: 0,
    actionRequired: 0,
    accountChanged: false,
    offline: false,
    processed: 0,
    reviewRequired: 0,
    resolved: 0,
    savedOps: [],
  };
  if (!online()) {
    result.offline = true;
    return result;
  }
  if (!isSignedInAccount(options.userId)) {
    result.accountChanged = true;
    return result;
  }

  const rows = await listOutbox(options.userId);
  // Setups first so machine configuration lands before finished workouts that
  // reference those machines; then oldest first.
  const ordered = [
    ...rows.filter((r) => r.kind === 'setup'),
    ...rows.filter((r) => r.kind !== 'setup'),
  ];
  for (const row of ordered) {
    if (!online()) {
      result.offline = true;
      break;
    }
    if (!isSignedInAccount(options.userId)) {
      result.accountChanged = true;
      break;
    }
    const claimTime = now();
    const claimed = await claimOutboxOp(options.userId, row.opId, options.tabId, claimTime);
    if (!claimed) continue;
    const parsed = parseOperationBody(claimed);
    if (!parsed) {
      await settleOutboxOp(
        options.userId,
        claimed.opId,
        options.tabId,
        {
          status: 'action-required',
          attempts: claimed.attempts + 1,
          lastError: 'Saved item could not be read.',
          nextAttemptAt: null,
        },
        now(),
      );
      result.actionRequired += 1;
      result.processed += 1;
      continue;
    }

    let classified: ClassifiedResponse;
    try {
      const response = await fetchWithTimeout(
        doFetch,
        parsed.endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-account': options.userId,
          },
          // Immutable serialized body created with the operation.
          body: claimed.body,
        },
        options.timeoutMs ?? REQUEST_TIMEOUT_MS,
      );
      const contentType = response.headers.get('content-type') ?? '';
      const json = contentType.includes('application/json')
        ? await response.json().catch(() => null)
        : null;
      if (response.status === 403) {
        // Stale account guard. Keep the item queued for this account; another
        // tab has switched the browser session. Do not count an attempt.
        await settleOutboxOp(
          options.userId,
          claimed.opId,
          options.tabId,
          {
            status: 'queued',
            attempts: claimed.attempts,
            lastError: asError(json, 'Account changed. Sign in again.'),
            nextAttemptAt: now() + 5000,
          },
          now(),
        );
        result.accountChanged = true;
        break;
      }
      const attemptsAfter = claimed.attempts + 1;
      classified = classifyResponse(
        claimed.kind,
        response.status,
        json,
        response.headers.get('retry-after'),
        attemptsAfter,
      );
    } catch (err) {
      // Network failure, timeout or a lost response after the server commit.
      // The same immutable body is retried later; the server deduplicates by
      // operation UUID.
      const attemptsAfter = claimed.attempts + 1;
      const delay = retryDelayMs(attemptsAfter);
      if (!isSignedInAccount(options.userId)) {
        await settleOutboxOp(
          options.userId,
          claimed.opId,
          options.tabId,
          {
            status: 'queued',
            attempts: claimed.attempts,
            lastError: null,
            nextAttemptAt: now() + delay,
          },
          now(),
        );
        result.accountChanged = true;
        break;
      }
      await settleOutboxOp(
        options.userId,
        claimed.opId,
        options.tabId,
        {
          status: 'queued',
          attempts: attemptsAfter,
          lastError:
            err instanceof Error && err.name === 'AbortError'
              ? 'Save timed out. It will retry.'
              : 'Connection problem. It will retry when you are online.',
          nextAttemptAt: now() + delay,
        },
        now(),
      );
      result.retried += 1;
      result.processed += 1;
      result.offline = !online();
      break;
    }

    if (classified.outcome === 'saved') {
      const ok = await settleOutboxOp(
        options.userId,
        claimed.opId,
        options.tabId,
        {
          status: 'saved',
          attempts: claimed.attempts + 1,
          lastError: null,
          serverId: classified.serverId ?? null,
          nextAttemptAt: null,
          ...(classified.reviewId ? { reviewId: classified.reviewId } : {}),
          ...(classified.resolution ? { resolution: classified.resolution } : {}),
        },
        now(),
      );
      if (ok) {
        result.saved += 1;
        result.savedOps.push({ op: claimed, response: classified.response });
        options.onSaved?.(claimed, classified.response);
      }
    } else if (classified.outcome === 'review-required') {
      await settleOutboxOp(
        options.userId,
        claimed.opId,
        options.tabId,
        {
          status: 'review-required',
          attempts: claimed.attempts + 1,
          lastError: classified.error ?? 'This activity needs review before saving.',
          nextAttemptAt: null,
          reviewId: classified.reviewId ?? null,
        },
        now(),
      );
      result.reviewRequired += 1;
    } else if (classified.outcome === 'resolved') {
      await settleOutboxOp(
        options.userId,
        claimed.opId,
        options.tabId,
        {
          status: 'resolved',
          attempts: claimed.attempts + 1,
          lastError: null,
          serverId: null,
          nextAttemptAt: null,
          reviewId: classified.reviewId ?? null,
          resolution: classified.resolution ?? 'dismissed',
        },
        now(),
      );
      result.resolved += 1;
    } else if (classified.outcome === 'retry') {
      const attemptsAfter = claimed.attempts + 1;
      const delay = retryDelayMs(attemptsAfter, classified.retryAfterSec);
      await settleOutboxOp(
        options.userId,
        claimed.opId,
        options.tabId,
        {
          status: 'queued',
          attempts: attemptsAfter,
          lastError: classified.error ?? 'Retrying shortly.',
          nextAttemptAt: now() + delay,
        },
        now(),
      );
      result.retried += 1;
    } else {
      await settleOutboxOp(
        options.userId,
        claimed.opId,
        options.tabId,
        {
          status: 'action-required',
          attempts: claimed.attempts + 1,
          lastError: classified.error ?? 'Could not save.',
          nextAttemptAt: null,
        },
        now(),
      );
      result.actionRequired += 1;
    }
    result.processed += 1;
  }
  return result;
}

// Helper for the UI: builds a fresh walk operation body with the real client
// event time, so a delayed save keeps the day and time the walk happened.
export function buildWalkOperation(input: {
  miles: number;
  minutes: number;
  at: number;
  id?: string;
  localDate?: string;
  timeZone?: string;
  datePrecision?: 'date-only' | 'interval';
  generation?: number;
}): { opId: string; body: string } {
  const opId = input.id ?? newOperationId();
  const v2 =
    input.localDate !== undefined ||
    input.timeZone !== undefined ||
    input.datePrecision !== undefined ||
    input.generation !== undefined;
  const body = JSON.stringify({
    ...(v2 ? { version: 2, generation: input.generation ?? 1 } : {}),
    kind: 'walk',
    id: opId,
    miles: input.miles,
    minutes: input.minutes,
    at: input.at,
    ...(v2
      ? {
          localDate: input.localDate ?? null,
          timeZone: input.timeZone ?? null,
          datePrecision: input.datePrecision ?? null,
        }
      : {}),
  });
  return { opId, body };
}

export function buildCardioOperationBody(input: {
  id?: string;
  activity: 'walk' | 'treadmill' | 'bike' | 'elliptical';
  durationSec: number;
  distance?: { value: number; unit: 'mi' | 'km' } | null;
  localDate: string;
  timeZone: string;
  startInstant?: string | null;
  gymId?: string | null;
  details?: {
    speedKmh?: number | null;
    inclinePct?: number | null;
    resistanceLevel?: number | null;
  };
  generation: number;
}): { opId: string; body: string } {
  const opId = input.id ?? newOperationId();
  const details: Record<string, number> = {};
  if (input.details?.speedKmh != null) details.speedKmh = input.details.speedKmh;
  if (input.details?.inclinePct != null) details.inclinePct = input.details.inclinePct;
  if (input.details?.resistanceLevel != null) {
    details.resistanceLevel = input.details.resistanceLevel;
  }
  const body = JSON.stringify({
    version: 3,
    kind: 'cardio',
    id: opId,
    generation: input.generation,
    activity: input.activity,
    durationSec: input.durationSec,
    ...(input.distance ? { distance: input.distance } : {}),
    localDate: input.localDate,
    zone: input.timeZone,
    ...(input.startInstant ? { startInstant: input.startInstant } : {}),
    ...(input.gymId ? { gymId: input.gymId } : {}),
    ...(Object.keys(details).length > 0 ? { details } : {}),
  });
  return { opId, body };
}

export function buildLiftOperationBody(
  draftId: string,
  sets: ReadonlyArray<{
    station: string;
    variant: string;
    machineNumber: string;
    lb: number;
    reps: number;
    easy: boolean | null;
    effort?: boolean | null;
    equipmentId?: string | null;
    equipmentLabel?: string;
    gymId?: string | null;
    load?: { value: string; unit: 'lb' | 'kg' };
    at: number;
  }>,
  context?: { version?: 2; gymId: string | null; generation?: number },
): string {
  if (context?.version === 2) {
    return JSON.stringify({
      version: 2,
      kind: 'lift',
      id: draftId,
      gymId: context.gymId,
      generation: context.generation ?? 1,
      sets: sets.map((set) => ({
        station: set.station,
        variant: set.variant,
        machineNumber: set.machineNumber,
        lb: set.lb,
        reps: set.reps,
        easy: set.easy,
        ...(set.effort !== undefined ? { effort: set.effort } : {}),
        equipmentId: set.equipmentId ?? null,
        ...(set.equipmentLabel ? { equipmentLabel: set.equipmentLabel } : {}),
        ...(set.load ? { load: set.load } : {}),
        at: set.at,
      })),
    });
  }
  return JSON.stringify({
    kind: 'lift',
    id: draftId,
    sets: sets.map((set) => ({
      station: set.station,
      variant: set.variant,
      machineNumber: set.machineNumber,
      lb: set.lb,
      reps: set.reps,
      easy: set.easy,
      ...(set.effort !== undefined ? { effort: set.effort } : {}),
      at: set.at,
    })),
  });
}

export function buildSetupOperationBody(input: {
  id: string;
  station: string;
  variant: string;
  machineNumber: string;
  alias?: string;
  seat: string;
  adjustments: string;
  stepLb: number | null;
  stackPinsLb: number[];
  gymId?: string | null;
  equipmentId?: string | null;
  generation?: number;
}): string {
  const v2 = input.gymId !== undefined;
  return JSON.stringify({
    ...(v2
      ? {
          version: 2,
          gymId: input.gymId,
          ...(input.equipmentId ? { equipmentId: input.equipmentId } : {}),
          ...(input.generation ? { generation: input.generation } : {}),
        }
      : {}),
    kind: 'setup',
    id: input.id,
    station: input.station,
    variant: input.variant,
    machineNumber: input.machineNumber,
    ...(input.alias !== undefined ? { alias: input.alias } : {}),
    seat: input.seat,
    adjustments: input.adjustments,
    stepLb: input.stepLb,
    stackPinsLb: input.stackPinsLb,
  });
}

export { outboxKey };
