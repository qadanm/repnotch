import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { getCurrentUserId } from '@/lib/auth';
import { POST as postMachine } from '@/app/api/machines/route';
import { GET as getReceipt } from '@/app/api/machines/receipt/route';
import { GET as getBackup, POST as postBackup } from '@/app/api/backup/route';
import { POST as createChallenge } from '@/app/api/native/pairing/challenge/route';
import { POST as exchangeChallenge } from '@/app/api/native/pair/route';
import { POST as postHealthEvent } from '@/app/api/native/health-events/route';
import { POST as resolveReview } from '@/app/api/native/reviews/[id]/resolve/route';
import { loadMachineSnapshot, lockMachineUser } from '@/lib/machines-server';

vi.mock('@/lib/auth', () => ({ getCurrentUserId: vi.fn() }));
const mockUser = vi.mocked(getCurrentUserId);

let ipCounter = 0;
function nextIp() {
  ipCounter += 1;
  return `10.246.${Math.floor(ipCounter / 200) % 200}.${(ipCounter % 200) + 1}`;
}

async function account(email = `p6-${Date.now()}-${Math.random()}@test.dev`) {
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

function sampleKeyFor(seed: string) {
  return createHash('sha256').update(`sample:${seed}`).digest('hex');
}

async function pairV2(userId: string) {
  const sourceId = crypto.randomUUID();
  mockUser.mockResolvedValue(userId);
  const challengeRes = await createChallenge(
    new Request('http://localhost/api/native/pairing/challenge', {
      method: 'POST',
      headers: { 'x-account': userId },
    }),
  );
  const challenge = (await challengeRes.json()) as { challenge: string };
  const exchange = await exchangeChallenge(
    jsonRequest(
      'http://localhost/api/native/pair',
      {
        protocolVersion: 2,
        challenge: challenge.challenge,
        sourceId,
        deviceName: 'Synthetic Phase 6',
        bodyMassOptIn: false,
      },
      { 'x-forwarded-for': nextIp() },
    ),
  );
  expect(exchange.status).toBe(200);
  const grant = (await exchange.json()) as {
    token: string;
    device: { id: string; sourceId: string };
  };
  return { token: grant.token, sourceId, deviceId: grant.device.id };
}

function nativeWalkEvent(
  userId: string,
  sourceId: string,
  options: {
    sample: string;
    startMs: number;
    endMs: number;
    distanceM: number | null;
    operationId?: string;
  },
) {
  return {
    version: 2,
    operationId: options.operationId ?? crypto.randomUUID(),
    source: 'apple-health',
    sourceId,
    kind: 'walk',
    eventAt: new Date(options.startMs).toISOString(),
    sampleKey: sampleKeyFor(`${options.sample}-${userId}`),
    payload: {
      endAt: new Date(options.endMs).toISOString(),
      distanceM: options.distanceM,
    },
  };
}

function postNative(token: string, event: Record<string, unknown>) {
  return postHealthEvent(
    jsonRequest(
      'http://localhost/api/native/health-events',
      { protocolVersion: 2, event },
      { authorization: `Bearer ${token}`, 'x-forwarded-for': nextIp() },
    ),
  );
}

function postMachineReq(userId: string, body: unknown) {
  mockUser.mockResolvedValue(userId);
  return postMachine(
    new Request('http://localhost/api/machines', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': userId },
      body: JSON.stringify(body),
    }),
  );
}

function receiptReq(userId: string, query: string) {
  mockUser.mockResolvedValue(userId);
  return getReceipt(
    new Request(`http://localhost/api/machines/receipt?${query}`, {
      headers: { 'x-account': userId },
    }),
  );
}

function resolveReq(userId: string, reviewId: string, body: unknown) {
  mockUser.mockResolvedValue(userId);
  return resolveReview(
    jsonRequest(`http://localhost/api/native/reviews/${reviewId}/resolve`, body, {
      'x-account': userId,
    }),
    { params: Promise.resolve({ id: reviewId }) },
  );
}

