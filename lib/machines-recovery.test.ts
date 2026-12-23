// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MachineOutboxRecord } from '@/lib/indexeddb';
import {
  CLAIM_TTL_MS,
  claimOutboxOp,
  enqueueOperation,
  listOutbox,
  markOutboxActionRequired,
} from '@/lib/machines-store';
import { flushMachineOutbox } from '@/lib/machines-sync';

const owner = 'owner';
const op = '86119325-4166-4453-9aa4-69c8acdfc553';
const body = JSON.stringify({ kind: 'cardio', id: op, durationSec: 600 });
const tabId = 'tab';
const start = 10_000;
let signedIn = owner;

// Model only the IndexedDB table API. Use the real claim, settle and flush
// functions, including the gap between sending and receiving the response.
const records = new Map<string, MachineOutboxRecord>();
vi.mock('@/lib/indexeddb', () => ({
  getDB: () => ({
    transaction: (_mode: string, _table: unknown, run: () => Promise<unknown>) => run(),
    machineOutbox: {
      get: async (key: string) => records.get(key),
      put: async (row: MachineOutboxRecord) => records.set(row.key, { ...row }),
      where: () => ({
        equals: (userId: string) => ({
          toArray: async () => [...records.values()].filter((row) => row.userId === userId),
        }),
      }),
    },
  }),
}));
vi.mock('@/lib/signed-in-account', () => ({
  isSignedInAccount: (userId: string) => userId === signedIn,
}));

const flush = (fetchImpl: typeof fetch, onSaved = vi.fn()) =>
  flushMachineOutbox({
    userId: owner,
    tabId,
    isOnline: () => true,
    now: () => start,
    timeoutMs: 100,
    onSaved,
    fetchImpl,
  });

async function current() {
  return (await listOutbox(owner))[0];
}

