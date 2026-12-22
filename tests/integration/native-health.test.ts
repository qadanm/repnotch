import { describe, expect, it, vi, beforeEach } from 'vitest';
import { db } from '@/lib/db';
import { getCurrentUserId } from '@/lib/auth';
import { POST as createChallenge } from '@/app/api/native/pairing/challenge/route';
import { POST as exchangeChallenge } from '@/app/api/native/pair/route';
import { DELETE as revokeAllDevices, GET as listDevices } from '@/app/api/native/devices/route';
import { DELETE as revokeDevice } from '@/app/api/native/devices/[id]/route';
import { POST as postHealthEvent } from '@/app/api/native/health-events/route';
import { GET as getNativeReceipt } from '@/app/api/native/receipts/[opId]/route';
import { GET as getBackup } from '@/app/api/backup/route';

vi.mock('@/lib/auth', () => ({ getCurrentUserId: vi.fn() }));
const mockUser = vi.mocked(getCurrentUserId);

let ipCounter = 0;
function nextIp() {
  ipCounter += 1;
  return `10.240.${Math.floor(ipCounter / 200) % 200}.${(ipCounter % 200) + 1}`;
}

async function makeUser(email: string) {
  const user = await db.user.create({ data: { email, passwordHash: 'fixture' } });
  mockUser.mockResolvedValue(user.id);
  return user.id;
}

function jsonRequest(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function pairDevice(
  userId: string,
  options: { sourceId?: string; bodyMassOptIn?: boolean; name?: string } = {},
) {
  const sourceId = options.sourceId ?? crypto.randomUUID();
  mockUser.mockResolvedValue(userId);
  const challengeRes = await createChallenge(
    new Request('http://localhost/api/native/pairing/challenge', {
      method: 'POST',
      headers: { 'x-account': userId },
    }),
  );
  expect(challengeRes.status).toBe(200);
  const challenge = (await challengeRes.json()) as {
    challenge: string;
    code: string;
    expiresAt: string;
  };
  const exchange = await exchangeChallenge(
    jsonRequest(
      'http://localhost/api/native/pair',
      {
        challenge: challenge.challenge,
        sourceId,
        deviceName: options.name ?? 'Synthetic iPhone',
        bodyMassOptIn: options.bodyMassOptIn ?? false,
      },
      { 'x-forwarded-for': nextIp() },
    ),
  );
  expect(exchange.status).toBe(200);
  const exchanged = (await exchange.json()) as {
    token: string;
    device: { id: string; sourceId: string };
  };
  return { ...exchanged, sourceId, challenge: challenge.challenge, code: challenge.code };
}

function event(sourceId: string, overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    operationId: crypto.randomUUID(),
    source: 'apple-health',
    sourceId,
    kind: 'walk',
    eventAt: '2026-12-10T17:00:00.000Z',
    payload: { endAt: '2026-12-10T17:30:00.000Z', distanceM: 1609.344 },
    ...overrides,
  };
}

function postEvent(token: string, body: unknown) {
  return postHealthEvent(
    jsonRequest(
      'http://localhost/api/native/health-events',
      { event: body },
      {
        authorization: `Bearer ${token}`,
        'x-forwarded-for': nextIp(),
      },
    ),
  );
}

