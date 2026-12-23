import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { getCurrentUserId } from '@/lib/auth';
import { POST as postMachine } from '@/app/api/machines/route';
import { POST as postSetup } from '@/app/api/machines/setup/route';
import { GET as getReceipt } from '@/app/api/machines/receipt/route';
import { loadMachineSnapshot, lockMachineUser } from '@/lib/machines-server';
import { buildCardioOperationBody } from '@/lib/machines-sync';
import { operationReceiptContract } from '@/lib/receipt-contract.mjs';

vi.mock('@/lib/auth', () => ({ getCurrentUserId: vi.fn() }));
const mockUser = vi.mocked(getCurrentUserId);

async function account(email = `p7-${Date.now()}-${Math.random()}@test.dev`) {
  const user = await db.user.create({ data: { email, passwordHash: 'fixture' } });
  mockUser.mockResolvedValue(user.id);
  return user.id;
}

function postReq(url: string, userId: string, body: unknown) {
  mockUser.mockResolvedValue(userId);
  return new Request(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-account': userId },
    body: JSON.stringify(body),
  });
}

function receiptReq(userId: string, query: string, accountHeader = userId) {
  mockUser.mockResolvedValue(userId);
  return getReceipt(
    new Request(`http://localhost/api/machines/receipt?${query}`, {
      headers: { 'x-account': accountHeader },
    }),
  );
}

function digestFor(op: { kind: string; body: string }) {
  const contract = operationReceiptContract(op);
  if (!contract.ok || !contract.canonicalText) throw new Error('contract not derivable');
  return {
    contract,
    digest: createHash('sha256').update(contract.canonicalText).digest('hex'),
  };
}

async function seedCardioExercise(userId: string, name = 'Walking') {
  return db.exercise.create({
    data: {
      userId,
      name,
      category: 'CARDIO',
      muscleGroup: 'OTHER',
      equipmentType: 'OTHER',
    },
  });
}

function recentCardioBody(overrides: Record<string, unknown> = {}) {
  const end = Math.floor(Date.now() / 60_000) * 60_000 - 90 * 60_000;
  const id = crypto.randomUUID();
  const built = buildCardioOperationBody({
    id,
    activity: 'bike',
    durationSec: 720,
    localDate: new Date(end).toISOString().slice(0, 10),
    timeZone: 'UTC',
    generation: 1,
    ...overrides,
  });
  return { id: built.opId, body: built.body };
}