describe('Machine Day interrupted requests', () => {
  beforeEach(async () => {
    signedIn = owner;
    records.clear();
    await enqueueOperation(owner, op, 'cardio', body, start);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps a live lease, then lets the same suspended tab reclaim it when expired', async () => {
    expect(await claimOutboxOp(owner, op, tabId, start)).toBeTruthy();
    expect(await claimOutboxOp(owner, op, tabId, start + CLAIM_TTL_MS - 1)).toBeNull();
    expect(await claimOutboxOp(owner, op, 'other', start + 1)).toBeNull();
    expect(await claimOutboxOp(owner, op, tabId, start + CLAIM_TTL_MS)).toMatchObject({
      body,
      claimedAt: start + CLAIM_TTL_MS,
      claimedBy: tabId,
    });
  });

  it('still allows a fresh page instance in the same tab to recover immediately', async () => {
    await claimOutboxOp(owner, op, 'tab~first', start);
    expect(await claimOutboxOp(owner, op, 'tab~next', start + 1)).toMatchObject({
      body,
      claimedAt: start + 1,
      claimedBy: 'tab~next',
    });
  });

  it('ignores a stale response even when the new lease uses the same tab id', async () => {
    const saved = vi.fn();
    const result = await flush(async () => {
      await claimOutboxOp(owner, op, tabId, start + CLAIM_TTL_MS);
      return Response.json({ id: 'late' });
    }, saved);
    expect(await current()).toMatchObject({
      status: 'syncing',
      claimedAt: start + CLAIM_TTL_MS,
      claimedBy: tabId,
    });
    expect(result).toMatchObject({ saved: 0, processed: 0, savedOps: [] });
    expect(saved).not.toHaveBeenCalled();
  });

  it('keeps a newer explicit receipt conflict over a late response', async () => {
    const saved = vi.fn();
    const result = await flush(async () => {
      await markOutboxActionRequired(owner, op, 'Conflicting receipt', start + 1);
      return Response.json({ id: 'late' });
    }, saved);
    expect(await current()).toMatchObject({
      status: 'action-required',
      lastError: 'Conflicting receipt',
      body,
    });
    expect(result.saved).toBe(0);
    expect(saved).not.toHaveBeenCalled();
  });

  it('does not count a stale failure against a newer operation', async () => {
    const result = await flush(async () => {
      await markOutboxActionRequired(owner, op, 'Conflict', start + 1);
      throw new TypeError('Network lost');
    });
    expect(result).toMatchObject({ retried: 0, processed: 0 });
    expect(await current()).toMatchObject({ status: 'action-required', attempts: 0 });
  });

  it('does not publish the previous account’s receipt if the user changed mid-flight', async () => {
    const saved = vi.fn();
    const result = await flush(async () => {
      signedIn = 'other';
      return Response.json({ id: 'previous' });
    }, saved);
    expect(result).toMatchObject({ accountChanged: true, saved: 0, savedOps: [] });
    expect(saved).not.toHaveBeenCalled();
    expect(await current()).toMatchObject({ status: 'queued', body, attempts: 0, claimedBy: null });
    expect(await listOutbox('other')).toEqual([]);
  });

  it('withholds already accepted setup data if a later operation detects an account change', async () => {
    const setupId = '078894a9-b0f5-4cc1-b787-441b89f8c2fd';
    const setup = { kind: 'setup', station: 'legs', variant: 'press' };
    await enqueueOperation(owner, setupId, 'setup', JSON.stringify(setup), start + 1);
    const sent: string[] = [];
    const result = await flush(async (url) => {
      sent.push(String(url));
      if (url === '/api/machines/setup') return Response.json({ setup });
      return Response.json({ error: 'Account changed' }, { status: 403 });
    });
    expect(sent).toEqual(['/api/machines/setup', '/api/machines']);
    expect(result).toMatchObject({ saved: 1, accountChanged: true, savedOps: [] });
    expect(await listOutbox(owner)).toMatchObject([
      { status: 'queued', attempts: 0, nextAttemptAt: start + 5000 },
      { status: 'saved', attempts: 1 },
    ]);
  });

  it.each([
    {
      json: { reviewRequired: true, reviewId: 'review' },
      http: 200,
      status: 'review-required',
      counter: 'reviewRequired',
    },
    {
      json: { reviewResolved: true, resolution: 'dismissed' },
      http: 200,
      status: 'resolved',
      counter: 'resolved',
    },
    {
      json: { error: 'Bad data' },
      http: 422,
      status: 'action-required',
      counter: 'actionRequired',
    },
    { json: { error: 'Busy' }, http: 503, status: 'queued', counter: 'retried' },
  ])('preserves the $status receipt path', async ({ json, http, status, counter }) => {
    const result = await flush(async () => Response.json(json, { status: http }));
    expect(result).toMatchObject({ [counter]: 1, processed: 1, saved: 0, savedOps: [] });
    expect(await current()).toMatchObject({ status, attempts: 1, body, claimedBy: null });
  });

  it('bounds a stalled JSON body after headers and retries the identical operation', async () => {
    vi.useFakeTimers();
    const result = flush(async (_url, init) => {
      const response = Response.json({ id: 'pending' });
      response.json = () =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Timeout', 'AbortError')),
          );
        });
      return response;
    });
    await vi.advanceTimersByTimeAsync(101);
    expect(await current()).toMatchObject({
      status: 'queued',
      attempts: 1,
      body,
      claimedBy: null,
      nextAttemptAt: start + 2000,
    });
    expect(await result).toMatchObject({ retried: 1, saved: 0 });
    const saved = vi.fn();
    const retry = await flushMachineOutbox({
      userId: owner,
      tabId,
      isOnline: () => true,
      now: () => start + 2000,
      onSaved: saved,
      fetchImpl: async (_url, init) => {
        expect(init?.body).toBe(body);
        return Response.json({ id: 'once' });
      },
    });
    expect(retry.saved).toBe(1);
    expect(saved).toHaveBeenCalledTimes(1);
    expect(await current()).toMatchObject({ status: 'saved', serverId: 'once', attempts: 2 });
  });
});
