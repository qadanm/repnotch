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
