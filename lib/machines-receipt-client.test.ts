import { describe, expect, it, vi } from 'vitest';
import type { MachineOutboxRecord } from '@/lib/indexeddb';
import { buildCardioOperationBody, buildWalkOperation } from '@/lib/machines-sync';
import { checkOperationReceipt, planReceiptRequest } from './machines-receipt-client';

function op(kind: MachineOutboxRecord['kind'], body: string, opId: string): MachineOutboxRecord {
  return {
    key: `owner|${opId}`,
    opId,
    userId: 'owner',
    kind,
    body,
    createdAt: 1,
    status: 'queued',
    attempts: 1,
    lastError: null,
    serverId: null,
    claimedBy: null,
    claimedAt: null,
    nextAttemptAt: null,
    savedAt: null,
  };
}

function cardioOp() {
  const { opId, body } = buildCardioOperationBody({
    id: '11111111-2222-4333-8444-555555555555',
    activity: 'bike',
    durationSec: 720,
    localDate: '2026-12-22',
    timeZone: 'America/Los_Angeles',
    generation: 4,
  });
  return op('cardio', body, opId);
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Phase 7 receipt client', () => {
  it('derives the immutable generation and exact digest for v3 operations', async () => {
    const record = cardioOp();
    const before = record.body;
    const plan = await planReceiptRequest(record);
    const url = new URL(`http://localhost${plan.url}`);
    expect(url.searchParams.get('opId')).toBe(record.opId);
    expect(url.searchParams.get('generation')).toBe('4');
    expect(url.searchParams.get('fingerprint')).toMatch(/^[0-9a-f]{64}$/);
    expect(url.searchParams.has('legacy')).toBe(false);
    expect(record.body).toBe(before);
  });

  it('uses the explicit legacy path for v1 bodies and never invents a digest', async () => {
    const built = buildWalkOperation({ miles: 0.5, minutes: 10, at: 1700000000000 });
    const record = op('walk', built.body, built.opId);
    const plan = await planReceiptRequest(record);
    const url = new URL(`http://localhost${plan.url}`);
    expect(url.searchParams.get('legacy')).toBe('1');
    expect(url.searchParams.has('fingerprint')).toBe(false);
    expect(url.searchParams.has('generation')).toBe(false);
  });

  it('blocks malformed or unverifiable bodies explicitly instead of guessing', async () => {
    const record = op('cardio', '{"kind":"cardio","id":"x"}', 'bad-op');
    const plan = await planReceiptRequest(record);
    expect(plan.url).toBe('');
    expect(plan.blocked).toBe('payload');
    const fetchImpl = vi.fn();
    const result = await checkOperationReceipt(record, { userId: 'owner', fetchImpl });
    expect(result).toEqual({ status: 'unverified', reason: 'payload' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [
      'stale generation',
      { status: 200, body: { status: 'stale-generation', state: 'stale_generation' } },
      { status: 'stale-generation' },
    ],
    [
      'conflict',
      { status: 409, body: { status: 'conflict', state: 'conflict' } },
      { status: 'conflict' },
    ],
    [
      'unverified missing stored digest',
      {
        status: 200,
        body: { status: 'unverified', state: 'unverified', sessionId: 's1' },
      },
      { status: 'unverified', reason: 'fingerprint-missing' },
    ],
    [
      'unverified unknown',
      { status: 200, body: { status: 'unverified', state: 'unverified' } },
      { status: 'unverified', reason: 'fingerprint-unknown' },
    ],
    [
      'not found',
      { status: 200, body: { status: 'not-found', state: 'not_found' } },
      { status: 'not-found' },
    ],
    [
      'open review',
      {
        status: 200,
        body: { status: 'review-required', state: 'review_open', reviewId: 'r1' },
      },
      { status: 'review', reviewId: 'r1' },
    ],
    [
      'resolved review',
      {
        status: 200,
        body: {
          status: 'review-resolved',
          state: 'review_imported',
          sessionId: 's2',
          reviewId: 'r1',
          resolution: 'imported',
        },
      },
      {
        status: 'resolved',
        state: 'review_imported',
        sessionId: 's2',
        reviewId: 'r1',
        resolution: 'imported',
      },
    ],
    [
      'confirmed',
      {
        status: 200,
        body: {
          status: 'confirmed',
          state: 'committed',
          sessionId: 's3',
          verified: true,
        },
      },
      { status: 'confirmed', sessionId: 's3' },
    ],
    [
      'legacy confirmed',
      {
        status: 200,
        body: {
          status: 'confirmed',
          state: 'committed',
          sessionId: 's4',
          legacy: true,
        },
      },
      { status: 'confirmed', sessionId: 's4', legacy: true },
    ],
    [
      'account changed',
      { status: 403, body: { error: 'Account changed' } },
      { status: 'account-changed' },
    ],
    [
      'invalid response',
      { status: 500, body: { error: 'Server error' } },
      { status: 'invalid-response' },
    ],
  ])('maps %s explicitly', async (_name, mock, expected) => {
    const record = cardioOp();
    const fetchImpl = vi.fn(async () => jsonResponse(mock.body, mock.status));
    const result = await checkOperationReceipt(record, { userId: 'owner', fetchImpl });
    expect(result).toEqual(expected);
    expect(record.body).toBe(record.body);
    expect(record.status).toBe('queued');
  });

  it('keeps transport failures pending instead of confirming or discarding', async () => {
    const record = cardioOp();
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('network down');
    });
    await expect(checkOperationReceipt(record, { userId: 'owner', fetchImpl })).resolves.toEqual({
      status: 'transport-error',
    });
  });
});
