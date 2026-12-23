// Browser receipt reconciliation: derives the immutable payload generation and
// exact server-normalized canonical digest from the persisted outbox body,
// then maps every server outcome to an explicit discriminated state. Never
// mutates the server or the immutable outbox body.
import type { MachineOutboxRecord } from '@/lib/indexeddb';
import { operationReceiptContract, sha256Hex } from '@/lib/receipt-contract.mjs';

export type OperationReceiptResult =
  | { status: 'confirmed'; sessionId: string; legacy?: boolean }
  | { status: 'review'; reviewId: string }
  | {
      status: 'resolved';
      state: 'review_imported' | 'review_kept_existing' | 'review_dismissed';
      sessionId: string | null;
      resolution: string | null;
      reviewId: string | null;
    }
  | { status: 'stale-generation' }
  | { status: 'conflict' }
  | { status: 'unverified'; reason: 'fingerprint-missing' | 'fingerprint-unknown' | 'payload' }
  | { status: 'not-found' }
  | { status: 'review-required' }
  | { status: 'transport-error' }
  | { status: 'account-changed' }
  | { status: 'invalid-response' };

export interface ReceiptRequestPlan {
  url: string;
  /** Explicit, user-readable reason when no verified query can be built. */
  blocked?: 'payload' | 'crypto';
}

export async function planReceiptRequest(op: MachineOutboxRecord): Promise<ReceiptRequestPlan> {
  const contract = operationReceiptContract(op);
  if (!contract.ok) {
    return { url: '', blocked: 'payload' };
  }
  if (contract.kind === 'setup') {
    // Setup operations are not session receipts; the server returns the
    // explicit not-found outcome without leaking anything.
    return {
      url: `/api/machines/receipt?opId=${encodeURIComponent(op.opId)}`,
    };
  }
  if (contract.legacy) {
    return {
      url: `/api/machines/receipt?opId=${encodeURIComponent(op.opId)}&legacy=1`,
    };
  }
  if (!contract.canonicalText || contract.generation == null) {
    return { url: '', blocked: 'payload' };
  }
  let fingerprint: string;
  try {
    fingerprint = await sha256Hex(contract.canonicalText);
  } catch {
    return { url: '', blocked: 'crypto' };
  }
  return {
    url: `/api/machines/receipt?opId=${encodeURIComponent(op.opId)}&generation=${contract.generation}&fingerprint=${fingerprint}`,
  };
}

export async function checkOperationReceipt(
  op: MachineOutboxRecord,
  options: {
    userId: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<OperationReceiptResult> {
  const plan = await planReceiptRequest(op);
  if (plan.blocked) {
    return {
      status: 'unverified',
      reason: plan.blocked === 'crypto' ? 'fingerprint-unknown' : 'payload',
    };
  }
  const doFetch = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 25_000);
  let response: Response;
  try {
    response = await doFetch(plan.url, {
      headers: { 'x-account': options.userId },
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch {
    return { status: 'transport-error' };
  } finally {
    clearTimeout(timer);
  }
  let json: Record<string, unknown> | null = null;
  try {
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      json = (await response.json()) as Record<string, unknown>;
    }
  } catch {
    json = null;
  }
  if (response.status === 403) return { status: 'account-changed' };
  if (response.status === 409 || json?.state === 'conflict' || json?.status === 'conflict') {
    return { status: 'conflict' };
  }
  if (!response.ok || !json) return { status: 'invalid-response' };
  const state = typeof json.state === 'string' ? json.state : '';
  const status = typeof json.status === 'string' ? json.status : '';
  const sessionId = typeof json.sessionId === 'string' ? json.sessionId : null;
  const reviewId = typeof json.reviewId === 'string' ? json.reviewId : null;
  if (state === 'stale_generation' || status === 'stale-generation') {
    return { status: 'stale-generation' };
  }
  if (state === 'unverified' || status === 'unverified') {
    return {
      status: 'unverified',
      reason: json.reviewId || json.sessionId ? 'fingerprint-missing' : 'fingerprint-unknown',
    };
  }
  if ((status === 'confirmed' || state === 'committed') && sessionId) {
    return {
      status: 'confirmed',
      sessionId,
      ...(json.legacy === true ? { legacy: true } : {}),
    };
  }
  if (state === 'review_open' || status === 'review-required') {
    if (!reviewId) return { status: 'invalid-response' };
    return { status: 'review', reviewId };
  }
  if (
    state === 'review_imported' ||
    state === 'review_kept_existing' ||
    state === 'review_dismissed'
  ) {
    return {
      status: 'resolved',
      state,
      sessionId,
      resolution: typeof json.resolution === 'string' ? json.resolution : null,
      reviewId,
    };
  }
  if (state === 'not_found' || status === 'not-found') {
    return { status: 'not-found' };
  }
  return { status: 'invalid-response' };
}