describe('Phase 7 exact receipt reconciliation', () => {
  it('confirms only a matching immutable generation and canonical fingerprint', async () => {
    const user = await account();
    const { id, body } = recentCardioBody({ distance: { value: 0.6, unit: 'mi' } });
    const { contract, digest } = digestFor({ kind: 'cardio', body });
    expect(contract.ok).toBe(true);
    const posted = await postMachine(postReq('/api/machines', user, JSON.parse(body)));
    expect(posted.status).toBe(200);
    const sessionId = ((await posted.json()) as { id: string }).id;

    const confirmed = await receiptReq(user, `opId=${id}&generation=1&fingerprint=${digest}`);
    expect(confirmed.status).toBe(200);
    await expect(confirmed.json()).resolves.toMatchObject({
      status: 'confirmed',
      state: 'committed',
      opId: id,
      sessionId,
      fingerprint: digest,
      verified: true,
    });

    const wrongFingerprint = await receiptReq(
      user,
      `opId=${id}&generation=1&fingerprint=${'f'.repeat(64)}`,
    );
    expect(wrongFingerprint.status).toBe(409);
    await expect(wrongFingerprint.json()).resolves.toMatchObject({
      status: 'conflict',
      state: 'conflict',
    });

    // Owner generation is taken from the immutable payload, not from the
    // current user row: after restore the same relinked session is stale.
    await db.user.update({ where: { id: user }, data: { ownerGeneration: 2 } });
    const stale = await receiptReq(user, `opId=${id}&generation=1&fingerprint=${digest}`);
    await expect(stale.json()).resolves.toMatchObject({
      status: 'stale-generation',
      state: 'stale_generation',
      verified: false,
    });

    // Account header mismatch is 403; foreign operations never leak.
    const headerMismatch = await receiptReq(user, `opId=${id}&generation=2`, 'someone-else');
    expect(headerMismatch.status).toBe(403);
    const other = await account();
    const foreign = await receiptReq(other, `opId=${id}&generation=1&fingerprint=${digest}`);
    await expect(foreign.json()).resolves.toMatchObject({ state: 'not_found' });
  });

  it('keeps open/resolved review outcomes and explicit legacy/unverified states', async () => {
    const user = await account();
    const exercise = await seedCardioExercise(user);
    const end = Math.floor(Date.now() / 60_000) * 60_000 - 4 * 60 * 60_000;
    const start = end - 20 * 60_000;
    const localDate = new Date(end).toISOString().slice(0, 10);
    await db.session.create({
      data: {
        userId: user,
        importKey: `native-overlap-${crypto.randomUUID()}`,
        startedAt: new Date(start),
        finishedAt: new Date(end),
        localDate,
        timeZone: 'UTC',
        datePrecision: 'interval',
        sets: {
          create: {
            exerciseId: exercise.id,
            setNumber: 1,
            weight: 0,
            reps: 1,
            durationSec: 1200,
            distanceM: 1609.344,
            completedAt: new Date(end),
          },
        },
      },
    });
    const overlapId = crypto.randomUUID();
    const overlapBuilt = buildCardioOperationBody({
      id: overlapId,
      activity: 'walk',
      durationSec: 1200,
      distance: { value: 1, unit: 'mi' },
      localDate,
      timeZone: 'UTC',
      startInstant: new Date(start).toISOString(),
      generation: 1,
    });
    const { digest } = digestFor({ kind: 'cardio', body: overlapBuilt.body });
    const opened = await postMachine(postReq('/api/machines', user, JSON.parse(overlapBuilt.body)));
    expect(opened.status).toBe(200);
    const openJson = (await opened.json()) as { reviewRequired: boolean; reviewId: string };
    expect(openJson.reviewRequired).toBe(true);

    const openReceipt = await receiptReq(
      user,
      `opId=${overlapId}&generation=1&fingerprint=${digest}`,
    );
    await expect(openReceipt.json()).resolves.toMatchObject({
      status: 'review-required',
      state: 'review_open',
      reviewId: openJson.reviewId,
      verified: true,
    });

    // Resolve the review with its canonical idempotency key, then verify the
    // receipt projects the terminal outcome without resurrecting anything.
    const resolve = await import('@/app/api/native/reviews/[id]/resolve/route');
    mockUser.mockResolvedValue(user);
    const resolveRes = await resolve.POST(
      new Request(`http://localhost/api/native/reviews/${openJson.reviewId}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-account': user },
        body: JSON.stringify({
          action: 'import-separately',
          expectedRevision: 1,
          idempotencyKey: `p7-${overlapId}`,
          note: 'phase 7',
        }),
      }),
      { params: Promise.resolve({ id: openJson.reviewId }) },
    );
    expect(resolveRes.status).toBe(200);
    const resolvedReceipt = await receiptReq(
      user,
      `opId=${overlapId}&generation=1&fingerprint=${digest}`,
    );
    await expect(resolvedReceipt.json()).resolves.toMatchObject({
      status: 'review-resolved',
      state: 'review_imported',
      resolution: 'imported',
      verified: true,
    });

    // Unverified: a stored session whose fingerprint is absent cannot be
    // confirmed by a supplied canonical digest.
    const bareId = crypto.randomUUID();
    const bareBuilt = buildCardioOperationBody({
      id: bareId,
      activity: 'elliptical',
      durationSec: 600,
      localDate,
      timeZone: 'UTC',
      generation: 1,
    });
    const bareDigest = digestFor({ kind: 'cardio', body: bareBuilt.body }).digest;
    expect(
      (await postMachine(postReq('/api/machines', user, JSON.parse(bareBuilt.body)))).status,
    ).toBe(200);
    await db.session.update({
      where: { userId_importKey: { userId: user, importKey: `machines:${bareId}` } },
      data: { importFingerprint: null },
    });
    const unverified = await receiptReq(
      user,
      `opId=${bareId}&generation=1&fingerprint=${bareDigest}`,
    );
    await expect(unverified.json()).resolves.toMatchObject({
      status: 'unverified',
      state: 'unverified',
      verified: false,
    });

    // Legacy v1 exact-path is explicitly marked, never silently verified.
    const legacyId = crypto.randomUUID();
    const legacyBody = {
      kind: 'walk',
      id: legacyId,
      miles: 0.5,
      minutes: 10,
      at: end,
    };
    expect((await postMachine(postReq('/api/machines', user, legacyBody))).status).toBe(200);
    const legacyReceipt = await receiptReq(user, `opId=${legacyId}&generation=1&legacy=1`);
    await expect(legacyReceipt.json()).resolves.toMatchObject({
      status: 'confirmed',
      state: 'committed',
      legacy: true,
      verified: false,
    });
  });

  it('serializes receipt checks behind the owner lock and fences setup generation', async () => {
    const user = await account();
    let entered!: () => void;
    let release!: () => void;
    const enteredLock = new Promise<void>((r) => {
      entered = r;
    });
    const releaseLock = new Promise<void>((r) => {
      release = r;
    });
    const restore = db.$transaction(async (tx) => {
      await lockMachineUser(tx, user);
      await tx.user.update({ where: { id: user }, data: { ownerGeneration: 2 } });
      entered();
      await releaseLock;
    });
    await enteredLock;
    let settled = false;
    const pending = receiptReq(user, `opId=${crypto.randomUUID()}&generation=1`).then((res) => {
      settled = true;
      return res;
    });
    try {
      await new Promise((r) => setTimeout(r, 200));
      expect(settled).toBe(false);
    } finally {
      release();
      await restore;
    }
    await expect((await pending).json()).resolves.toMatchObject({ state: 'stale_generation' });

    // v2 setup with an old generation is refused under the owner lock.
    const snapshot = await loadMachineSnapshot(user);
    const gymId = snapshot.gym!.id;
    const setupBody = {
      version: 2,
      gymId,
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '7',
      alias: 'Generation fence',
      seat: '',
      adjustments: '',
      stepLb: null,
      stackPinsLb: [],
      generation: 1,
    };
    const staleSetup = await postSetup(postReq('/api/machines/setup', user, setupBody));
    expect(staleSetup.status).toBe(409);
    const freshSetup = await postSetup(
      postReq('/api/machines/setup', user, { ...setupBody, generation: 2 }),
    );
    expect(freshSetup.status).toBe(200);
  });

  it('rejects a raw v3 cardio gym that is not owned even before review creation', async () => {
    const user = await account();
    const other = await account();
    const snapshot = await loadMachineSnapshot(other);
    const foreignGymId = snapshot.gym!.id;
    const body = JSON.parse(recentCardioBody({ activity: 'treadmill', gymId: foreignGymId }).body);
    const res = await postMachine(postReq('/api/machines', user, body));
    expect(res.status).toBe(403);
    expect(await db.nativeHealthReview.count({ where: { userId: user } })).toBe(0);
  });
});