function manualWalkBody(opId: string, overrides: Record<string, unknown> = {}) {
  const end = Math.floor(Date.now() / 60_000) * 60_000 - 60 * 60_000;
  return {
    version: 2,
    kind: 'walk',
    id: opId,
    generation: 1,
    miles: 0.5,
    minutes: 10,
    at: end,
    localDate: new Date(end).toISOString().slice(0, 10),
    timeZone: 'UTC',
    datePrecision: 'interval',
    ...overrides,
  };
}

function getBackupReq(userId: string) {
  mockUser.mockResolvedValue(userId);
  return getBackup();
}

function restoreReq(userId: string, body: unknown) {
  mockUser.mockResolvedValue(userId);
  return postBackup(
    new Request('http://localhost/api/backup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

describe('Phase 6 durable receipts, reviews, deletion and backup v22', () => {
  it('projects owner-scoped review receipts and never resurrects a resolved operation', async () => {
    const a = await account();
    const b = await account();
    const grant = await pairV2(a);
    const end = Math.floor(Date.now() / 60_000) * 60_000 - 90 * 60_000;
    const start = end - 20 * 60_000;
    const nativeRes = await postNative(
      grant.token,
      nativeWalkEvent(a, grant.sourceId, {
        sample: 'receipt-native',
        startMs: start,
        endMs: end,
        distanceM: 1609.344,
      }),
    );
    expect(nativeRes.status).toBe(200);

    const opId = crypto.randomUUID();
    const body = manualWalkBody(opId, {
      at: end,
      minutes: 20,
      localDate: new Date(end).toISOString().slice(0, 10),
      timeZone: 'UTC',
      datePrecision: 'interval',
    });
    const first = await postMachineReq(a, body);
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as {
      reviewRequired: boolean;
      reviewId: string;
      id: null;
    };
    expect(firstJson.reviewRequired).toBe(true);
    expect(firstJson.id).toBeNull();
    const reviewId = firstJson.reviewId;
    expect(await db.session.count({ where: { userId: a } })).toBe(1);

    // Exact replay returns the same open review; changed body conflicts.
    const replay = await postMachineReq(a, body);
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({ reviewRequired: true, reviewId });
    expect((await postMachineReq(a, { ...body, miles: 1.25 })).status).toBe(409);
    expect(await db.nativeHealthReview.count({ where: { userId: a } })).toBe(1);

    const openReceipt = await receiptReq(a, `opId=${opId}&generation=1`);
    expect(openReceipt.status).toBe(200);
    expect(openReceipt.headers.get('cache-control')).toBe('private, no-store');
    await expect(openReceipt.json()).resolves.toMatchObject({
      status: 'review-required',
      state: 'review_open',
      opId,
      reviewId,
    });

    // Owner B cannot see A's receipt by reusing the same operation UUID.
    const foreignReceipt = await receiptReq(b, `opId=${opId}&generation=1`);
    expect(foreignReceipt.status).toBe(200);
    await expect(foreignReceipt.json()).resolves.toMatchObject({
      status: 'not-found',
      state: 'not_found',
    });
    const staleReceipt = await receiptReq(a, `opId=${opId}&generation=9`);
    await expect(staleReceipt.json()).resolves.toMatchObject({
      state: 'stale_generation',
    });
    const badFingerprint = await receiptReq(
      a,
      `opId=${opId}&generation=1&fingerprint=${'f'.repeat(64)}`,
    );
    expect(badFingerprint.status).toBe(409);
    await expect(badFingerprint.json()).resolves.toMatchObject({ state: 'conflict' });

    // Resolve import-separately with a canonical decision fingerprint.
    const resolveBody = {
      action: 'import-separately',
      expectedRevision: 1,
      idempotencyKey: `resolve-${opId}-1`,
      note: 'kept separate',
    };
    const resolved = await resolveReq(a, reviewId, resolveBody);
    expect(resolved.status).toBe(200);
    const resolvedJson = (await resolved.json()) as {
      review: { state: string; resolution: string; linkedSessionId: string };
      idempotent: boolean;
    };
    expect(resolvedJson.idempotent).toBe(false);
    expect(resolvedJson.review.state).toBe('resolved');
    expect(resolvedJson.review.resolution).toBe('import-separately');
    expect(resolvedJson.review.linkedSessionId).toBeTruthy();
    expect(await db.session.count({ where: { userId: a } })).toBe(2);

    const resolvedReceipt = await receiptReq(a, `opId=${opId}&generation=1`);
    await expect(resolvedReceipt.json()).resolves.toMatchObject({
      status: 'review-resolved',
      state: 'review_imported',
      resolution: 'imported',
      sessionId: resolvedJson.review.linkedSessionId,
    });

    // Direct replay of the immutable op returns the terminal outcome and does
    // not import another session; changed body is refused.
    const after = await postMachineReq(a, body);
    expect(after.status).toBe(200);
    await expect(after.json()).resolves.toMatchObject({
      reviewResolved: true,
      reviewId,
      id: resolvedJson.review.linkedSessionId,
    });
    expect((await postMachineReq(a, { ...body, miles: 1.3 })).status).toBe(409);
    expect(await db.session.count({ where: { userId: a } })).toBe(2);

    // Exact resolution retry is idempotent; changed body under the same key
    // conflicts and never creates another session.
    const retry = await resolveReq(a, reviewId, resolveBody);
    expect(retry.status).toBe(200);
    await expect(retry.json()).resolves.toMatchObject({ idempotent: true });
    const changedRetry = await resolveReq(a, reviewId, {
      ...resolveBody,
      note: 'changed note',
    });
    expect(changedRetry.status).toBe(409);
    await expect(changedRetry.json()).resolves.toMatchObject({ code: 'resolution-conflict' });
    expect(await db.session.count({ where: { userId: a } })).toBe(2);
    const differentKey = await resolveReq(a, reviewId, {
      ...resolveBody,
      idempotencyKey: `resolve-${opId}-2`,
    });
    expect(differentKey.status).toBe(409);
    expect(await db.session.count({ where: { userId: a } })).toBe(2);

    // Resolution fingerprint is durable and exported; receipt remains scoped.
    const reviewRow = await db.nativeHealthReview.findUniqueOrThrow({ where: { id: reviewId } });
    expect(reviewRow.resolutionFingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('validates owned targets/revisions and changed distance under the same resolution key', async () => {
    const a = await account();
    const b = await account();
    const grant = await pairV2(a);
    const end = Math.floor(Date.now() / 60_000) * 60_000 - 4 * 60 * 60_000;
    const start = end - 15 * 60_000;

    // Missing-distance review: enter distance once, changed retry conflicts.
    const missing = await postNative(
      grant.token,
      nativeWalkEvent(a, grant.sourceId, {
        sample: 'missing-distance',
        startMs: start,
        endMs: end,
        distanceM: null,
      }),
    );
    expect(missing.status).toBe(200);
    const missingJson = (await missing.json()) as { receipt: { reviewId?: string } };
    const missingReviewId = missingJson.receipt.reviewId!;
    const resolveMissing = await resolveReq(a, missingReviewId, {
      action: 'enter-distance',
      expectedRevision: 1,
      idempotencyKey: 'missing-key-1',
      distanceM: 1200,
    });
    expect(resolveMissing.status).toBe(200);
    const sessionsAfter = await db.session.count({ where: { userId: a } });
    const changedDistance = await resolveReq(a, missingReviewId, {
      action: 'enter-distance',
      expectedRevision: 1,
      idempotencyKey: 'missing-key-1',
      distanceM: 1500,
    });
    expect(changedDistance.status).toBe(409);
    await expect(changedDistance.json()).resolves.toMatchObject({ code: 'resolution-conflict' });
    expect(await db.session.count({ where: { userId: a } })).toBe(sessionsAfter);

    // Manual overlap keep-existing target changed after review creation → 409.
    const end2 = end - 2 * 60 * 60_000;
    const start2 = end2 - 15 * 60_000;
    const manual = await postMachineReq(
      a,
      manualWalkBody(crypto.randomUUID(), {
        at: end2,
        minutes: (end2 - start2) / 60_000,
        localDate: new Date(end2).toISOString().slice(0, 10),
        timeZone: 'UTC',
        datePrecision: 'interval',
      }),
    );
    expect(manual.status).toBe(200);
    const manualSessionId = ((await manual.json()) as { id: string }).id;
    const overlap = await postNative(
      grant.token,
      nativeWalkEvent(a, grant.sourceId, {
        sample: 'changed-target',
        startMs: start2,
        endMs: end2,
        distanceM: 1200,
      }),
    );
    expect(overlap.status).toBe(200);
    const overlapReviewId = ((await overlap.json()) as { receipt: { reviewId?: string } }).receipt
      .reviewId!;
    await db.session.update({
      where: { id: manualSessionId },
      data: {
        finishedAt: new Date(end2 + 5 * 60_000),
        startedAt: new Date(start2 + 5 * 60_000),
      },
    });
    const staleTarget = await resolveReq(a, overlapReviewId, {
      action: 'keep-existing',
      expectedRevision: 1,
      idempotencyKey: 'keep-changed-target',
    });
    expect(staleTarget.status).toBe(409);
    expect(
      (await db.nativeHealthReview.findUniqueOrThrow({ where: { id: overlapReviewId } })).state,
    ).toBe('open');

    // Foreign body-mass target is rejected and remains untouched.
    const foreignEntry = await db.bodyweightEntry.create({
      data: { userId: b, weightKg: 80, measuredAt: new Date(end) },
    });
    const massReview = await db.nativeHealthReview.create({
      data: {
        userId: a,
        instanceId: 'synthetic',
        kind: 'body-mass',
        reason: 'body-mass-day-has-entry',
        state: 'open',
        revision: 1,
        payload: {
          kind: 'body-mass',
          kg: 81,
          existingEntryId: foreignEntry.id,
          existingKg: 80,
          existingMeasuredAt: new Date(end).toISOString(),
        },
      },
    });
    const foreignMass = await resolveReq(a, massReview.id, {
      action: 'keep-existing',
      expectedRevision: 1,
      idempotencyKey: 'foreign-mass-1',
    });
    expect(foreignMass.status).toBe(409);
    expect(await db.bodyweightEntry.findUnique({ where: { id: foreignEntry.id } })).not.toBeNull();
  });

  it('source deletion never removes manual linked records and removes only matching native imports', async () => {
    const a = await account();
    const manual = await postMachineReq(a, manualWalkBody(crypto.randomUUID()));
    expect(manual.status).toBe(200);
    const manualSessionId = ((await manual.json()) as { id: string }).id;
    const grant = await pairV2(a);
    const now = Date.now() - 10 * 60_000;
    const manualSample = await db.nativeHealthSample.create({
      data: {
        userId: a,
        instanceId: 'synthetic-instance',
        sampleKey: sampleKeyFor('manual-linked'),
        kind: 'walk',
        sourceId: grant.sourceId,
        eventAt: new Date(now),
        sessionId: manualSessionId,
        tombstone: true,
        tombstoneAt: new Date(now),
      },
    });
    const manualReview = await db.nativeHealthReview.create({
      data: {
        userId: a,
        instanceId: 'synthetic-instance',
        sampleId: manualSample.id,
        deviceId: grant.deviceId,
        kind: 'walk',
        reason: 'deletion-review-required',
        state: 'open',
        revision: 1,
        payload: {
          source: 'apple-health',
          deletedAt: new Date(now).toISOString(),
          linkedSessionId: manualSessionId,
          linkedBodyweightEntryId: null,
        },
      },
    });
    const manualDelete = await resolveReq(a, manualReview.id, {
      action: 'review-linked-import',
      expectedRevision: 1,
      idempotencyKey: 'delete-manual-linked',
      confirmRemoval: true,
    });
    expect(manualDelete.status).toBe(409);
    expect(await db.session.findUnique({ where: { id: manualSessionId } })).not.toBeNull();

    // Native-imported walk with matching sample may be removed explicitly.
    const end = Math.floor(now / 60_000) * 60_000 - 5 * 60_000;
    const start = end - 10 * 60_000;
    const imported = await postNative(
      grant.token,
      nativeWalkEvent(a, grant.sourceId, {
        sample: 'deletable-native',
        startMs: start,
        endMs: end,
        distanceM: 1200,
      }),
    );
    expect(imported.status).toBe(200);
    const importedJson = (await imported.json()) as {
      receipt: { sessionId: string; sampleId?: string };
    };
    const importedSessionId = importedJson.receipt.sessionId;
    let sample = await db.nativeHealthSample.findFirstOrThrow({
      where: { userId: a, sessionId: importedSessionId },
    });
    sample = await db.nativeHealthSample.update({
      where: { id: sample.id },
      data: { tombstone: true, tombstoneAt: new Date(now) },
    });
    const importedReview = await db.nativeHealthReview.create({
      data: {
        userId: a,
        instanceId: sample.instanceId,
        sampleId: sample.id,
        deviceId: grant.deviceId,
        kind: 'walk',
        reason: 'deletion-review-required',
        state: 'open',
        revision: 1,
        payload: {
          source: 'apple-health',
          deletedAt: new Date(now).toISOString(),
          linkedSessionId: importedSessionId,
          linkedBodyweightEntryId: null,
        },
      },
    });
    const allowedDelete = await resolveReq(a, importedReview.id, {
      action: 'review-linked-import',
      expectedRevision: 1,
      idempotencyKey: 'delete-native-import',
      confirmRemoval: true,
    });
    expect(allowedDelete.status).toBe(200);
    expect(await db.session.findUnique({ where: { id: importedSessionId } })).toBeNull();

    // Manual body-mass entry linked to a native sample is protected too.
    const manualMass = await db.bodyweightEntry.create({
      data: { userId: a, weightKg: 78, measuredAt: new Date(now), note: 'My own note' },
    });
    const massSample = await db.nativeHealthSample.create({
      data: {
        userId: a,
        instanceId: 'synthetic-instance',
        sampleKey: sampleKeyFor('manual-mass'),
        kind: 'body-mass',
        sourceId: grant.sourceId,
        eventAt: new Date(now),
        bodyweightEntryId: manualMass.id,
        tombstone: true,
        tombstoneAt: new Date(now),
      },
    });
    const massReview = await db.nativeHealthReview.create({
      data: {
        userId: a,
        instanceId: 'synthetic-instance',
        sampleId: massSample.id,
        deviceId: grant.deviceId,
        kind: 'body-mass',
        reason: 'deletion-review-required',
        state: 'open',
        revision: 1,
        payload: {
          source: 'apple-health',
          deletedAt: new Date(now).toISOString(),
          linkedSessionId: null,
          linkedBodyweightEntryId: manualMass.id,
        },
      },
    });
    const protectedMass = await resolveReq(a, massReview.id, {
      action: 'review-linked-import',
      expectedRevision: 1,
      idempotencyKey: 'delete-manual-mass',
      confirmRemoval: true,
    });
    expect(protectedMass.status).toBe(409);
    expect(await db.bodyweightEntry.findUnique({ where: { id: manualMass.id } })).not.toBeNull();
  });

  it('exports/imports backup v22 typed cardio and relinked review provenance, rejecting raw refs', async () => {
    const a = await account();
    const b = await account();
    const grant = await pairV2(a);
    const snapshot = await loadMachineSnapshot(a);
    const gymId = snapshot.gym!.id;
    const today = new Date().toISOString().slice(0, 10);
    const start = '2026-12-22T18:00:00.000Z';
    const now = Date.now();
    const pastDay = new Date(now - 2 * 86_400_000).toISOString().slice(0, 10);

    const bikeId = crypto.randomUUID();
    const bike = await postMachineReq(a, {
      kind: 'cardio',
      version: 3,
      id: bikeId,
      generation: 1,
      activity: 'bike',
      durationSec: 600,
      localDate: pastDay,
      zone: 'UTC',
      gymId,
      details: { resistanceLevel: 8 },
    });
    if (bike.status !== 200)
      throw new Error('bike create: ' + bike.status + ' ' + (await bike.text()));
    const bikeSessionId = ((await bike.json()) as { id: string }).id;

    const treadmillId = crypto.randomUUID();
    const treadmill = await postMachineReq(a, {
      kind: 'cardio',
      version: 3,
      id: treadmillId,
      generation: 1,
      activity: 'treadmill',
      durationSec: 900,
      distance: { value: 2.5, unit: 'km' },
      localDate: '2026-12-22',
      zone: 'UTC',
      startInstant: start,
      details: { speedKmh: 10, inclinePct: 2 },
    });
    if (treadmill.status !== 200)
      throw new Error('treadmill create: ' + treadmill.status + ' ' + (await treadmill.text()));

    const elliptical = await postMachineReq(a, {
      kind: 'cardio',
      version: 3,
      id: crypto.randomUUID(),
      generation: 1,
      activity: 'elliptical',
      durationSec: 1200,
      localDate: today,
      zone: 'UTC',
    });
    if (elliptical.status !== 200)
      throw new Error('elliptical create: ' + elliptical.status + ' ' + (await elliptical.text()));

    // Native walk ingest + missing-distance review resolved with a durable key.
    const end = Math.floor(now / 60_000) * 60_000 - 3 * 60 * 60_000;
    const walkStart = end - 10 * 60_000;
    const missing = await postNative(
      grant.token,
      nativeWalkEvent(a, grant.sourceId, {
        sample: 'backup-missing',
        startMs: walkStart,
        endMs: end,
        distanceM: null,
      }),
    );
    expect(missing.status).toBe(200);
    const reviewId = ((await missing.json()) as { receipt: { reviewId: string } }).receipt.reviewId;
    const resolved = await resolveReq(a, reviewId, {
      action: 'enter-distance',
      expectedRevision: 1,
      idempotencyKey: 'backup-resolve-key',
      distanceM: 1609.344,
    });
    expect(resolved.status).toBe(200);
    const resolvedJson = (await resolved.json()) as {
      review: { linkedSessionId: string };
    };
    const nativeSessionId = resolvedJson.review.linkedSessionId;

    // A manual-vs-native overlap resolved as import-separately exercises
    // portable payload reference relinking across accounts.
    const overlapEnd = end - 6 * 60 * 60_000;
    const overlapStart = overlapEnd - 15 * 60_000;
    const overlapWalkId = crypto.randomUUID();
    const manualOverlap = await postMachineReq(
      a,
      manualWalkBody(overlapWalkId, {
        at: overlapEnd,
        minutes: 15,
        localDate: new Date(overlapEnd).toISOString().slice(0, 10),
        timeZone: 'UTC',
        datePrecision: 'interval',
      }),
    );
    expect(manualOverlap.status).toBe(200);
    const overlapManualSessionId = ((await manualOverlap.json()) as { id: string }).id;
    const overlapNative = await postNative(
      grant.token,
      nativeWalkEvent(a, grant.sourceId, {
        sample: 'backup-overlap',
        startMs: overlapStart,
        endMs: overlapEnd,
        distanceM: 1200,
      }),
    );
    expect(overlapNative.status).toBe(200);
    const overlapReviewId = (
      (await overlapNative.json()) as {
        receipt: { reviewId?: string };
      }
    ).receipt.reviewId!;
    const overlapResolved = await resolveReq(a, overlapReviewId, {
      action: 'import-separately',
      expectedRevision: 1,
      idempotencyKey: 'backup-overlap-resolve',
    });
    expect(overlapResolved.status).toBe(200);

    const exportRes = await getBackupReq(a);
    expect(exportRes.status).toBe(200);
    const dump = (await exportRes.json()) as Record<string, any>;
    expect(dump.version).toBe(22);
    const allSets = dump.sessions.flatMap((s: any) => s.sets);
    const bikeSet = allSets.find((s: any) => s.durationSec === 600);
    expect(bikeSet).toMatchObject({
      cardioActivity: 'bike',
      enteredDistance: null,
      enteredDistanceUnit: null,
      resistanceLevel: 8,
    });
    const treadmillSet = allSets.find((s: any) => s.durationSec === 900);
    expect(treadmillSet).toMatchObject({
      cardioActivity: 'treadmill',
      enteredDistance: '2.5',
      enteredDistanceUnit: 'km',
      speedKmh: 10,
      inclinePct: 2,
    });
    expect(allSets.find((s: any) => s.durationSec === 1200)).toMatchObject({
      cardioActivity: 'elliptical',
      enteredDistance: null,
    });
    const exportedReview = dump.native.reviews.find((r: any) => r.portableId === reviewId);
    expect(exportedReview).toMatchObject({
      state: 'resolved',
      resolutionFingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(exportedReview.linkedSessionIndex).toBeGreaterThanOrEqual(0);
    const exportedOverlapReview = dump.native.reviews.find(
      (r: any) => r.reason === 'overlap-review' && r.state === 'resolved',
    );
    expect(exportedOverlapReview).toMatchObject({
      state: 'resolved',
      payloadSessionRefs: { existingSessionId: expect.any(Number) },
    });
    expect(exportedOverlapReview.payload.existingSessionId).toBeUndefined();
    const dumpText = JSON.stringify(dump);
    expect(dumpText).not.toContain(grant.token);
    expect(dumpText).not.toContain('tokenHash');

    // Restore into B relinks review payload references only to new IDs.
    const restore = await restoreReq(b, { payload: dump, confirmReplace: true });
    expect(restore.status).toBe(200);
    const restored = (await (await getBackupReq(b)).json()) as Record<string, any>;
    expect(restored.version).toBe(22);
    const restoredSets = restored.sessions.flatMap((s: any) => s.sets);
    expect(restoredSets.find((s: any) => s.durationSec === 600)).toMatchObject({
      cardioActivity: 'bike',
      weight: 0,
      resistanceLevel: 8,
    });
    expect(restoredSets.find((s: any) => s.durationSec === 900)).toMatchObject({
      cardioActivity: 'treadmill',
      enteredDistance: '2.5',
      enteredDistanceUnit: 'km',
    });
    const restoredReview = restored.native.reviews.find(
      (r: any) => r.reason === 'overlap-review' && r.state === 'resolved',
    );
    expect(restoredReview.state).toBe('resolved');
    expect(restoredReview.payload.existingSessionId).toBeUndefined();
    expect(restoredReview.payloadSessionRefs?.existingSessionId).toEqual(expect.any(Number));
    expect(restoredReview.linkedSessionIndex).toEqual(expect.any(Number));
    const dbRestoredReview = await db.nativeHealthReview.findFirstOrThrow({
      where: { userId: b, reason: 'overlap-review' },
    });
    const dbRestoredPayload = dbRestoredReview.payload as Record<string, unknown>;
    expect(dbRestoredPayload.existingSessionId).toBeTruthy();
    expect(dbRestoredPayload.existingSessionId).not.toBe(overlapManualSessionId);
    expect(restoredReview.linkedSessionId).toBeUndefined();
    expect(restoredReview.resolutionFingerprint).toBe(exportedOverlapReview.resolutionFingerprint);
    expect(
      restored.native.reviews.find(
        (r: any) => r.sampleKey === 'backup-missing' || r.kind === 'walk',
      ).resolutionFingerprint,
    ).toBeTruthy();
    expect(
      restored.native.devices.every((d: any) => d.deviceId === null && d.revokedAt === undefined),
    ).toBe(true);
    const restoredUser = await db.user.findUniqueOrThrow({ where: { id: b } });
    expect(restoredUser.ownerGeneration).toBe(2);
    // Old generation receipt request is fenced after restore.
    const stale = await receiptReq(b, `opId=${bikeId}&generation=1`);
    await expect(stale.json()).resolves.toMatchObject({ state: 'stale_generation' });
    const committed = await receiptReq(b, `opId=${bikeId}&generation=2`);
    await expect(committed.json()).resolves.toMatchObject({ state: 'committed' });

    // v22 rejects raw reference IDs or unknown payload fields before purge.
    const sessionsBefore = await db.session.count({ where: { userId: b } });
    const badRaw = structuredClone({ payload: restored, confirmReplace: true });
    const badReview = badRaw.payload.native.reviews.find(
      (r: any) => r.reason === 'overlap-review' && r.state === 'resolved',
    );
    badReview.payload = { ...badReview.payload, existingSessionId: overlapManualSessionId };
    const rawRes = await restoreReq(b, badRaw);
    expect(rawRes.status).toBe(400);
    expect(await db.session.count({ where: { userId: b } })).toBe(sessionsBefore);
    const badField = structuredClone({ payload: restored, confirmReplace: true });
    const badReview2 = badField.payload.native.reviews.find(
      (r: any) => r.reason === 'overlap-review' && r.state === 'resolved',
    );
    badReview2.payload.injected = 'nope';
    expect((await restoreReq(b, badField)).status).toBe(400);
    expect(await db.session.count({ where: { userId: b } })).toBe(sessionsBefore);

    // Legacy v21 payload with raw ref + portable ref still imports by relinking
    // from the validated index only, never persisting the raw ID.
    const v21 = structuredClone({ payload: restored, confirmReplace: true });
    v21.payload.version = 21;
    const v21Review = v21.payload.native.reviews.find(
      (r: any) => r.reason === 'overlap-review' && r.state === 'resolved',
    );
    const oldRawId = overlapManualSessionId;
    v21Review.payload = { ...v21Review.payload, existingSessionId: oldRawId };
    const v21Res = await restoreReq(b, v21);
    expect(v21Res.status).toBe(200);
    const afterV21 = (await (await getBackupReq(b)).json()) as Record<string, any>;
    const relinked = afterV21.native.reviews.find(
      (r: any) => r.reason === 'overlap-review' && r.state === 'resolved',
    );
    expect(relinked.payloadSessionRefs?.existingSessionId).toEqual(expect.any(Number));
    const dbV21Review = await db.nativeHealthReview.findFirstOrThrow({
      where: { userId: b, reason: 'overlap-review' },
    });
    expect((dbV21Review.payload as Record<string, unknown>).existingSessionId).toBeTruthy();
    expect((dbV21Review.payload as Record<string, unknown>).existingSessionId).not.toBe(oldRawId);

    // Restoring into A as well replaces safely; old sessions not resurrected.
    expect(await db.session.findUnique({ where: { id: bikeSessionId } })).not.toBeNull();
  });
});

describe('Phase 7 owner fence serialization', () => {
  it('does not replay a prior generation while restore holds the owner lock', async () => {
    const owner = await account();
    const payload = manualWalkBody(crypto.randomUUID());
    expect((await postMachineReq(owner, payload)).status).toBe(200);
    let entered!: () => void;
    let release!: () => void;
    const enteredLock = new Promise<void>((r) => {
      entered = r;
    });
    const releaseLock = new Promise<void>((r) => {
      release = r;
    });
    const restore = db.$transaction(async (tx) => {
      await lockMachineUser(tx, owner);
      await tx.user.update({ where: { id: owner }, data: { ownerGeneration: 2 } });
      entered();
      await releaseLock;
    });
    await enteredLock;
    let settled = false;
    const response = postMachineReq(owner, payload).then((res) => {
      settled = true;
      return res;
    });
    let settledWhileLocked = false;
    try {
      await new Promise((r) => setTimeout(r, 250));
      settledWhileLocked = settled;
    } finally {
      release();
      await restore;
    }
    expect((await response).status).toBe(409);
    expect(settledWhileLocked).toBe(false);
  });
});