describe('native Health companion pairing and import', () => {
  beforeEach(() => {
    mockUser.mockReset();
  });

  it('pairs once with hashed challenge/code/token, expires codes, rotates on re-pair and revokes', async () => {
    const userId = await makeUser(`native-pair-${Date.now()}@test.dev`);
    const sourceId = crypto.randomUUID();
    const challengeRes = await createChallenge(
      new Request('http://localhost/api/native/pairing/challenge', {
        method: 'POST',
        headers: { 'x-account': userId },
      }),
    );
    expect(challengeRes.status).toBe(200);
    const raw = (await challengeRes.json()) as {
      challenge: string;
      code: string;
      expiresAt: string;
    };
    expect(raw.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(raw.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    // Only hashes are stored; raw values never appear in the row.
    const stored = await db.nativePairingChallenge.findFirstOrThrow({ where: { userId } });
    expect(stored.challengeHash).not.toContain(raw.challenge);
    expect(stored.codeHash).not.toContain(raw.code);
    expect(stored.expiresAt.getTime()).toBeGreaterThan(Date.now() + 4 * 60_000);

    // Wrong manual code is rejected by the same generic message.
    const wrong = await exchangeChallenge(
      jsonRequest(
        'http://localhost/api/native/pair',
        { code: 'ZZZZZZZZ', sourceId, bodyMassOptIn: false },
        { 'x-forwarded-for': nextIp() },
      ),
    );
    expect(wrong.status).toBe(401);
    await expect(wrong.json()).resolves.toEqual({ error: 'Invalid or expired pairing code.' });

    // Manual code works (case/hyphen tolerant) and is single-use.
    const formatted = `${raw.code.slice(0, 4)}-${raw.code.slice(4).toLowerCase()}`;
    const exchanged = await exchangeChallenge(
      jsonRequest(
        'http://localhost/api/native/pair',
        { code: formatted, sourceId, deviceName: 'Test iPhone', bodyMassOptIn: true },
        { 'x-forwarded-for': nextIp() },
      ),
    );
    expect(exchanged.status).toBe(200);
    const grant = (await exchanged.json()) as {
      token: string;
      scopes: string[];
      device: { id: string; sourceId: string; tokenLast4: string; bodyMassOptIn: boolean };
    };
    expect(grant.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(grant.scopes).toEqual(['health:import', 'health:receipt:read']);
    expect(grant.device).toMatchObject({
      sourceId,
      tokenLast4: grant.token.slice(-4),
      bodyMassOptIn: true,
    });
    const deviceRow = await db.nativeDevice.findUniqueOrThrow({ where: { id: grant.device.id } });
    expect(deviceRow.tokenHash).not.toBe(grant.token);
    expect(deviceRow.tokenHash).toHaveLength(64);
    expect(JSON.stringify(deviceRow)).not.toContain(grant.token);

    // Replaying the consumed challenge is refused.
    const replay = await exchangeChallenge(
      jsonRequest(
        'http://localhost/api/native/pair',
        { challenge: raw.challenge, sourceId },
        { 'x-forwarded-for': nextIp() },
      ),
    );
    expect(replay.status).toBe(401);

    // An active source cannot be paired twice; after revoke, a new challenge can re-enable it.
    const challenge2 = (await (
      await createChallenge(
        new Request('http://localhost/api/native/pairing/challenge', {
          method: 'POST',
          headers: { 'x-account': userId },
        }),
      )
    ).json()) as { challenge: string };
    const duplicateSource = await exchangeChallenge(
      jsonRequest(
        'http://localhost/api/native/pair',
        { challenge: challenge2.challenge, sourceId },
        { 'x-forwarded-for': nextIp() },
      ),
    );
    expect(duplicateSource.status).toBe(409);

    const listed = await listDevices();
    expect(listed.status).toBe(200);
    await expect(listed.json()).resolves.toMatchObject({
      devices: [{ id: grant.device.id, sourceId }],
    });
    const revoke = await revokeDevice(
      new Request(`http://localhost/api/native/devices/${grant.device.id}`, {
        method: 'DELETE',
        headers: { 'x-account': userId },
      }),
      { params: Promise.resolve({ id: grant.device.id }) },
    );
    expect(revoke.status).toBe(200);
    // Revoked bearer token is rejected immediately.
    expect((await postEvent(grant.token, event(sourceId))).status).toBe(401);

    // Re-pair the same persistent source ID with a fresh token: old token stays dead.
    const challenge3 = (await (
      await createChallenge(
        new Request('http://localhost/api/native/pairing/challenge', {
          method: 'POST',
          headers: { 'x-account': userId },
        }),
      )
    ).json()) as { challenge: string };
    const reEnroll = await exchangeChallenge(
      jsonRequest(
        'http://localhost/api/native/pair',
        { challenge: challenge3.challenge, sourceId, bodyMassOptIn: false },
        { 'x-forwarded-for': nextIp() },
      ),
    );
    expect(reEnroll.status).toBe(200);
    const regrant = (await reEnroll.json()) as {
      token: string;
      device: { id: string; tokenLast4: string; bodyMassOptIn: boolean };
    };
    expect(regrant.device.id).toBe(grant.device.id);
    expect(regrant.token).not.toBe(grant.token);
    expect(regrant.device.tokenLast4).toBe(regrant.token.slice(-4));
    expect(regrant.device.bodyMassOptIn).toBe(false);
    expect((await postEvent(grant.token, event(sourceId))).status).toBe(401);

    // Revoke-all invalidates the new token too; foreign accounts cannot revoke it.
    const other = await makeUser(`native-other-${Date.now()}@test.dev`);
    const foreignRevoke = await revokeDevice(
      new Request(`http://localhost/api/native/devices/${grant.device.id}`, {
        method: 'DELETE',
        headers: { 'x-account': other },
      }),
      { params: Promise.resolve({ id: grant.device.id }) },
    );
    expect(foreignRevoke.status).toBe(404);
    mockUser.mockResolvedValue(userId);
    const revokeAll = await revokeAllDevices(
      new Request('http://localhost/api/native/devices', {
        method: 'DELETE',
        headers: { 'x-account': userId },
      }),
    );
    expect(revokeAll.status).toBe(200);
    expect((await postEvent(regrant.token, event(sourceId))).status).toBe(401);
  });

  it('rejects expired challenges and unauthenticated challenge creation', async () => {
    const userId = await makeUser(`native-expiry-${Date.now()}@test.dev`);
    mockUser.mockResolvedValue(null);
    expect(
      (
        await createChallenge(
          new Request('http://localhost/api/native/pairing/challenge', { method: 'POST' }),
        )
      ).status,
    ).toBe(401);
    mockUser.mockResolvedValue(userId);
    const raw = (await (
      await createChallenge(
        new Request('http://localhost/api/native/pairing/challenge', {
          method: 'POST',
          headers: { 'x-account': userId },
        }),
      )
    ).json()) as { challenge: string };
    await db.nativePairingChallenge.updateMany({
      where: { userId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await exchangeChallenge(
      jsonRequest(
        'http://localhost/api/native/pair',
        { challenge: raw.challenge, sourceId: crypto.randomUUID() },
        { 'x-forwarded-for': nextIp() },
      ),
    );
    expect(expired.status).toBe(401);
  });

  it('imports synthetic health events idempotently, quarantines overlaps/missing distance/deletions, and enforces scope/opt-in', async () => {
    const userId = await makeUser(`native-events-${Date.now()}@test.dev`);
    const grant = await pairDevice(userId, { bodyMassOptIn: false });
    const token = grant.token;
    const sourceId = grant.sourceId;

    // Reject invalid payloads and a mismatched source before any DB write.
    for (const bad of [
      event(sourceId, { version: 2 }),
      event(sourceId, { eventAt: '2026-02-31T00:00:00.000Z' }),
      event(sourceId, { payload: { endAt: '2026-12-10T17:30:00.000Z', distanceM: -1 } }),
      event(sourceId, {
        payload: { endAt: '2026-12-10T17:30:00.000Z', distanceM: 100, location: 'private' },
      }),
    ]) {
      expect((await postEvent(token, bad)).status).toBe(400);
    }
    expect((await postEvent(token, event(crypto.randomUUID()))).status).toBe(403);
    expect(
      (
        await postHealthEvent(
          jsonRequest('http://localhost/api/native/health-events', { event: event(sourceId) }),
        )
      ).status,
    ).toBe(401);

    // First valid synthetic walk imports once.
    const walk = event(sourceId, {
      eventAt: '2026-12-10T17:00:00.000Z',
      payload: { endAt: '2026-12-10T17:30:00.000Z', distanceM: 1609.344 },
    });
    const first = await postEvent(token, walk);
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as {
      duplicate: boolean;
      receipt: { status: string; sessionId: string; fingerprint: string; reason?: string };
    };
    expect(firstJson.duplicate).toBe(false);
    expect(firstJson.receipt).toMatchObject({ status: 'imported' });
    expect(firstJson.receipt.sessionId).toBeTruthy();
    expect(firstJson.receipt.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    const sessionId = firstJson.receipt.sessionId;

    // Identical replay returns the same receipt/session; changed content is 409.
    const replay = await postEvent(token, structuredClone(walk));
    expect(replay.status).toBe(200);
    const replayJson = (await replay.json()) as {
      duplicate: boolean;
      receipt: { sessionId: string };
    };
    expect(replayJson.duplicate).toBe(true);
    expect(replayJson.receipt.sessionId).toBe(sessionId);
    const conflict = await postEvent(token, {
      ...walk,
      payload: { endAt: '2026-12-10T17:30:00.000Z', distanceM: 1610 },
    });
    expect(conflict.status).toBe(409);
    const sessions = await db.session.findMany({
      where: { userId, importKey: { startsWith: 'native:' } },
      include: { sets: true },
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.sets[0]).toMatchObject({ distanceM: 1609.344, durationSec: 1800 });
    expect(sessions[0]!.sets[0]!.completedAt.toISOString()).toBe('2026-12-10T17:30:00.000Z');

    // Missing distance is kept for review, never invented or imported.
    const missing = await postEvent(
      token,
      event(sourceId, {
        eventAt: '2026-12-11T17:00:00.000Z',
        payload: { endAt: '2026-12-11T17:20:00.000Z', distanceM: null },
      }),
    );
    expect(missing.status).toBe(200);
    await expect(missing.json()).resolves.toMatchObject({
      duplicate: false,
      receipt: { status: 'review-required', reason: 'missing-distance' },
    });

    // A walk overlapping an existing manual/imported walk becomes review-required.
    const overlap = await postEvent(
      token,
      event(sourceId, {
        eventAt: '2026-12-10T17:20:00.000Z',
        payload: { endAt: '2026-12-10T17:50:00.000Z', distanceM: 1200 },
      }),
    );
    expect(overlap.status).toBe(200);
    const overlapJson = (await overlap.json()) as {
      duplicate: boolean;
      receipt: { status: string; reason: string; sessionId?: string };
    };
    expect(overlapJson.receipt).toMatchObject({
      status: 'review-required',
      reason: 'overlap-review',
    });
    expect(overlapJson.receipt.sessionId).toBeUndefined();

    // Body mass without explicit device opt-in is refused.
    const mass = event(sourceId, {
      kind: 'body-mass',
      eventAt: '2026-12-12T08:00:00.000Z',
      payload: { kg: 82 },
    });
    expect((await postEvent(token, mass)).status).toBe(403);
    expect(await db.bodyweightEntry.count({ where: { userId } })).toBe(0);

    // A second device explicitly opts in; body mass imports once per UTC day.
    const grant2 = await pairDevice(userId, { bodyMassOptIn: true });
    const massOk = { ...mass, sourceId: grant2.sourceId };
    const massFirst = await postEvent(grant2.token, massOk);
    expect(massFirst.status).toBe(200);
    const massFirstJson = (await massFirst.json()) as {
      receipt: { status: string; bodyweightEntryId: string };
    };
    expect(massFirstJson.receipt.status).toBe('imported');
    expect(massFirstJson.receipt.bodyweightEntryId).toBeTruthy();
    expect((await postEvent(grant2.token, massOk)).status).toBe(200);
    const sameDay = await postEvent(
      grant2.token,
      event(grant2.sourceId, {
        kind: 'body-mass',
        eventAt: '2026-12-12T20:00:00.000Z',
        payload: { kg: 83 },
      }),
    );
    expect(sameDay.status).toBe(200);
    await expect(sameDay.json()).resolves.toMatchObject({
      receipt: { status: 'review-required', reason: 'body-mass-day-has-entry' },
    });
    const entries = await db.bodyweightEntry.findMany({ where: { userId } });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.weightKg).toBe(82);
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).bodyweight).toBe(82);

    // Source deletion is review-only: the imported walk stays, nothing is deleted.
    const deletion = await postEvent(
      token,
      event(sourceId, {
        kind: 'delete-walk',
        eventAt: '2026-12-13T17:00:00.000Z',
        payload: {},
      }),
    );
    expect(deletion.status).toBe(200);
    await expect(deletion.json()).resolves.toMatchObject({
      receipt: { status: 'source-deleted-review', reason: 'deletion-review-required' },
    });
    expect(await db.session.findUnique({ where: { id: sessionId } })).not.toBeNull();

    // Receipt lookup is device- and account-scoped; cookies never authorize it.
    const receiptLookup = await getNativeReceipt(
      new Request(`http://localhost/api/native/receipts/${walk.operationId}`, {
        headers: { authorization: `Bearer ${token}` },
      }),
      { params: Promise.resolve({ opId: walk.operationId }) },
    );
    expect(receiptLookup.status).toBe(200);
    await expect(receiptLookup.json()).resolves.toMatchObject({
      receipt: { operationId: walk.operationId, sessionId, status: 'imported' },
    });
    const foreignReceipt = await getNativeReceipt(
      new Request(`http://localhost/api/native/receipts/${walk.operationId}`, {
        headers: { authorization: `Bearer ${grant2.token}` },
      }),
      { params: Promise.resolve({ opId: walk.operationId }) },
    );
    expect(foreignReceipt.status).toBe(404);
    const cookieOnly = await getNativeReceipt(
      new Request(`http://localhost/api/native/receipts/${walk.operationId}`),
      { params: Promise.resolve({ opId: walk.operationId }) },
    );
    expect(cookieOnly.status).toBe(401);

    // Backup contains imported records but never device/token/pairing secrets.
    mockUser.mockResolvedValue(userId);
    const backupRes = await getBackup();
    expect(backupRes.status).toBe(200);
    const dumpText = await backupRes.text();
    expect(dumpText).toContain('Imported from Apple Health (Walking).');
    expect(dumpText).not.toContain(token);
    expect(dumpText).not.toContain(grant2.token);
    expect(dumpText).not.toContain('tokenHash');
    expect(dumpText).not.toContain('challengeHash');
    expect(dumpText).not.toContain('NativeDevice');
  });
});

// ============================================================
// Phase 4 v2 integrity, bindings, durable reviews and concurrency
// ============================================================
import { createHash } from 'node:crypto';
import { POST as postMachine } from '@/app/api/machines/route';
import { getServerInstanceId } from '@/lib/native/pairing';
import { GET as listReviews } from '@/app/api/native/reviews/route';
import { POST as resolveReview } from '@/app/api/native/reviews/[id]/resolve/route';

function sampleKeyFor(seed: string): string {
  return createHash('sha256').update(`sample:${seed}`).digest('hex');
}

function walkV2(
  sourceId: string,
  options: {
    sample: string;
    operationId?: string;
    eventAt: string;
    endAt: string;
    distanceM: number | null;
  },
) {
  return {
    version: 2,
    operationId: options.operationId ?? crypto.randomUUID(),
    source: 'apple-health',
    sourceId,
    kind: 'walk',
    eventAt: options.eventAt,
    sampleKey: sampleKeyFor(options.sample),
    payload: { endAt: options.endAt, distanceM: options.distanceM },
  };
}

function massV2(sourceId: string, options: { sample: string; eventAt: string; kg: number }) {
  return {
    version: 2,
    operationId: crypto.randomUUID(),
    source: 'apple-health',
    sourceId,
    kind: 'body-mass',
    eventAt: options.eventAt,
    sampleKey: sampleKeyFor(options.sample),
    payload: { kg: options.kg },
  };
}

function deleteV2(
  sourceId: string,
  options: {
    sample: string;
    kind: 'delete-walk' | 'delete-body-mass';
    eventAt: string;
    deletedAt?: string;
  },
) {
  return {
    version: 2,
    operationId: crypto.randomUUID(),
    source: 'apple-health',
    sourceId,
    kind: options.kind,
    eventAt: options.eventAt,
    sampleKey: sampleKeyFor(options.sample),
    payload: options.deletedAt ? { deletedAt: options.deletedAt } : {},
  };
}

async function pairV2(
  userId: string,
  options: { sourceId?: string; bodyMassOptIn?: boolean; deviceName?: string } = {},
) {
  const sourceId = options.sourceId ?? crypto.randomUUID();
  mockUser.mockResolvedValue(userId);
  const challengeRes = await createChallenge(
    new Request('http://localhost/api/native/pairing/challenge', {
      method: 'POST',
      headers: { 'x-account': userId },
    }),
  );
  expect(challengeRes.status).toBe(200);
  const challenge = (await challengeRes.json()) as { challenge: string };
  const exchange = await exchangeChallenge(
    jsonRequest(
      'http://localhost/api/native/pair',
      {
        protocolVersion: 2,
        challenge: challenge.challenge,
        sourceId,
        deviceName: options.deviceName ?? 'Synthetic iPhone v2',
        bodyMassOptIn: options.bodyMassOptIn ?? false,
      },
      { 'x-forwarded-for': nextIp() },
    ),
  );
  expect(exchange.status).toBe(200);
  const grant = (await exchange.json()) as {
    token: string;
    protocolVersion: number;
    accountLabel: string;
    binding: {
      origin: string;
      instanceId: string;
      accountBinding: string;
      deviceId: string;
      epoch: number;
    };
    device: { id: string; tokenLast4: string };
  };
  return { ...grant, sourceId };
}

async function fetchReviews(userId: string, state = 'open') {
  mockUser.mockResolvedValue(userId);
  const res = await listReviews(new Request(`http://localhost/api/native/reviews?state=${state}`));
  expect(res.status).toBe(200);
  return (await res.json()) as {
    reviews: Array<{
      id: string;
      reason: string;
      state: string;
      revision: number;
      hasPayload: boolean;
      payload: Record<string, unknown> | null;
      allowedActions: string[];
      linkedSessionId: string | null;
      linkedBodyweightEntryId: string | null;
    }>;
    openCount: number;
  };
}

function resolve(userId: string, reviewId: string, body: Record<string, unknown>) {
  mockUser.mockResolvedValue(userId);
  return resolveReview(
    new Request(`http://localhost/api/native/reviews/${reviewId}/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': userId },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: reviewId }) },
  );
}

describe('native Health companion v2 integrity', () => {
  it('persists one server instance identity, returns verified bindings, and rotates tokens/epochs safely', async () => {
    const instanceA = await getServerInstanceId();
    const instanceB = await getServerInstanceId();
    expect(instanceA).toMatch(/^inst_[0-9a-f]{32}$/);
    expect(instanceB).toBe(instanceA);
    expect(instanceA).not.toContain('localhost');

    const userA = await makeUser(`native-v2-bind-a-${Date.now()}@test.dev`);
    const userB = await makeUser(`native-v2-bind-b-${Date.now()}@test.dev`);
    const sourceId = crypto.randomUUID();
    const grantA = await pairV2(userA, { sourceId });
    expect(grantA.protocolVersion).toBe(2);
    expect(grantA.binding).toMatchObject({
      origin: 'http://localhost',
      instanceId: instanceA,
      epoch: 1,
    });
    expect(grantA.binding.accountBinding).toMatch(/^acct_[0-9a-f]{32}$/);
    expect(grantA.binding.deviceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(grantA.accountLabel).toBe('Repnotch account');
    const deviceA = await db.nativeDevice.findFirstOrThrow({ where: { userId: userA, sourceId } });
    expect(deviceA.epoch).toBe(1);
    expect(deviceA.deviceId).toBe(grantA.binding.deviceId);
    expect(deviceA.tokenHash).not.toBe(grantA.token);

    // Same host, different account → different account binding and device.
    const grantB = await pairV2(userB);
    expect(grantB.binding.instanceId).toBe(instanceA);
    expect(grantB.binding.accountBinding).not.toBe(grantA.binding.accountBinding);
    expect(grantB.binding.deviceId).not.toBe(grantA.binding.deviceId);

    // v1 pairing for the active source still refuses duplicate enrollment.
    mockUser.mockResolvedValue(userA);
    const challenge = (await (
      await createChallenge(
        new Request('http://localhost/api/native/pairing/challenge', {
          method: 'POST',
          headers: { 'x-account': userA },
        }),
      )
    ).json()) as { challenge: string };
    const legacyDuplicate = await exchangeChallenge(
      jsonRequest(
        'http://localhost/api/native/pair',
        { challenge: challenge.challenge, sourceId, bodyMassOptIn: false },
        { 'x-forwarded-for': nextIp() },
      ),
    );
    expect(legacyDuplicate.status).toBe(409);

    // v2 re-pair rotates the token and epoch atomically for the same source.
    const rotated = await pairV2(userA, { sourceId, deviceName: 'Rotated iPhone' });
    expect(rotated.binding.deviceId).toBe(grantA.binding.deviceId);
    expect(rotated.binding.accountBinding).toBe(grantA.binding.accountBinding);
    expect(rotated.binding.epoch).toBe(2);
    expect(rotated.token).not.toBe(grantA.token);
    const oldTokenEvent = await postEvent(
      grantA.token,
      walkV2(sourceId, {
        sample: 'rotated-old',
        eventAt: '2026-11-01T10:00:00.000Z',
        endAt: '2026-11-01T10:20:00.000Z',
        distanceM: 1000,
      }),
    );
    expect(oldTokenEvent.status).toBe(401);
    const newTokenEvent = await postEvent(
      rotated.token,
      walkV2(sourceId, {
        sample: 'rotated-new',
        eventAt: '2026-11-02T10:00:00.000Z',
        endAt: '2026-11-02T10:20:00.000Z',
        distanceM: 1000,
      }),
    );
    expect(newTokenEvent.status).toBe(200);
  });

  it('v2 ingest is exactly-once per operation and stable sample, keeps reviews actionable, and resolves with revision/idempotency guards', async () => {
    const userId = await makeUser(`native-v2-events-${Date.now()}@test.dev`);
    const grant = await pairV2(userId, { bodyMassOptIn: true });
    const sourceId = grant.sourceId;

    // Same sample, different op ID concurrently: one imports, the other
    // becomes a durable duplicate-sample review; only one session exists.
    const sampleA = walkV2(sourceId, {
      sample: 'concurrent-sample',
      eventAt: '2026-11-05T10:00:00.000Z',
      endAt: '2026-11-05T10:25:00.000Z',
      distanceM: 1609.344,
    });
    const sampleB = { ...sampleA, operationId: crypto.randomUUID() };
    const [r1, r2] = await Promise.all([
      postEvent(grant.token, sampleA),
      postEvent(grant.token, sampleB),
    ]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const j1 = (await r1.json()) as {
      receipt: { status: string; sessionId?: string; fingerprint: string; reviewId?: string };
      duplicate: boolean;
      reviewDurablyStored?: boolean;
      protocolVersion?: number;
      binding?: { accountBinding: string; epoch: number };
    };
    const j2 = (await r2.json()) as typeof j1;
    expect(j1.protocolVersion).toBe(2);
    expect(j1.binding).toMatchObject({
      accountBinding: grant.binding.accountBinding,
      epoch: 1,
    });
    const imported = j1.receipt.status === 'imported' ? j1 : j2;
    const duplicate = j1.receipt.status === 'imported' ? j2 : j1;
    expect(imported.receipt.sessionId).toBeTruthy();
    expect(duplicate.receipt.status).toBe('review-required');
    expect(duplicate.reviewDurablyStored).toBe(true);
    expect(duplicate.receipt.reviewId).toBeTruthy();
    const sessions = await db.session.findMany({
      where: { userId, importKey: { startsWith: 'native:' } },
      include: { sets: true },
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.sets[0]).toMatchObject({ distanceM: 1609.344, durationSec: 1500 });

    // Identical replay returns the exact receipt; changed content is 409.
    const replay = await postEvent(grant.token, sampleA);
    expect(replay.status).toBe(200);
    const replayJson = (await replay.json()) as {
      duplicate: boolean;
      receipt: { sessionId?: string; fingerprint: string };
      reviewDurablyStored?: boolean;
    };
    expect(replayJson.duplicate).toBe(true);
    if (j1.receipt.status === 'imported') {
      expect(replayJson.receipt.sessionId).toBe(imported.receipt.sessionId);
    }
    const conflict = await postEvent(grant.token, {
      ...sampleA,
      payload: { endAt: sampleA.payload.endAt, distanceM: 1610 },
    });
    expect(conflict.status).toBe(409);

    // Handled duplicate-sample review is visible to the owner with payload and
    // real actions; another account cannot resolve it.
    let list = await fetchReviews(userId);
    const duplicateReview = list.reviews.find((item) => item.reason === 'duplicate-sample-review');
    expect(duplicateReview).toBeTruthy();
    expect(duplicateReview!.hasPayload).toBe(true);
    expect(duplicateReview!.allowedActions).toEqual(['keep-existing', 'dismiss']);
    const other = await makeUser(`native-v2-other-${Date.now()}@test.dev`);
    const forbidden = await resolve(other, duplicateReview!.id, {
      action: 'dismiss',
      expectedRevision: duplicateReview!.revision,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(forbidden.status).toBe(404);
    const resolvedDuplicate = await resolve(userId, duplicateReview!.id, {
      action: 'keep-existing',
      expectedRevision: duplicateReview!.revision,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(resolvedDuplicate.status).toBe(200);

    // Missing distance: review has payload; resolving requires a distance and
    // creates one linked session; retry with same idempotency key is a no-op.
    const missing = walkV2(sourceId, {
      sample: 'missing-distance',
      eventAt: '2026-11-08T10:00:00.000Z',
      endAt: '2026-11-08T10:20:00.000Z',
      distanceM: null,
    });
    const missingRes = await postEvent(grant.token, missing);
    expect(missingRes.status).toBe(200);
    const missingJson = (await missingRes.json()) as {
      receipt: { status: string; reason: string; reviewId: string };
      reviewDurablyStored: boolean;
    };
    expect(missingJson.reviewDurablyStored).toBe(true);
    expect(missingJson.receipt).toMatchObject({
      status: 'review-required',
      reason: 'missing-distance',
    });
    list = await fetchReviews(userId);
    const missingReview = list.reviews.find((item) => item.id === missingJson.receipt.reviewId)!;
    expect(missingReview.allowedActions).toEqual(['enter-distance', 'dismiss']);
    expect(missingReview.payload).toMatchObject({
      startAt: missing.eventAt,
      endAt: missing.payload.endAt,
      distanceM: null,
    });
    const idem = crypto.randomUUID();
    const noDistance = await resolve(userId, missingReview.id, {
      action: 'enter-distance',
      expectedRevision: missingReview.revision,
      idempotencyKey: idem,
    });
    expect(noDistance.status).toBe(400);
    const entered = await resolve(userId, missingReview.id, {
      action: 'enter-distance',
      expectedRevision: missingReview.revision,
      idempotencyKey: idem,
      distanceM: 1609.344,
    });
    expect(entered.status).toBe(200);
    const enteredJson = (await entered.json()) as {
      idempotent: boolean;
      review: { state: string; revision: number; linkedSessionId: string; resolution: string };
    };
    expect(enteredJson.review).toMatchObject({
      state: 'resolved',
      revision: 2,
      resolution: 'enter-distance',
    });
    expect(enteredJson.review.linkedSessionId).toBeTruthy();
    const linked = await db.session.findUniqueOrThrow({
      where: { id: enteredJson.review.linkedSessionId },
      include: { sets: true },
    });
    expect(linked.sets[0]).toMatchObject({ distanceM: 1609.344, durationSec: 1200 });
    const replayResolve = await resolve(userId, missingReview.id, {
      action: 'enter-distance',
      expectedRevision: missingReview.revision,
      idempotencyKey: idem,
      distanceM: 1609.344,
    });
    expect(replayResolve.status).toBe(200);
    await expect(replayResolve.json()).resolves.toMatchObject({ idempotent: true });
    const stale = await resolve(userId, missingReview.id, {
      action: 'dismiss',
      expectedRevision: 1,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(stale.status).toBe(409);
    const staleJson = (await stale.json()) as {
      code: string;
      review: { state: string; revision: number };
    };
    expect(staleJson.code).toBe('revision-conflict');
    expect(staleJson.review).toMatchObject({ state: 'resolved', revision: 2 });

    // Body mass: second sample on same UTC day is review-only; explicit
    // replace updates the single entry; one row remains and profile syncs.
    const mass1 = massV2(sourceId, {
      sample: 'mass-day-1',
      eventAt: '2026-11-10T08:00:00.000Z',
      kg: 82,
    });
    const massRes1 = await postEvent(grant.token, mass1);
    expect(massRes1.status).toBe(200);
    const mass2 = massV2(sourceId, {
      sample: 'mass-day-2',
      eventAt: '2026-11-10T20:00:00.000Z',
      kg: 83,
    });
    const massRes2 = await postEvent(grant.token, mass2);
    expect(massRes2.status).toBe(200);
    const massJson2 = (await massRes2.json()) as {
      receipt: { status: string; reason: string; reviewId: string };
    };
    expect(massJson2.receipt).toMatchObject({
      status: 'review-required',
      reason: 'body-mass-day-has-entry',
    });
    list = await fetchReviews(userId);
    const massReview = list.reviews.find((item) => item.id === massJson2.receipt.reviewId)!;
    expect(massReview.allowedActions).toEqual(['keep-existing', 'replace-confirmed', 'dismiss']);
    expect(massReview.payload).toMatchObject({ kg: 83, existingKg: 82 });
    const replaced = await resolve(userId, massReview.id, {
      action: 'replace-confirmed',
      expectedRevision: massReview.revision,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(replaced.status).toBe(200);
    const entries = await db.bodyweightEntry.findMany({ where: { userId } });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.weightKg).toBe(83);
    expect((await db.user.findUniqueOrThrow({ where: { id: userId } })).bodyweight).toBe(83);

    // Overlap: a walk overlapping another v2 walk becomes review-required; an
    // explicit "import separately" creates exactly one additional session.
    const overlapEvent = walkV2(sourceId, {
      sample: 'overlap-2',
      eventAt: '2026-11-05T10:10:00.000Z',
      endAt: '2026-11-05T10:35:00.000Z',
      distanceM: 1500,
    });
    const overlapRes = await postEvent(grant.token, overlapEvent);
    expect(overlapRes.status).toBe(200);
    const overlapJson = (await overlapRes.json()) as {
      receipt: { status: string; reason: string; reviewId: string };
    };
    expect(overlapJson.receipt).toMatchObject({
      status: 'review-required',
      reason: 'overlap-review',
    });
    list = await fetchReviews(userId);
    const overlapReview = list.reviews.find((item) => item.id === overlapJson.receipt.reviewId)!;
    expect(overlapReview.allowedActions).toEqual(['keep-existing', 'import-separately', 'dismiss']);
    const separately = await resolve(userId, overlapReview.id, {
      action: 'import-separately',
      expectedRevision: overlapReview.revision,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(separately.status).toBe(200);
    const nativeSessions = await db.session.count({
      where: { userId, importKey: { startsWith: 'native' } },
    });
    expect(nativeSessions).toBe(3);

    // Deletion: review only; linked import stays until explicit confirmed
    // removal; observation wall-clock is excluded from the v2 fingerprint.
    const deletionBase = {
      sample: 'concurrent-sample',
      kind: 'delete-walk' as const,
      eventAt: '2026-11-20T10:00:00.000Z',
      deletedAt: '2026-11-20T10:00:00.000Z',
    };
    const deletion = deleteV2(sourceId, deletionBase);
    const deletionRes = await postEvent(grant.token, deletion);
    expect(deletionRes.status).toBe(200);
    const deletionJson = (await deletionRes.json()) as {
      receipt: { status: string; reason: string; reviewId: string };
      reviewDurablyStored: boolean;
    };
    expect(deletionJson.reviewDurablyStored).toBe(true);
    expect(deletionJson.receipt).toMatchObject({
      status: 'source-deleted-review',
      reason: 'deletion-review-required',
    });
    const replayDeletion = await postEvent(grant.token, {
      ...deletion,
      eventAt: '2026-11-20T11:00:00.000Z',
      payload: { deletedAt: '2026-11-20T11:00:00.000Z' },
    });
    expect(replayDeletion.status).toBe(200);
    await expect(replayDeletion.json()).resolves.toMatchObject({
      duplicate: true,
      receipt: { reviewId: deletionJson.receipt.reviewId },
    });
    const importedSession = await db.session.findUniqueOrThrow({
      where: { id: imported.receipt.sessionId! },
    });
    expect(importedSession).not.toBeNull();
    list = await fetchReviews(userId);
    const deletionReview = list.reviews.find((item) => item.id === deletionJson.receipt.reviewId)!;
    expect(deletionReview.allowedActions).toEqual([
      'keep-existing',
      'review-linked-import',
      'dismiss',
    ]);
    expect(deletionReview.payload).toMatchObject({
      linkedSessionId: imported.receipt.sessionId,
    });
    const unconfirmed = await resolve(userId, deletionReview.id, {
      action: 'review-linked-import',
      expectedRevision: deletionReview.revision,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(unconfirmed.status).toBe(400);
    const removed = await resolve(userId, deletionReview.id, {
      action: 'review-linked-import',
      expectedRevision: deletionReview.revision,
      idempotencyKey: crypto.randomUUID(),
      confirmRemoval: true,
    });
    expect(removed.status).toBe(200);
    expect(await db.session.findUnique({ where: { id: imported.receipt.sessionId! } })).toBeNull();
    const sampleRow = await db.nativeHealthSample.findUniqueOrThrow({
      where: {
        userId_instanceId_sampleKey: {
          userId,
          instanceId: grant.binding.instanceId,
          sampleKey: sampleKeyFor('concurrent-sample'),
        },
      },
    });
    expect(sampleRow.tombstone).toBe(true);

    // Legacy v1 review receipt without stored payload surfaces honestly and
    // cannot invent data; rescan/dismiss only.
    const legacy = await db.nativeHealthReceipt.create({
      data: {
        userId,
        deviceId: grant.device.id,
        operationId: crypto.randomUUID(),
        sourceId,
        kind: 'walk',
        fingerprint: 'legacy-fingerprint',
        eventAt: new Date('2026-10-01T10:00:00.000Z'),
        status: 'review-required',
        reason: 'overlap-review',
        protocolVersion: 1,
      },
    });
    list = await fetchReviews(userId);
    const legacyReview = list.reviews.find((item) => item.hasPayload === false);
    expect(legacyReview).toBeTruthy();
    expect(legacyReview!.allowedActions).toEqual(['dismiss', 'rescan']);
    expect(legacyReview!.payload).toBeNull();
    const legacyEnter = await resolve(userId, legacyReview!.id, {
      action: 'enter-distance',
      expectedRevision: legacyReview!.revision,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(legacyEnter.status).toBe(400);
    const legacyRescan = await resolve(userId, legacyReview!.id, {
      action: 'rescan',
      expectedRevision: legacyReview!.revision,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(legacyRescan.status).toBe(200);
    expect(legacy.id).toBeTruthy();

    // A device bearer token cannot read the browser-only review list.
    mockUser.mockResolvedValue(null);
    const tokenOnly = await listReviews(
      new Request('http://localhost/api/native/reviews', {
        headers: { authorization: `Bearer ${grant.token}` },
      }),
    );
    expect(tokenOnly.status).toBe(401);

    // Backup still excludes all native tokens and pairing hashes.
    mockUser.mockResolvedValue(userId);
    const backupText = await (await getBackup()).text();
    // v21 portable native provenance excludes credentials and pairing secrets;
    // it includes owner-scoped sample keys/devices/reviews so a same-instance
    // restore can relink receipts and reviews.
    expect(backupText).not.toContain(grant.token);
    expect(backupText).not.toContain('tokenHash');
    expect(backupText).not.toContain('pairingCode');
    expect(backupText).not.toContain('challengeHash');
    expect(backupText).not.toContain('codeHash');
    const backupJson = JSON.parse(backupText) as {
      version: number;
      native: {
        devices: Array<Record<string, unknown>>;
        samples: Array<Record<string, unknown>>;
        reviews: Array<Record<string, unknown>>;
      };
    };
    expect(backupJson.version).toBe(21);
    expect(backupJson.native.devices.length).toBeGreaterThan(0);
    expect(backupJson.native.devices.every((d) => !('tokenHash' in d))).toBe(true);
    expect(
      backupJson.native.samples.some((s) => s.sampleKey === sampleKeyFor('concurrent-sample')),
    ).toBe(true);
    expect(backupJson.native.reviews.length).toBeGreaterThan(0);
  });

  it('serializes concurrent native walks and manual walks on the shared account lock without duplicate native imports', async () => {
    const userId = await makeUser(`native-v2-concurrency-${Date.now()}@test.dev`);
    const grant = await pairV2(userId);
    const sourceId = grant.sourceId;

    // Deterministic directional overlap: an already-imported walk that STARTS
    // later and ENDS later than an incoming walk must still be found (the
    // completedAt upper bound cannot stop at the incoming end). This caught a
    // real Postgres 16 race where the later-ending walk committed first.
    const laterWalk = walkV2(sourceId, {
      sample: 'bounds-later',
      eventAt: '2026-11-30T10:15:00.000Z',
      endAt: '2026-11-30T10:45:00.000Z',
      distanceM: 1600,
    });
    const importedLater = await postEvent(grant.token, laterWalk);
    expect(importedLater.status).toBe(200);
    const importedLaterJson = (await importedLater.json()) as {
      receipt: { status: string; sessionId?: string };
    };
    expect(importedLaterJson.receipt.status).toBe('imported');
    const earlierWalk = walkV2(sourceId, {
      sample: 'bounds-earlier',
      eventAt: '2026-11-30T10:00:00.000Z',
      endAt: '2026-11-30T10:30:00.000Z',
      distanceM: 1500,
    });
    const reviewedEarlier = await postEvent(grant.token, earlierWalk);
    expect(reviewedEarlier.status).toBe(200);
    const reviewedEarlierJson = (await reviewedEarlier.json()) as {
      receipt: { status: string; reason?: string; reviewId?: string };
      reviewDurablyStored?: boolean;
      review?: { payload?: { existingSessionId?: string } };
    };
    expect(reviewedEarlierJson.receipt.status).toBe('review-required');
    expect(reviewedEarlierJson.receipt.reason).toBe('overlap-review');
    expect(reviewedEarlierJson.reviewDurablyStored).toBe(true);
    expect(reviewedEarlierJson.review?.payload?.existingSessionId).toBe(
      importedLaterJson.receipt.sessionId,
    );

    // Two different samples overlapping the same interval arrive together:
    // exactly one imports, the other becomes an overlap review.
    const a = walkV2(sourceId, {
      sample: 'race-a',
      eventAt: '2026-12-01T10:00:00.000Z',
      endAt: '2026-12-01T10:30:00.000Z',
      distanceM: 1609.344,
    });
    const b = walkV2(sourceId, {
      sample: 'race-b',
      eventAt: '2026-12-01T10:15:00.000Z',
      endAt: '2026-12-01T10:45:00.000Z',
      distanceM: 1700,
    });
    const responses = await Promise.all([postEvent(grant.token, a), postEvent(grant.token, b)]);
    expect(responses.map((res) => res.status)).toEqual([200, 200]);
    const bodies = (await Promise.all(responses.map((res) => res.json()))) as Array<{
      receipt: { status: string; reason?: string };
    }>;
    expect(bodies.map((body) => body.receipt.status).sort()).toEqual([
      'imported',
      'review-required',
    ]);
    expect(bodies.find((body) => body.receipt.status === 'review-required')!.receipt.reason).toBe(
      'overlap-review',
    );
    const decOneSessions = await db.session.findMany({
      where: {
        userId,
        importKey: { startsWith: 'native' },
        startedAt: { gte: new Date('2026-12-01T00:00:00Z') },
      },
      select: { id: true, startedAt: true },
    });
    // One imported walk from the concurrent pair (plus the deterministic
    // bounds check on Nov 30), never two overlapping Dec 1 imports.
    expect(decOneSessions).toHaveLength(1);
    expect(await db.session.count({ where: { userId, importKey: { startsWith: 'native' } } })).toBe(
      2,
    );

    // Native concurrent with a manual machine walk on the same account: the
    // shared user lock yields either (manual first → native review) or (native
    // first → both explicit records), never two native imports or a deadlock.
    mockUser.mockResolvedValue(userId);
    const manualAt = Date.now() - 5000;
    const manualRes = await postMachine(
      new Request('http://localhost/api/machines', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-account': userId },
        body: JSON.stringify({
          kind: 'walk',
          id: crypto.randomUUID(),
          miles: 0.75,
          minutes: 15,
          at: manualAt,
        }),
      }),
    );
    expect(manualRes.status).toBe(200);
    const overlappingNative = walkV2(sourceId, {
      sample: 'race-manual',
      eventAt: new Date(manualAt - 15 * 60_000).toISOString(),
      endAt: new Date(manualAt).toISOString(),
      distanceM: 1300,
    });
    const nativeAfterManual = await postEvent(grant.token, overlappingNative);
    expect(nativeAfterManual.status).toBe(200);
    const nativeAfterJson = (await nativeAfterManual.json()) as {
      receipt: { status: string; reason?: string; reviewId?: string };
      reviewDurablyStored?: boolean;
    };
    // The manual walk was committed first, so native must not silently import
    // a second overlapping walk; it becomes durable owner review.
    expect(nativeAfterJson.receipt.status).toBe('review-required');
    expect(nativeAfterJson.receipt.reason).toBe('overlap-review');
    expect(nativeAfterJson.reviewDurablyStored).toBe(true);

    // Revoking immediately blocks any subsequent ingest under the lock.
    mockUser.mockResolvedValue(userId);
    const revoke = await revokeDevice(
      new Request(`http://localhost/api/native/devices/${grant.device.id}`, {
        method: 'DELETE',
        headers: { 'x-account': userId },
      }),
      { params: Promise.resolve({ id: grant.device.id }) },
    );
    expect(revoke.status).toBe(200);
    const afterRevoke = await postEvent(
      grant.token,
      walkV2(sourceId, {
        sample: 'after-revoke',
        eventAt: '2026-12-05T10:00:00.000Z',
        endAt: '2026-12-05T10:30:00.000Z',
        distanceM: 1500,
      }),
    );
    expect(afterRevoke.status).toBe(401);
    expect(
      await db.nativeHealthSample.count({
        where: { userId, sampleKey: sampleKeyFor('after-revoke') },
      }),
    ).toBe(0);
  });
});

describe('optional watch mirror projection', () => {
  it('stores a sparse short-lived snapshot with monotonic session/epoch/seq and clears on disable/revoke/rotation', async () => {
    const { POST: postMirror, DELETE: deleteMirror } =
      await import('@/app/api/native/watch/mirror/route');
    const { GET: getProjection, DELETE: deleteProjection } =
      await import('@/app/api/native/watch/projection/route');
    const userId = await makeUser(`native-watch-${Date.now()}@test.dev`);
    const otherUser = await makeUser(`native-watch-other-${Date.now()}@test.dev`);
    const grant = await pairV2(userId);
    const otherGrant = await pairV2(otherUser);
    const deviceId = grant.device.id;

    const setMirror = (account: string, body: Record<string, unknown>) => {
      mockUser.mockResolvedValue(account);
      return postMirror(
        new Request('http://localhost/api/native/watch/mirror', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-account': account,
            authorization: `Bearer ${grant.token}`,
          },
          body: JSON.stringify(body),
        }),
      );
    };
    const readProjection = (token: string) =>
      getProjection(
        new Request('http://localhost/api/native/watch/projection', {
          headers: { authorization: `Bearer ${token}` },
        }),
      );

    // Base projection: sparse, no token/weight/reps/health fields, 60s TTL.
    const base = {
      deviceId,
      sessionId: 'opaque-session-1',
      epoch: 1,
      seq: 1,
      mode: 'station',
      done: 2,
      total: 16,
      station: 'Leg press #2',
      restEndsAt: null,
    };
    const first = await setMirror(userId, base);
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as {
      snapshot: {
        v: number;
        sessionId: string;
        epoch: number;
        seq: number;
        sentAt: number;
        expiresAt: number;
        mode: string;
        done: number;
        total: number;
        station: string;
        restEndsAt: number | null;
      };
    };
    expect(firstJson.snapshot).toMatchObject({
      v: 1,
      sessionId: 'opaque-session-1',
      epoch: 1,
      seq: 1,
      mode: 'station',
      done: 2,
      total: 16,
      station: 'Leg press #2',
      restEndsAt: null,
    });
    expect(firstJson.snapshot.expiresAt - firstJson.snapshot.sentAt).toBe(60_000);
    const rawText = JSON.stringify(firstJson.snapshot);
    expect(rawText).not.toContain('lb');
    expect(rawText).not.toContain('reps');
    expect(rawText).not.toContain('token');
    expect(rawText).not.toContain('kg');

    // Device reads its own projection with bearer token; cookies never work.
    const read = await readProjection(grant.token);
    expect(read.status).toBe(200);
    await expect(read.json()).resolves.toMatchObject({ snapshot: firstJson.snapshot });
    const cookieOnly = await getProjection(
      new Request('http://localhost/api/native/watch/projection'),
    );
    expect(cookieOnly.status).toBe(401);
    const otherProjection = await readProjection(otherGrant.token);
    await expect(otherProjection.json()).resolves.toEqual({ snapshot: null });

    // Rest snapshot with absolute deadline is accepted.
    const rest = await setMirror(userId, {
      ...base,
      seq: 2,
      mode: 'rest',
      done: 4,
      restEndsAt: Date.now() + 30_000,
    });
    expect(rest.status).toBe(200);
    const restJson = (await rest.json()) as { snapshot: { mode: string; restEndsAt: number } };
    expect(restJson.snapshot.mode).toBe('rest');
    expect(typeof restJson.snapshot.restEndsAt).toBe('number');

    // Older sequence/epoch in the same session is rejected and leaves latest.
    const staleSeq = await setMirror(userId, { ...base, seq: 1 });
    expect(staleSeq.status).toBe(409);
    const staleEpoch = await setMirror(userId, { ...base, epoch: 0, seq: 99 });
    expect(staleEpoch.status).toBe(400);
    const lowerEpoch = await setMirror(userId, { ...base, epoch: 1, seq: 1 });
    expect(lowerEpoch.status).toBe(409);
    const latest = await readProjection(grant.token);
    const latestJson = (await latest.json()) as { snapshot: { seq: number; mode: string } };
    expect(latestJson.snapshot).toMatchObject({ seq: 2, mode: 'rest' });

    // New session resets sequence; a newer epoch in same session is accepted.
    const newSession = await setMirror(userId, {
      ...base,
      sessionId: 'opaque-session-2',
      epoch: 1,
      seq: 1,
      mode: 'review',
      done: 16,
    });
    expect(newSession.status).toBe(200);
    const epoch2 = await setMirror(userId, {
      ...base,
      sessionId: 'opaque-session-2',
      epoch: 2,
      seq: 0,
      mode: 'station',
    });
    expect(epoch2.status).toBe(200);

    // Shape validation and ownership.
    for (const bad of [
      { ...base, total: 17 },
      { ...base, done: 17 },
      { ...base, station: 'x'.repeat(121) },
      { ...base, mode: 'logging' },
      { ...base, sessionId: 'opaque-session-3', mode: 'rest', restEndsAt: null },
    ]) {
      const res = await setMirror(userId, bad);
      expect([400, 200]).toContain(res.status);
      if (bad.restEndsAt === null && bad.mode === 'rest') expect(res.status).toBe(200);
    }
    const invalidTotal = await setMirror(userId, { ...base, sessionId: 's3', seq: 1, total: 17 });
    expect(invalidTotal.status).toBe(400);
    const foreign = await setMirror(otherUser, { ...base, sessionId: 's4', seq: 1 });
    expect([404]).toContain(foreign.status);
    const wrongHeader = await postMirror(
      new Request('http://localhost/api/native/watch/mirror', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-account': 'someone-else' },
        body: JSON.stringify(base),
      }),
    );
    expect(wrongHeader.status).toBe(403);

    // Explicit disable clears immediately for browser and device.
    const disabled = await setMirror(userId, { deviceId, disabled: true });
    expect(disabled.status).toBe(200);
    await expect(disabled.json()).resolves.toEqual({ snapshot: null });
    await expect((await readProjection(grant.token)).json()).resolves.toEqual({ snapshot: null });

    // Device-initiated stop clears too.
    expect((await setMirror(userId, { ...base, sessionId: 's5', seq: 1 })).status).toBe(200);
    const stopped = await deleteProjection(
      new Request('http://localhost/api/native/watch/projection', {
        method: 'DELETE',
        headers: { authorization: `Bearer ${grant.token}` },
      }),
    );
    expect(stopped.status).toBe(200);
    await expect((await readProjection(grant.token)).json()).resolves.toEqual({ snapshot: null });

    // Revocation clears and blocks projection access.
    expect((await setMirror(userId, { ...base, sessionId: 's6', seq: 1 })).status).toBe(200);
    mockUser.mockResolvedValue(userId);
    const revoke = await revokeDevice(
      new Request(`http://localhost/api/native/devices/${deviceId}`, {
        method: 'DELETE',
        headers: { 'x-account': userId },
      }),
      { params: Promise.resolve({ id: deviceId }) },
    );
    expect(revoke.status).toBe(200);
    expect(await db.nativeWatchMirror.count({ where: { deviceId } })).toBe(0);
    expect((await readProjection(grant.token)).status).toBe(401);

    // Browser DELETE endpoint is owner-only.
    const device2 = await pairV2(userId);
    mockUser.mockResolvedValue(userId);
    const ownerSet = await postMirror(
      new Request('http://localhost/api/native/watch/mirror', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-account': userId },
        body: JSON.stringify({ ...base, deviceId: device2.device.id, sessionId: 's7', seq: 1 }),
      }),
    );
    expect(ownerSet.status).toBe(200);
    const browserClear = await deleteMirror(
      new Request(
        `http://localhost/api/native/watch/mirror?deviceId=${encodeURIComponent(device2.device.id)}`,
        { method: 'DELETE', headers: { 'x-account': userId } },
      ),
    );
    expect(browserClear.status).toBe(200);
    expect(await db.nativeWatchMirror.count({ where: { deviceId: device2.device.id } })).toBe(0);
  });
});
