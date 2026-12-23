import { describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { db } from '@/lib/db';
import { getCurrentUserId } from '@/lib/auth';
import { GET as getBackup, POST as postBackup } from '@/app/api/backup/route';
import { POST as postMachine } from '@/app/api/machines/route';
import { findForbiddenBackupKey } from '@/lib/backup-native';
import { getServerInstanceId } from '@/lib/native/pairing';

vi.mock('@/lib/auth', () => ({ getCurrentUserId: vi.fn() }));
const mockUser = vi.mocked(getCurrentUserId);

async function account(email = `backup-phase5-${Date.now()}-${Math.random()}@test.dev`) {
  const user = await db.user.create({ data: { email, passwordHash: 'fixture' } });
  mockUser.mockResolvedValue(user.id);
  return user.id;
}

function postMachineReq(user: string, body: unknown) {
  mockUser.mockResolvedValue(user);
  return postMachine(
    new Request('http://localhost/api/machines', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': user },
      body: JSON.stringify(body),
    }),
  );
}

async function exportDump(userId: string) {
  mockUser.mockResolvedValue(userId);
  const res = await getBackup();
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, any>;
}

function restore(userId: string, body: unknown) {
  mockUser.mockResolvedValue(userId);
  return postBackup(
    new Request('http://localhost/api/backup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

async function seedNativeFixture(userId: string) {
  const instanceId = await getServerInstanceId();
  const binding = `acct_${randomBytes(16).toString('hex')}`;
  await db.user.update({ where: { id: userId }, data: { nativeAccountBinding: binding } });

  const now = Date.now();
  const at = now - 4000;
  const liftRes = await postMachineReq(userId, {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [
      {
        station: 'leg-press',
        variant: 'standard',
        machineNumber: '',
        lb: 50,
        reps: 10,
        easy: false,
        at,
      },
      {
        station: 'leg-press',
        variant: 'standard',
        machineNumber: '',
        lb: 50,
        reps: 10,
        easy: false,
        at: at + 1000,
      },
    ],
  });
  expect(liftRes.status).toBe(200);
  const liftSessionId = ((await liftRes.json()) as { id: string }).id;

  const walkId = crypto.randomUUID();
  const walkRes = await postMachineReq(userId, {
    version: 2,
    kind: 'walk',
    id: walkId,
    generation: 1,
    miles: 1,
    minutes: 20,
    at: now - 10_000,
    localDate: new Date(now - 10_000).toISOString().slice(0, 10),
    timeZone: 'UTC',
    datePrecision: 'interval',
  });
  expect(walkRes.status).toBe(200);
  const walkSessionId = ((await walkRes.json()) as { id: string }).id;
  const walkSession = await db.session.findUniqueOrThrow({ where: { id: walkSessionId } });
  const bodyweight = await db.bodyweightEntry.create({
    data: { userId, weightKg: 82.5, measuredAt: new Date(now - 86_400_000), note: 'Synthetic' },
  });

  const deviceTokenHash = randomBytes(32).toString('hex');
  const device = await db.nativeDevice.create({
    data: {
      userId,
      name: 'Synthetic iPhone',
      sourceId: crypto.randomUUID(),
      tokenHash: deviceTokenHash,
      tokenLast4: '9xYz',
      deviceId: crypto.randomUUID(),
      accountBinding: binding,
      epoch: 2,
      scopes: ['health:import', 'health:receipt:read'],
      bodyMassOptIn: true,
    },
  });

  const receiptWalk = await db.nativeHealthReceipt.create({
    data: {
      userId,
      deviceId: device.id,
      operationId: crypto.randomUUID(),
      sourceId: device.sourceId,
      kind: 'walk',
      fingerprint: 'a'.repeat(64),
      protocolVersion: 2,
      sampleKey: 'sample-walk-imported',
      instanceId,
      eventAt: new Date(now - 20_000),
      status: 'imported',
      sessionId: walkSessionId,
      createdAt: new Date(now - 19_000),
    },
  });
  const receiptOpen = await db.nativeHealthReceipt.create({
    data: {
      userId,
      deviceId: device.id,
      operationId: crypto.randomUUID(),
      sourceId: device.sourceId,
      kind: 'walk',
      fingerprint: 'b'.repeat(64),
      protocolVersion: 2,
      sampleKey: 'sample-walk-review',
      instanceId,
      eventAt: new Date(now - 15_000),
      status: 'review-required',
      reason: 'overlap-review',
      createdAt: new Date(now - 14_000),
    },
  });
  const receiptResolved = await db.nativeHealthReceipt.create({
    data: {
      userId,
      deviceId: device.id,
      operationId: crypto.randomUUID(),
      sourceId: device.sourceId,
      kind: 'body-mass',
      fingerprint: 'c'.repeat(64),
      protocolVersion: 2,
      sampleKey: 'sample-mass-review',
      instanceId,
      eventAt: new Date(now - 12_000),
      status: 'review-required',
      reason: 'body-mass-day-has-entry',
      bodyweightEntryId: bodyweight.id,
      createdAt: new Date(now - 11_000),
    },
  });

  const reviewOpen = await db.nativeHealthReview.create({
    data: {
      userId,
      instanceId,
      sampleKey: 'sample-walk-review',
      receiptId: receiptOpen.id,
      deviceId: device.id,
      kind: 'walk',
      reason: 'overlap-review',
      state: 'open',
      revision: 1,
      eventAt: new Date(now - 15_000),
      payload: {
        source: 'native',
        existingSessionId: walkSessionId,
        startAt: new Date(now - 20 * 60_000).toISOString(),
        endAt: new Date(now).toISOString(),
        distanceM: 1609.344,
        localDate: walkSession.localDate,
        timeZone: 'UTC',
        datePrecision: 'interval',
      },
      createdAt: new Date(now - 14_000),
      updatedAt: new Date(now - 14_000),
    },
  });
  const reviewResolved = await db.nativeHealthReview.create({
    data: {
      userId,
      instanceId,
      sampleKey: 'sample-mass-review',
      receiptId: receiptResolved.id,
      deviceId: device.id,
      kind: 'body-mass',
      reason: 'body-mass-day-has-entry',
      state: 'resolved',
      revision: 2,
      eventAt: new Date(now - 12_000),
      payload: {
        kg: 82.5,
        existingEntryId: bodyweight.id,
      },
      resolution: 'keep-existing',
      resolutionNote: 'Kept existing note',
      resolutionIdempotencyKey: 'resolve-keep-existing-1',
      linkedBodyweightEntryId: bodyweight.id,
      resolvedAt: new Date(now - 10_000),
      createdAt: new Date(now - 11_000),
      updatedAt: new Date(now - 10_000),
    },
  });
  await db.nativeHealthReceipt.update({
    where: { id: receiptOpen.id },
    data: { reviewId: reviewOpen.id },
  });
  await db.nativeHealthReceipt.update({
    where: { id: receiptResolved.id },
    data: { reviewId: reviewResolved.id },
  });
  const sampleImported = await db.nativeHealthSample.create({
    data: {
      userId,
      instanceId,
      sampleKey: 'sample-walk-imported',
      kind: 'walk',
      sourceId: device.sourceId,
      eventAt: new Date(now - 20_000),
      sessionId: walkSessionId,
      receiptId: receiptWalk.id,
      createdAt: new Date(now - 19_000),
    },
  });
  const sampleOpen = await db.nativeHealthSample.create({
    data: {
      userId,
      instanceId,
      sampleKey: 'sample-walk-review',
      kind: 'walk',
      sourceId: device.sourceId,
      eventAt: new Date(now - 15_000),
      receiptId: receiptOpen.id,
      createdAt: new Date(now - 14_000),
    },
  });
  const sampleMass = await db.nativeHealthSample.create({
    data: {
      userId,
      instanceId,
      sampleKey: 'sample-mass-review',
      kind: 'body-mass',
      sourceId: device.sourceId,
      eventAt: new Date(now - 12_000),
      bodyweightEntryId: bodyweight.id,
      receiptId: receiptResolved.id,
      createdAt: new Date(now - 11_000),
    },
  });
  // Seed an active Watch mirror fence for the same device; backup must not
  // export it as a lease, and restore must preserve the owner high-water.
  await db.user.update({ where: { id: userId }, data: { watchMirrorGeneration: 4 } });
  await db.nativeWatchMirror.create({
    data: {
      userId,
      deviceId: device.id,
      mirrorId: 'wm_old_lease_4',
      generation: 4,
      ownerGeneration: 1,
      sessionId: crypto.randomUUID(),
      epoch: 2,
      seq: 3,
      mode: 'station',
      done: 1,
      total: 16,
      station: 'Leg press',
      sentAt: new Date(now - 1000),
      expiresAt: new Date(now + 59_000),
      payloadHash: 'd'.repeat(64),
    },
  });

  return {
    binding,
    instanceId,
    deviceTokenHash,
    sessionIds: { liftSessionId, walkSessionId },
    bodyweightId: bodyweight.id,
    receiptIds: {
      walk: receiptWalk.id,
      open: receiptOpen.id,
      resolved: receiptResolved.id,
    },
    reviewIds: { open: reviewOpen.id, resolved: reviewResolved.id },
    sampleIds: { imported: sampleImported.id, open: sampleOpen.id, mass: sampleMass.id },
    operationIds: {
      walk: receiptWalk.operationId,
      open: receiptOpen.operationId,
      resolved: receiptResolved.operationId,
    },
  };
}

describe('backup v21 native provenance, transactional relink and secrets', () => {
  it('exports portable native provenance without credentials, restore-relinks rows and fences owner/mirror generations', async () => {
    const userId = await account();
    const fixture = await seedNativeFixture(userId);
    const dump = await exportDump(userId);

    expect(dump.version).toBe(21);
    expect(findForbiddenBackupKey(dump)).toBeNull();
    const dumpText = JSON.stringify(dump);
    expect(dumpText).not.toContain(fixture.deviceTokenHash);
    expect(dumpText).not.toContain('"tokenHash"');
    expect(dumpText).not.toContain('"tokenLast4"');
    expect(dumpText).not.toContain('"pairingCode"');
    expect(dumpText).not.toContain('"mirrorId"');
    expect(dumpText).not.toContain('wm_old_lease_4');

    const native = dump.native as {
      binding: string;
      instanceId: string;
      devices: Array<Record<string, unknown>>;
      receipts: Array<Record<string, any>>;
      samples: Array<Record<string, any>>;
      reviews: Array<Record<string, any>>;
    };
    expect(native.binding).toBe(fixture.binding);
    expect(native.instanceId).toBe(fixture.instanceId);
    expect(native.devices).toHaveLength(1);
    expect(native.devices[0]).toMatchObject({
      sourceId: expect.any(String),
      bindingRef: fixture.binding,
      epoch: 2,
      name: 'Synthetic iPhone',
    });
    expect(Object.keys(native.devices[0]!)).not.toEqual(
      expect.arrayContaining(['tokenHash', 'tokenLast4', 'token']),
    );
    expect(native.receipts).toHaveLength(3);
    expect(native.samples).toHaveLength(3);
    expect(native.reviews).toHaveLength(2);

    const walkReceipt = native.receipts.find(
      (receipt) => receipt.operationId === fixture.operationIds.walk,
    )!;
    expect(walkReceipt).toMatchObject({
      kind: 'walk',
      status: 'imported',
      sessionIndex: expect.any(Number),
      createdAt: expect.any(String),
    });
    const walkIndex = walkReceipt.sessionIndex as number;
    expect(walkIndex).toBeGreaterThanOrEqual(0);
    expect(walkIndex).toBeLessThan(dump.sessions.length);
    expect(walkReceipt.bodyweightIndex).toBeNull();

    const importedSample = native.samples.find(
      (sample) => sample.sampleKey === 'sample-walk-imported',
    )!;
    expect(importedSample).toMatchObject({
      sessionIndex: walkIndex,
      tombstone: false,
    });
    const openReview = native.reviews.find((review) => review.state === 'open')!;
    expect(openReview).toMatchObject({
      reason: 'overlap-review',
      state: 'open',
      payloadSessionRefs: { existingSessionId: walkIndex },
    });
    expect(openReview.payload).toMatchObject({
      existingSessionId: fixture.sessionIds.walkSessionId,
    });
    const resolvedReview = native.reviews.find((review) => review.state === 'resolved')!;
    expect(resolvedReview).toMatchObject({
      resolution: 'keep-existing',
      resolutionNote: 'Kept existing note',
      resolutionIdempotencyKey: 'resolve-keep-existing-1',
      linkedBodyweightIndex: expect.any(Number),
      payloadBodyweightRefs: { existingEntryId: expect.any(Number) },
    });
    const restoredBodyIndex = resolvedReview.payloadBodyweightRefs.existingEntryId as number;
    expect(restoredBodyIndex).toBeGreaterThanOrEqual(0);
    expect(restoredBodyIndex).toBeLessThan(dump.bodyweightEntries.length);

    // Same-account restore relinks sessions/bodyweights and revokes placeholder devices.
    const restoreRes = await restore(userId, { payload: dump, confirmReplace: true });
    expect(restoreRes.status).toBe(200);
    const restoredUser = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(restoredUser.ownerGeneration).toBe(2);
    expect(restoredUser.restoredAt).not.toBeNull();
    expect(restoredUser.watchMirrorGeneration).toBe(4);

    // Old rows are replaced; restore gets new IDs.
    expect(
      await db.session.findUnique({ where: { id: fixture.sessionIds.walkSessionId } }),
    ).toBeNull();
    expect(await db.bodyweightEntry.findUnique({ where: { id: fixture.bodyweightId } })).toBeNull();

    const devices = await db.nativeDevice.findMany({ where: { userId } });
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({
      name: 'Synthetic iPhone',
      revokedAt: expect.any(Date),
      tokenLast4: '----',
      deviceId: null,
      accountBinding: fixture.binding,
      epoch: 3,
      bodyMassOptIn: true,
      scopes: ['health:import', 'health:receipt:read'],
    });
    expect(devices[0]!.tokenHash).not.toBe(fixture.deviceTokenHash);
    expect(devices[0]!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await db.nativeWatchMirror.count({ where: { userId } })).toBe(0);

    const restoredWalk = await db.session.findFirstOrThrow({
      where: {
        userId,
        localDate: { not: null },
        sets: { some: { exercise: { name: 'Walking' } } },
      },
    });
    expect(restoredWalk.localDate).toBeTruthy();
    expect(restoredWalk.timeZone).toBe('UTC');
    expect(restoredWalk.datePrecision).toBe('interval');
    expect(restoredWalk.id).not.toBe(fixture.sessionIds.walkSessionId);
    const restoredBody = await db.bodyweightEntry.findFirstOrThrow({ where: { userId } });

    const receipts = await db.nativeHealthReceipt.findMany({ where: { userId } });
    expect(receipts).toHaveLength(3);
    const restoredWalkReceipt = receipts.find(
      (receipt) => receipt.operationId === fixture.operationIds.walk,
    )!;
    expect(restoredWalkReceipt).toMatchObject({
      status: 'imported',
      sessionId: restoredWalk.id,
      deviceId: devices[0]!.id,
      createdAt: new Date(
        native.receipts.find((r) => r.operationId === fixture.operationIds.walk)!.createdAt,
      ),
    });
    const restoredOpenReceipt = receipts.find(
      (receipt) => receipt.operationId === fixture.operationIds.open,
    )!;
    const restoredResolvedReceipt = receipts.find(
      (receipt) => receipt.operationId === fixture.operationIds.resolved,
    )!;
    expect(restoredResolvedReceipt.bodyweightEntryId).toBe(restoredBody.id);
    expect(restoredOpenReceipt.reviewId).toBeTruthy();

    const reviews = await db.nativeHealthReview.findMany({ where: { userId } });
    expect(reviews).toHaveLength(2);
    const restoredOpenReview = reviews.find(
      (review) => review.receiptId === restoredOpenReceipt.id,
    )!;
    expect(restoredOpenReview).toMatchObject({
      state: 'open',
      revision: 1,
      provenance: 'restored-same-binding',
      linkedSessionId: null,
    });
    expect(restoredOpenReceipt.reviewId).toBe(restoredOpenReview.id);
    expect(restoredOpenReview.payload).toMatchObject({
      existingSessionId: restoredWalk.id,
      startAt: expect.any(String),
      distanceM: 1609.344,
    });
    const restoredResolvedReview = reviews.find(
      (review) => review.receiptId === restoredResolvedReceipt.id,
    )!;
    expect(restoredResolvedReview).toMatchObject({
      state: 'resolved',
      revision: 2,
      resolution: 'keep-existing',
      resolutionNote: 'Kept existing note',
      resolutionIdempotencyKey: 'resolve-keep-existing-1',
      linkedBodyweightEntryId: restoredBody.id,
      provenance: 'restored-same-binding',
    });
    expect(restoredResolvedReview.payload).toMatchObject({
      existingEntryId: restoredBody.id,
      kg: 82.5,
    });
    expect(restoredResolvedReview.resolvedAt).not.toBeNull();

    const samples = await db.nativeHealthSample.findMany({ where: { userId } });
    expect(samples).toHaveLength(3);
    const restoredImportedSample = samples.find(
      (sample) => sample.sampleKey === 'sample-walk-imported',
    )!;
    expect(restoredImportedSample).toMatchObject({
      sessionId: restoredWalk.id,
      receiptId: restoredWalkReceipt.id,
      provenance: 'restored-same-binding',
      tombstone: false,
    });
    const restoredMassSample = samples.find((sample) => sample.sampleKey === 'sample-mass-review')!;
    expect(restoredMassSample).toMatchObject({
      bodyweightEntryId: restoredBody.id,
      receiptId: restoredResolvedReceipt.id,
      provenance: 'restored-same-binding',
    });
  });

  it('downgrades cross-binding restores to review-required imported provenance and fresh revoked devices', async () => {
    const sourceUser = await account();
    const fixture = await seedNativeFixture(sourceUser);
    const dump = await exportDump(sourceUser);
    const targetUser = await account();
    // Existing target data to prove replacement/rollback behavior.
    await db.session.create({
      data: { userId: targetUser, startedAt: new Date(), freestyle: true, notes: 'before' },
    });

    const res = await restore(targetUser, { payload: dump, confirmReplace: true });
    expect(res.status).toBe(200);
    const target = await db.user.findUniqueOrThrow({ where: { id: targetUser } });
    expect(target.ownerGeneration).toBe(2);
    expect(target.nativeAccountBinding).toBeNull();

    const devices = await db.nativeDevice.findMany({ where: { userId: targetUser } });
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({
      accountBinding: null,
      revokedAt: expect.any(Date),
      tokenLast4: '----',
      deviceId: null,
      epoch: 3,
    });
    // Cross-binding imports never retain imported status or old binding links.
    const receipts = await db.nativeHealthReceipt.findMany({ where: { userId: targetUser } });
    expect(receipts).toHaveLength(3);
    for (const receipt of receipts) {
      expect(receipt.status).toBe('review-required');
    }
    const crossWalk = receipts.find(
      (receipt) => receipt.operationId === fixture.operationIds.walk,
    )!;
    expect(crossWalk.reason).toBe('imported-other-binding');
    const crossOpen = receipts.find(
      (receipt) => receipt.operationId === fixture.operationIds.open,
    )!;
    expect(crossOpen.reason).toBe('overlap-review');
    const crossResolved = receipts.find(
      (receipt) => receipt.operationId === fixture.operationIds.resolved,
    )!;
    expect(crossResolved.reason).toBe('body-mass-day-has-entry');
    const reviews = await db.nativeHealthReview.findMany({ where: { userId: targetUser } });
    expect(reviews).toHaveLength(2);
    expect(reviews.every((review) => review.provenance === 'imported-other-binding')).toBe(true);
    const samples = await db.nativeHealthSample.findMany({ where: { userId: targetUser } });
    expect(samples).toHaveLength(3);
    expect(samples.every((sample) => sample.provenance === 'imported-other-binding')).toBe(true);
    // The original target session was replaced transactionally.
    expect(await db.session.count({ where: { userId: targetUser, notes: 'before' } })).toBe(0);
  });

  it('rejects raw secrets, duplicate IDs, duplicate source operations and corrupt native links before replacing any row', async () => {
    const targetUser = await account();
    const fixture = await seedNativeFixture(targetUser);
    const dump = await exportDump(targetUser);
    const sessionCountBefore = await db.session.count({ where: { userId: targetUser } });
    const nativeCountsBefore = {
      devices: await db.nativeDevice.count({ where: { userId: targetUser } }),
      receipts: await db.nativeHealthReceipt.count({ where: { userId: targetUser } }),
      samples: await db.nativeHealthSample.count({ where: { userId: targetUser } }),
      reviews: await db.nativeHealthReview.count({ where: { userId: targetUser } }),
    };
    const restoreCounts = async () => ({
      sessions: await db.session.count({ where: { userId: targetUser } }),
      devices: await db.nativeDevice.count({ where: { userId: targetUser } }),
      receipts: await db.nativeHealthReceipt.count({ where: { userId: targetUser } }),
      samples: await db.nativeHealthSample.count({ where: { userId: targetUser } }),
      reviews: await db.nativeHealthReview.count({ where: { userId: targetUser } }),
    });

    async function expectBad(payload: unknown, bodyOverride?: unknown, message?: RegExp) {
      const res = await restore(targetUser, bodyOverride ?? { payload, confirmReplace: true });
      expect(res.status).toBe(400);
      if (message)
        await expect(res.json()).resolves.toMatchObject({ error: expect.stringMatching(message) });
      const counts = await restoreCounts();
      expect(counts.sessions).toBe(sessionCountBefore);
      expect(counts.devices).toBe(nativeCountsBefore.devices);
      expect(counts.receipts).toBe(nativeCountsBefore.receipts);
      expect(counts.samples).toBe(nativeCountsBefore.samples);
      expect(counts.reviews).toBe(nativeCountsBefore.reviews);
    }

    // Raw forbidden keys are scanned before Zod strips unknown properties,
    // including keys nested on native records or arbitrary objects.
    const withSecretKey = structuredClone({ payload: dump, confirmReplace: true });
    (withSecretKey.payload.native.devices[0] as Record<string, unknown>).tokenHash = 'leaked';
    await expectBad(dump, withSecretKey, /credentials or ephemeral secrets/i);
    const withPairingCode = structuredClone({ payload: dump, confirmReplace: true });
    (withPairingCode.payload.sessions[0] as Record<string, unknown>).pairingCode = 'ABCD2345';
    await expectBad(dump, withPairingCode, /credentials or ephemeral secrets/i);

    // Duplicate portable IDs.
    const dupPortable = structuredClone(dump);
    dupPortable.native.samples.push({
      ...dupPortable.native.samples[0],
      sampleKey: 'sample-duplicate-portable',
      portableId: dupPortable.native.samples[0].portableId,
      instanceId: dupPortable.native.samples[0].instanceId + '-other',
    });
    await expectBad(dupPortable, undefined, /duplicate native record IDs/i);

    // Duplicate business identifiers that back DB unique constraints.
    const dupReceipt = structuredClone(dump);
    dupReceipt.native.receipts.push({
      ...dupReceipt.native.receipts[0],
      portableId: 'receipt-duplicate-business-key',
    });
    await expectBad(dupReceipt, undefined, /duplicate native record IDs/i);

    const dupSampleKey = structuredClone(dump);
    dupSampleKey.native.samples.push({
      ...dupSampleKey.native.samples[0],
      portableId: 'sample-duplicate-business-key',
    });
    await expectBad(dupSampleKey, undefined, /duplicate native record IDs/i);

    const dupReviewSourceOperation = structuredClone(dump);
    const openReviewClone = dupReviewSourceOperation.native.reviews.find(
      (review: Record<string, unknown>) => review.state === 'open',
    )!;
    const resolvedReviewClone = dupReviewSourceOperation.native.reviews.find(
      (review: Record<string, unknown>) => review.state === 'resolved',
    )!;
    openReviewClone.sourceOperationId = 'manual:duplicate-source-operation';
    resolvedReviewClone.sourceOperationId = 'manual:duplicate-source-operation';
    await expectBad(dupReviewSourceOperation, undefined, /duplicate native record IDs/i);

    const dupReviewReceiptReason = structuredClone(dump);
    dupReviewReceiptReason.native.reviews.push({
      ...openReviewClone,
      portableId: 'review-duplicate-receipt-reason',
    });
    await expectBad(dupReviewReceiptReason, undefined, /duplicate native record IDs/i);

    // Corrupt links before any destructive replacement.
    const badSampleReceipt = structuredClone(dump);
    badSampleReceipt.native.samples[0].receiptPortableId = 'missing-receipt';
    await expectBad(badSampleReceipt, undefined, /links native records/i);

    const badReceiptDevice = structuredClone(dump);
    badReceiptDevice.native.receipts[0].devicePortableId = 'missing-device';
    await expectBad(badReceiptDevice, undefined, /links native records/i);

    const badReceiptReview = structuredClone(dump);
    badReceiptReview.native.receipts[0].reviewPortableId = 'missing-review';
    await expectBad(badReceiptReview, undefined, /links native records/i);

    const badSessionIndex = structuredClone(dump);
    badSessionIndex.native.receipts[0].sessionIndex = 9999;
    await expectBad(badSessionIndex, undefined, /links native records|Invalid/i);

    const badReviewPayloadRef = structuredClone(dump);
    const open = badReviewPayloadRef.native.reviews.find(
      (review: Record<string, unknown>) => review.state === 'open',
    )!;
    open.payloadSessionRefs = { existingSessionId: 9999 };
    await expectBad(badReviewPayloadRef, undefined, /invalid|links native records/i);

    // Newer versions are refused by schema without replacing rows.
    const newer = structuredClone(dump);
    newer.version = 22;
    await expectBad(newer);

    // Sanity: the still-valid original dump restores after all rejected attempts.
    expect(fixture.sessionIds.walkSessionId).toBeTruthy();
    const ok = await restore(targetUser, { payload: dump, confirmReplace: true });
    expect(ok.status).toBe(200);
    expect(await restoreCounts()).toMatchObject({
      devices: nativeCountsBefore.devices,
      receipts: nativeCountsBefore.receipts,
      samples: nativeCountsBefore.samples,
      reviews: nativeCountsBefore.reviews,
    });
  });
});
