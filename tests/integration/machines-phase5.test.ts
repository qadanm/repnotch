import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { getCurrentUserId } from '@/lib/auth';
import { POST as postMachine } from '@/app/api/machines/route';
import { POST as postSetup } from '@/app/api/machines/setup/route';
import { POST as postHealthEvent } from '@/app/api/native/health-events/route';
import { POST as createChallenge } from '@/app/api/native/pairing/challenge/route';
import { POST as exchangeChallenge } from '@/app/api/native/pair/route';
import { POST as resolveReview } from '@/app/api/native/reviews/[id]/resolve/route';
import { loadMachineSnapshot } from '@/lib/machines-server';
import { loadMachineProgress } from '@/lib/machines-progress-server';
import { lbToKg } from '@/lib/machines';

vi.mock('@/lib/auth', () => ({ getCurrentUserId: vi.fn() }));
const mockUser = vi.mocked(getCurrentUserId);

let ipCounter = 0;
function nextIp() {
  ipCounter += 1;
  return `10.242.${Math.floor(ipCounter / 200) % 200}.${(ipCounter % 200) + 1}`;
}

async function account(email = `phase5-${Date.now()}-${Math.random()}@test.dev`) {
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

function post(user: string, body: unknown) {
  mockUser.mockResolvedValue(user);
  return postMachine(
    new Request('http://localhost/api/machines', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': user },
      body: JSON.stringify(body),
    }),
  );
}

function setupReq(user: string, body: unknown) {
  mockUser.mockResolvedValue(user);
  return postSetup(
    new Request('http://localhost/api/machines/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': user },
      body: JSON.stringify(body),
    }),
  );
}

function liftSet(station: string, patch: Record<string, unknown> = {}) {
  return {
    station,
    variant: 'standard',
    machineNumber: '',
    lb: 50,
    reps: 10,
    easy: false,
    at: Date.now() - 5000,
    ...patch,
  };
}

async function makeGym(userId: string, name: string) {
  return db.gym.create({ data: { userId, name }, select: { id: true, name: true } });
}

function sampleKeyFor(seed: string): string {
  return createHash('sha256').update(`sample:${seed}`).digest('hex');
}

async function pairV2(userId: string, sourceId = crypto.randomUUID()) {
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
        deviceName: 'Synthetic Phase 5',
        bodyMassOptIn: false,
      },
      { 'x-forwarded-for': nextIp() },
    ),
  );
  expect(exchange.status).toBe(200);
  const grant = (await exchange.json()) as { token: string };
  return { token: grant.token, sourceId };
}

function postNativeEvent(token: string, event: Record<string, unknown>) {
  return postHealthEvent(
    jsonRequest(
      'http://localhost/api/native/health-events',
      { protocolVersion: 2, event },
      { authorization: `Bearer ${token}`, 'x-forwarded-for': nextIp() },
    ),
  );
}

function zonedDay(zone: string, ms: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

describe('Phase 5 physical machine identity and integrity', () => {
  it('isolates two gyms, preserves physical IDs across edits, stores exact typed load and rejects archived setup edits', async () => {
    const user = await account();
    const downtown = await makeGym(user, 'Downtown');
    const riverside = await makeGym(user, 'Riverside');
    await db.user.update({ where: { id: user }, data: { activeGymId: downtown.id } });

    // The same human alias can repeat across gyms; identity is the row ID.
    const setupA = await setupReq(user, {
      version: 2,
      gymId: downtown.id,
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
      alias: 'Near window',
      seat: '3',
      adjustments: 'Back pad 2',
      stepLb: 5,
      stackPinsLb: [50, 80],
    });
    expect(setupA.status).toBe(200);
    const setupAJson = (await setupA.json()) as {
      setup: { equipmentId: string; alias: string; key: string; gymId: string };
    };
    expect(setupAJson.setup).toMatchObject({
      key: 'leg-press:standard:',
      alias: 'Near window',
      gymId: downtown.id,
    });
    const equA = setupAJson.setup.equipmentId;
    expect(equA).toBeTruthy();

    const setupB = await setupReq(user, {
      version: 2,
      gymId: riverside.id,
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
      alias: 'Near window',
      seat: '1',
      adjustments: '',
      stepLb: null,
      stackPinsLb: [],
    });
    expect(setupB.status).toBe(200);
    const setupBJson = (await setupB.json()) as {
      setup: { equipmentId: string; alias: string; key: string; gymId: string };
    };
    const equB = setupBJson.setup.equipmentId;
    expect(equB).toBeTruthy();
    expect(equB).not.toBe(equA);
    expect(setupBJson.setup.alias).toBe('Near window');

    const baseAt = Date.now() - 60_000;
    const liftA = await post(user, {
      version: 2,
      kind: 'lift',
      id: crypto.randomUUID(),
      gymId: downtown.id,
      generation: 1,
      sets: [
        liftSet('leg-press', {
          equipmentId: equA,
          equipmentLabel: 'Near window',
          lb: 50,
          load: { value: '40', unit: 'kg' },
          reps: 10,
          at: baseAt,
        }),
        liftSet('leg-press', {
          equipmentId: equA,
          equipmentLabel: 'Near window',
          lb: 50,
          load: { value: '40', unit: 'kg' },
          reps: 8,
          at: baseAt + 1000,
        }),
      ],
    });
    expect(liftA.status).toBe(200);
    const sessionA = ((await liftA.json()) as { id: string }).id;

    const liftB = await post(user, {
      version: 2,
      kind: 'lift',
      id: crypto.randomUUID(),
      gymId: riverside.id,
      generation: 1,
      sets: [
        liftSet('leg-press', {
          equipmentId: equB,
          equipmentLabel: 'Near window',
          lb: 55,
          load: { value: '55', unit: 'lb' },
          reps: 12,
          at: baseAt + 2000,
        }),
        liftSet('leg-press', {
          equipmentId: equB,
          equipmentLabel: 'Near window',
          lb: 55,
          load: { value: '55', unit: 'lb' },
          reps: 12,
          at: baseAt + 3000,
        }),
      ],
    });
    expect(liftB.status).toBe(200);
    const sessionB = ((await liftB.json()) as { id: string }).id;

    // Exact typed loads are stored without lb/kg round-trip drift.
    const setsA = await db.set.findMany({
      where: { sessionId: sessionA },
      orderBy: { setNumber: 'asc' },
    });
    expect(setsA).toHaveLength(2);
    for (const set of setsA) {
      expect(set.weight).toBe(40);
      expect(set.enteredWeight).toBe('40');
      expect(set.enteredUnit).toBe('kg');
      expect(set.gymEquipmentId).toBe(equA);
    }
    const setsB = await db.set.findMany({ where: { sessionId: sessionB } });
    for (const set of setsB) {
      expect(set.weight).toBeCloseTo(lbToKg(55), 10);
      expect(set.weight).toBeCloseTo(24.94758035, 10);
      expect(set.enteredWeight).toBe('55');
      expect(set.enteredUnit).toBe('lb');
      expect(set.gymEquipmentId).toBe(equB);
    }

    // Snapshot uses only the selected gym and exact physical equipment row.
    let snapshot = await loadMachineSnapshot(user);
    expect(snapshot.gym?.id).toBe(downtown.id);
    expect(snapshot.gyms?.map((gym) => gym.id)).toEqual([downtown.id, riverside.id]);
    expect(snapshot.ownerGeneration).toBe(1);
    expect(snapshot.setups.map((setup) => setup.equipmentId)).toEqual([equA]);
    expect(snapshot.previous.find((item) => item.key === 'leg-press:standard:')?.sessionId).toBe(
      sessionA,
    );
    await db.user.update({ where: { id: user }, data: { activeGymId: riverside.id } });
    snapshot = await loadMachineSnapshot(user);
    expect(snapshot.gym?.id).toBe(riverside.id);
    expect(snapshot.setups.map((setup) => setup.equipmentId)).toEqual([equB]);
    expect(snapshot.previous.find((item) => item.key === 'leg-press:standard:')?.sessionId).toBe(
      sessionB,
    );

    // Progress is exact-equipment and active-gym scoped.
    const progressA = await loadMachineProgress(user, downtown.id);
    expect(progressA.machines).toHaveLength(1);
    expect(progressA.machines[0]).toMatchObject({
      key: `equipment:${downtown.id}:${equA}`,
      equipmentId: equA,
      gymId: downtown.id,
      gymName: 'Downtown',
      label: 'Near window',
      unknown: false,
    });
    expect(progressA.machines[0]!.points).toHaveLength(2);
    expect(progressA.machines[0]!.points[0]?.lb).toBeCloseTo(88.18, 1);
    const progressB = await loadMachineProgress(user, riverside.id);
    expect(progressB.machines).toHaveLength(1);
    expect(progressB.machines[0]!.equipmentId).toBe(equB);
    expect(progressB.machines[0]!.points.map((point) => point.lb)).toEqual([55, 55]);

    // Rename/seat/preference edits keep the same stable physical ID.
    const renamed = await setupReq(user, {
      version: 2,
      gymId: downtown.id,
      equipmentId: equA,
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
      alias: 'Window press',
      seat: '5',
      adjustments: 'Back pad 4',
      stepLb: 10,
      stackPinsLb: [50, 90],
    });
    expect(renamed.status).toBe(200);
    expect(
      ((await renamed.json()) as { setup: { equipmentId: string; alias: string } }).setup,
    ).toMatchObject({ equipmentId: equA, alias: 'Window press' });
    expect((await db.gymEquipment.findUniqueOrThrow({ where: { id: equA } })).id).toBe(equA);
    const progressRenamed = await loadMachineProgress(user, downtown.id);
    expect(progressRenamed.machines[0]!.equipmentId).toBe(equA);
    expect(progressRenamed.machines[0]!.label).toBe('Window press');

    // An explicit unknown machine is stored with no equipment row, never
    // inferred as the known row, and appears in a separate unknown progress group.
    const unknownLift = await post(user, {
      version: 2,
      kind: 'lift',
      id: crypto.randomUUID(),
      gymId: downtown.id,
      generation: 1,
      sets: [
        liftSet('leg-press', {
          equipmentId: null,
          equipmentLabel: 'Unidentified machine',
          lb: 45,
          reps: 11,
          at: baseAt + 4000,
        }),
        liftSet('leg-press', {
          equipmentId: null,
          equipmentLabel: 'Unidentified machine',
          lb: 45,
          reps: 11,
          at: baseAt + 5000,
        }),
      ],
    });
    expect(unknownLift.status).toBe(200);
    const unknownSessionId = ((await unknownLift.json()) as { id: string }).id;
    const unknownSets = await db.set.findMany({ where: { sessionId: unknownSessionId } });
    expect(unknownSets.every((set) => set.gymEquipmentId === null)).toBe(true);
    expect(unknownSets.every((set) => set.equipmentNameSnapshot === 'Unidentified machine')).toBe(
      true,
    );
    const snapshotAfterUnknown = await loadMachineSnapshot(user);
    // Unknown sets never replace a known gear's previous result.
    expect(
      snapshotAfterUnknown.previous.find((item) => item.key === 'leg-press:standard:')?.sessionId ??
        null,
    ).not.toBe(unknownSessionId);
    const progressUnknown = await loadMachineProgress(user, downtown.id);
    const unknownGroup = progressUnknown.machines.find((group) => group.unknown);
    expect(unknownGroup).toBeDefined();
    expect(unknownGroup!.key).toBe('unknown:Leg press');
    expect(unknownGroup!.points.map((point) => point.lb)).toEqual([45, 45]);

    // Archived gear: setup edits/new setup for that key are rejected, but a
    // frozen pending v2 lift already carrying its ID may still commit.
    await db.gymEquipment.update({ where: { id: equA }, data: { archivedAt: new Date() } });
    const editArchived = await setupReq(user, {
      version: 2,
      gymId: downtown.id,
      equipmentId: equA,
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
      alias: 'Should fail',
      seat: '',
      adjustments: '',
      stepLb: null,
      stackPinsLb: [],
    });
    expect(editArchived.status).toBe(409);
    const resolveArchived = await setupReq(user, {
      version: 2,
      gymId: downtown.id,
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
      alias: 'Should fail too',
      seat: '',
      adjustments: '',
      stepLb: null,
      stackPinsLb: [],
    });
    expect(resolveArchived.status).toBe(409);
    const archivedSnapshot = await loadMachineSnapshot(user);
    expect(archivedSnapshot.setups.some((setup) => setup.equipmentId === equA)).toBe(false);
    const frozenPendingLift = await post(user, {
      version: 2,
      kind: 'lift',
      id: crypto.randomUUID(),
      gymId: downtown.id,
      generation: 1,
      sets: [
        liftSet('leg-press', {
          equipmentId: equA,
          equipmentLabel: 'Window press',
          lb: 50,
          reps: 9,
          at: baseAt + 6000,
        }),
        liftSet('leg-press', {
          equipmentId: equA,
          equipmentLabel: 'Window press',
          lb: 50,
          reps: 9,
          at: baseAt + 7000,
        }),
      ],
    });
    expect(frozenPendingLift.status).toBe(200);
    const frozenSets = await db.set.findMany({
      where: { sessionId: ((await frozenPendingLift.json()) as { id: string }).id },
    });
    expect(frozenSets.every((set) => set.gymEquipmentId === equA)).toBe(true);
  });

  it('validates v2 gym/generation/equipment context and fences legacy v1 writes while allowing exact receipts', async () => {
    const user = await account();
    const other = await account();
    const downtown = await makeGym(user, 'Downtown');
    await db.user.update({ where: { id: user }, data: { activeGymId: downtown.id } });
    const otherGym = await makeGym(other, 'Other');
    const otherSetup = await setupReq(other, {
      version: 2,
      gymId: otherGym.id,
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
      alias: 'Theirs',
      seat: '',
      adjustments: '',
      stepLb: null,
      stackPinsLb: [],
    });
    const otherEquipment = ((await otherSetup.json()) as { setup: { equipmentId: string } }).setup
      .equipmentId;

    const setup = await setupReq(user, {
      version: 2,
      gymId: downtown.id,
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
      alias: 'Ours',
      seat: '',
      adjustments: '',
      stepLb: null,
      stackPinsLb: [],
    });
    expect(setup.status).toBe(200);
    const equ = ((await setup.json()) as { setup: { equipmentId: string } }).setup.equipmentId;
    const at = Date.now() - 5000;
    const v2 = (overrides: Record<string, unknown> = {}, setsOverride?: unknown[]) => ({
      version: 2,
      kind: 'lift',
      id: crypto.randomUUID(),
      gymId: downtown.id,
      generation: 1,
      sets: setsOverride ?? [
        liftSet('leg-press', { equipmentId: equ, at }),
        liftSet('leg-press', { equipmentId: equ, at: at + 1000 }),
      ],
      ...overrides,
    });
    expect((await post(user, v2({ generation: 2 }))).status).toBe(409);
    expect((await post(user, { ...v2(), generation: undefined })).status).toBe(400);
    expect((await post(user, { ...v2(), gymId: undefined })).status).toBe(400);
    expect((await post(user, v2({ gymId: otherGym.id }))).status).toBe(403);
    expect((await post(user, v2({ gymId: crypto.randomUUID() }))).status).toBe(403);
    expect(
      (
        await post(
          user,
          v2({}, [
            liftSet('leg-press', { equipmentId: otherEquipment, at }),
            liftSet('leg-press', { equipmentId: otherEquipment, at: at + 1000 }),
          ]),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await post(
          user,
          v2({}, [
            liftSet('chest-press', { equipmentId: equ, at }),
            liftSet('chest-press', { equipmentId: equ, at: at + 1000 }),
          ]),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await post(
          user,
          v2({}, [
            liftSet('leg-press', { equipmentId: equ, variant: 'alternative', at }),
            liftSet('leg-press', { equipmentId: equ, variant: 'alternative', at: at + 1000 }),
          ]),
        )
      ).status,
    ).toBe(400);
    // A station cannot mix identified and unknown physical equipment.
    expect(
      (
        await post(
          user,
          v2({}, [
            liftSet('leg-press', { equipmentId: equ, at }),
            liftSet('leg-press', { equipmentId: null, at: at + 1000 }),
          ]),
        )
      ).status,
    ).toBe(400);
    // Invalid typed load precision/range rejected before any write.
    for (const load of [
      { value: '40.123', unit: 'kg' },
      { value: '-1', unit: 'kg' },
      { value: '501', unit: 'kg' },
      { value: '0', unit: 'lb' },
      { value: '40', unit: 'stone' },
    ]) {
      const res = await post(
        user,
        v2({}, [
          liftSet('leg-press', { equipmentId: equ, load, at }),
          liftSet('leg-press', { equipmentId: equ, load, at: at + 1000 }),
        ]),
      );
      expect(res.status).toBe(400);
    }

    // Legacy v1 works on a single-gym, generation-1 account.
    const legacyLiftBody = {
      kind: 'lift',
      id: crypto.randomUUID(),
      sets: [liftSet('leg-press', { at }), liftSet('leg-press', { at: at + 1000 })],
    };
    const legacyLift = await post(user, legacyLiftBody);
    expect(legacyLift.status).toBe(200);
    const legacyLiftSession = ((await legacyLift.json()) as { id: string }).id;
    const legacyWalkBody = {
      kind: 'walk',
      id: crypto.randomUUID(),
      miles: 0.5,
      minutes: 10,
      at: Date.now() - 1000,
    };
    const legacyWalk = await post(user, legacyWalkBody);
    expect(legacyWalk.status).toBe(200);
    const legacyWalkSession = ((await legacyWalk.json()) as { id: string }).id;
    expect(
      (
        await setupReq(user, {
          version: 1,
          station: 'leg-press',
          variant: 'standard',
          machineNumber: '',
        })
      ).status,
    ).toBe(200);

    // Adding a second gym makes uncommitted legacy v1 conflicting writes need
    // review instead of guessing the active gym.
    const second = await makeGym(user, 'Second');
    await db.user.update({ where: { id: user }, data: { activeGymId: second.id } });
    const ambiguousLift = await post(user, {
      kind: 'lift',
      id: crypto.randomUUID(),
      sets: [liftSet('leg-press', { at }), liftSet('leg-press', { at: at + 1000 })],
    });
    expect(ambiguousLift.status).toBe(409);
    expect(
      (
        await setupReq(user, {
          version: 1,
          station: 'leg-press',
          variant: 'standard',
          machineNumber: '',
        })
      ).status,
    ).toBe(409);
    // Exact already-committed v1 receipts remain idempotently readable.
    expect((await post(user, legacyLiftBody)).status).toBe(200);
    await expect((await post(user, legacyLiftBody)).json()).resolves.toEqual({
      id: legacyLiftSession,
    });
    expect((await post(user, legacyWalkBody)).status).toBe(200);
    await expect((await post(user, legacyWalkBody)).json()).resolves.toEqual({
      id: legacyWalkSession,
    });

    // A backup restore generation fences stale v1/v2 writes, but exact old v1
    // receipts still replay without writing again.
    await db.user.update({ where: { id: user }, data: { ownerGeneration: 2 } });
    expect(
      (
        await post(user, {
          kind: 'walk',
          id: crypto.randomUUID(),
          miles: 0.5,
          minutes: 10,
          at: Date.now() - 1000,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await post(user, {
          kind: 'lift',
          id: crypto.randomUUID(),
          sets: [liftSet('leg-press', { at }), liftSet('leg-press', { at: at + 1000 })],
        })
      ).status,
    ).toBe(409);
    expect((await post(user, legacyWalkBody)).status).toBe(200);
    expect((await post(user, legacyLiftBody)).status).toBe(200);
    // An old-generation v2 walk is fenced; a current-generation v2 walk keeps
    // its explicit local day, IANA zone and precision.
    const walkId = crypto.randomUUID();
    const now = Date.now() - 60_000;
    const zone = 'America/Los_Angeles';
    const localDate = zonedDay(zone, now);
    const oldWalk = {
      version: 2,
      kind: 'walk',
      id: walkId,
      generation: 1,
      miles: 1,
      minutes: 20,
      at: now,
      localDate,
      timeZone: zone,
      datePrecision: 'interval',
    };
    expect((await post(user, oldWalk)).status).toBe(409);
    const currentWalk = { ...oldWalk, generation: 2 };
    expect((await post(user, currentWalk)).status).toBe(200);
    const savedWalk = await db.session.findUniqueOrThrow({
      where: { userId_importKey: { userId: user, importKey: `machines:${walkId}` } },
    });
    expect(savedWalk).toMatchObject({ localDate, timeZone: zone, datePrecision: 'interval' });
    expect(savedWalk.startedAt.getTime()).toBe(now - 20 * 60_000);
    expect(savedWalk.finishedAt?.getTime()).toBe(now);
    // Invalid calendar metadata and stale v2 lift generation fail cleanly.
    expect(
      (await post(user, { ...currentWalk, id: crypto.randomUUID(), localDate: '2026-02-31' }))
        .status,
    ).toBe(400);
    expect(
      (await post(user, { ...currentWalk, id: crypto.randomUUID(), timeZone: 'Not/AZone' })).status,
    ).toBe(400);
    expect(
      (await post(user, { ...currentWalk, id: crypto.randomUUID(), timeZone: undefined })).status,
    ).toBe(400);
    expect((await post(user, v2({ gymId: second.id, generation: 1 }))).status).toBe(409);
    expect(
      (
        await post(
          user,
          v2({ gymId: second.id, generation: 2 }, [
            liftSet('leg-press', { equipmentId: equ, at }),
            liftSet('leg-press', { equipmentId: equ, at: at + 1000 }),
          ]),
        )
      ).status,
    ).toBe(400);
  });

  it('reviews overlaps symmetrically in both orders, keeps manual walks explicit and resolves reviews transactionally', async () => {
    const user = await account();
    const grant = await pairV2(user);
    const end = Math.floor(Date.now() / 60_000) * 60_000 - 4 * 60 * 60_000;
    const start = end - 30 * 60_000;
    const utcDay = new Date(end).toISOString().slice(0, 10);

    // Native walk imported first.
    const nativeEvent = {
      version: 2,
      operationId: crypto.randomUUID(),
      source: 'apple-health',
      sourceId: grant.sourceId,
      kind: 'walk',
      eventAt: new Date(start).toISOString(),
      sampleKey: sampleKeyFor(`native-overlap-${user}`),
      payload: { endAt: new Date(end).toISOString(), distanceM: 1609.344 },
    };
    const nativeRes = await postNativeEvent(grant.token, nativeEvent);
    expect(nativeRes.status).toBe(200);
    const nativeSession = await db.session.findFirstOrThrow({
      where: { userId: user, importKey: { startsWith: 'native:' } },
    });

    // Manual walk during that interval becomes a durable open review, not a
    // second session, and exact retry returns the same review.
    const manualId = crypto.randomUUID();
    const manualBody = {
      version: 2,
      kind: 'walk',
      id: manualId,
      generation: 1,
      miles: 1,
      minutes: 30,
      at: end,
      localDate: utcDay,
      timeZone: 'UTC',
      datePrecision: 'interval',
    };
    const manualRes = await post(user, manualBody);
    expect(manualRes.status).toBe(200);
    const manualJson = (await manualRes.json()) as {
      id: null;
      reviewRequired: true;
      reviewId: string;
    };
    expect(manualJson.reviewRequired).toBe(true);
    expect(manualJson.id).toBeNull();
    const review = await db.nativeHealthReview.findUniqueOrThrow({
      where: { id: manualJson.reviewId },
    });
    expect(review).toMatchObject({
      userId: user,
      kind: 'walk',
      reason: 'overlap-review',
      state: 'open',
      provenance: 'manual',
      sourceOperationId: `manual:${manualId}`,
    });
    expect(review.payload).toMatchObject({
      source: 'manual',
      existingSessionId: nativeSession.id,
      localDate: utcDay,
      timeZone: 'UTC',
      datePrecision: 'interval',
    });
    const retryManual = await post(user, manualBody);
    expect(retryManual.status).toBe(200);
    await expect(retryManual.json()).resolves.toMatchObject({
      reviewRequired: true,
      reviewId: review.id,
    });
    expect(
      await db.nativeHealthReview.count({ where: { sourceOperationId: `manual:${manualId}` } }),
    ).toBe(1);
    // Same operation ID with changed details conflicts.
    expect((await post(user, { ...manualBody, miles: 2 })).status).toBe(409);
    // No second session was created for the overlapping manual walk.
    expect(await db.session.count({ where: { userId: user } })).toBe(1);

    // Import-separately creates the manual walk once with manual provenance and
    // the captured calendar metadata; keep-existing links the existing native walk.
    mockUser.mockResolvedValue(user);
    const resolveImport = await resolveReview(
      new Request(`http://localhost/api/native/reviews/${review.id}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-account': user },
        body: JSON.stringify({
          action: 'import-separately',
          expectedRevision: 1,
          idempotencyKey: `resolve-import-${manualId}`,
        }),
      }),
      { params: Promise.resolve({ id: review.id }) },
    );
    expect(resolveImport.status).toBe(200);
    const resolved = (await resolveImport.json()) as {
      review: { state: string; linkedSessionId: string };
    };
    expect(resolved.review.state).toBe('resolved');
    const imported = await db.session.findUniqueOrThrow({
      where: { id: resolved.review.linkedSessionId },
    });
    expect(imported.importKey).toBe(`machines:walk-review:${review.id}`);
    expect(imported.notes).toBe('Daily walk');
    expect(imported).toMatchObject({
      localDate: utcDay,
      timeZone: 'UTC',
      datePrecision: 'interval',
    });
    // Exact idempotent resolution retry returns the same resolved review.
    const resolveRetry = await resolveReview(
      new Request(`http://localhost/api/native/reviews/${review.id}/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-account': user },
        body: JSON.stringify({
          action: 'import-separately',
          expectedRevision: 1,
          idempotencyKey: `resolve-import-${manualId}`,
        }),
      }),
      { params: Promise.resolve({ id: review.id }) },
    );
    expect(resolveRetry.status).toBe(200);
    await expect(resolveRetry.json()).resolves.toMatchObject({
      review: { id: review.id, state: 'resolved', resolution: 'import-separately' },
    });

    // Multiple explicit manual date-only walks on the same day are allowed
    // (manual vs manual is not treated as an overlap candidate).
    const pastDay = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
    const manualWalk = (miles: number, minutes: number, id = crypto.randomUUID()) => ({
      version: 2,
      kind: 'walk',
      id,
      generation: 1,
      miles,
      minutes,
      at: end,
      localDate: pastDay,
      timeZone: 'UTC',
      datePrecision: 'date-only',
    });
    const firstWalkId = crypto.randomUUID();
    const firstShort = await post(user, manualWalk(0.4, 6, firstWalkId));
    expect(firstShort.status).toBe(200);
    const firstShortJson = (await firstShort.json()) as { id: string };
    expect(firstShortJson.id).toBeTruthy();
    const secondShort = await post(user, manualWalk(0.5, 7));
    expect(secondShort.status).toBe(200);
    expect(((await secondShort.json()) as { id: string }).id).toBeTruthy();
    expect(
      await db.session.count({
        where: {
          userId: user,
          localDate: pastDay,
          importKey: { startsWith: 'machines:' },
        },
      }),
    ).toBe(2);
    // Replay is idempotent; changed content conflicts.
    await expect((await post(user, manualWalk(0.4, 6, firstWalkId))).json()).resolves.toEqual(
      firstShortJson,
    );
    expect((await post(user, manualWalk(0.4, 8, firstWalkId))).status).toBe(409);

    // Native-after-manual: a measured native walk on the same local day as a
    // manual date-only walk uses the manual entry's captured zone, producing a
    // review rather than silently merging or adding a duplicate.
    const zone = 'America/Los_Angeles';
    const zoneDay = new Date(Date.now() - 9 * 86_400_000).toISOString().slice(0, 10);
    const instant = Date.UTC(
      Number(zoneDay.slice(0, 4)),
      Number(zoneDay.slice(5, 7)) - 1,
      Number(zoneDay.slice(8, 10)),
      20,
      0,
      0,
    );
    const manualZoneId = crypto.randomUUID();
    const manualZoneWalk = await post(user, {
      version: 2,
      kind: 'walk',
      id: manualZoneId,
      generation: 1,
      miles: 0.3,
      minutes: 5,
      at: Date.now() - 1000,
      localDate: zonedDay(zone, instant),
      timeZone: zone,
      datePrecision: 'date-only',
    });
    expect(manualZoneWalk.status).toBe(200);
    const manualZoneSessionId = ((await manualZoneWalk.json()) as { id: string }).id;
    const manualZoneDay = zonedDay(zone, instant);
    const usDay = new Date(instant);
    expect(manualZoneDay).toBe(
      `${usDay.getUTCFullYear()}-${String(usDay.getUTCMonth() + 1).padStart(2, '0')}-${String(usDay.getUTCDate()).padStart(2, '0')}`,
    );
    const nativeAfterManual = await postNativeEvent(grant.token, {
      version: 2,
      operationId: crypto.randomUUID(),
      source: 'apple-health',
      sourceId: grant.sourceId,
      kind: 'walk',
      eventAt: new Date(instant).toISOString(),
      sampleKey: sampleKeyFor(`native-after-manual-${user}`),
      payload: {
        endAt: new Date(instant + 20 * 60_000).toISOString(),
        distanceM: 1200,
      },
    });
    expect(nativeAfterManual.status).toBe(200);
    const nativeAfterJson = (await nativeAfterManual.json()) as {
      receipt: { status: string; reason?: string; reviewId?: string };
      reviewDurablyStored?: boolean;
    };
    expect(nativeAfterJson.receipt).toMatchObject({
      status: 'review-required',
      reason: 'overlap-review',
    });
    expect(nativeAfterJson.reviewDurablyStored).toBe(true);
    const nativeReview = await db.nativeHealthReview.findUniqueOrThrow({
      where: { id: nativeAfterJson.receipt.reviewId! },
    });
    expect(nativeReview.payload).toMatchObject({
      existingSessionId: manualZoneSessionId,
    });
    // No automatic deletion/merge of the manual walk and no duplicate session.
    expect(await db.session.findUnique({ where: { id: manualZoneSessionId } })).not.toBeNull();
  });
  it('Phase 6: same manual review UUID is isolated by owner even for identical payloads', async () => {
    const a = await account();
    const b = await account();
    const end = Date.now() - 120_000;
    const start = end - 15 * 60_000;
    for (const user of [a, b]) {
      const grant = await pairV2(user);
      const result = await postNativeEvent(grant.token, {
        version: 2,
        operationId: crypto.randomUUID(),
        source: 'apple-health',
        sourceId: grant.sourceId,
        kind: 'walk',
        eventAt: new Date(start).toISOString(),
        sampleKey: sampleKeyFor(`phase6-scope-${user}`),
        payload: { endAt: new Date(end).toISOString(), distanceM: 1200 },
      });
      expect(result.status).toBe(200);
    }
    const body = {
      version: 2,
      kind: 'walk',
      id: crypto.randomUUID(),
      generation: 1,
      miles: 0.75,
      minutes: 15,
      at: end,
      localDate: new Date(end).toISOString().slice(0, 10),
      timeZone: 'UTC',
      datePrecision: 'interval',
    };
    const first = await post(a, body);
    const second = await post(b, body);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const aa = (await first.json()) as {
      reviewId: string;
      review: { payload: { existingSessionId: string } };
    };
    const bb = (await second.json()) as {
      reviewId: string;
      review: { payload: { existingSessionId: string } };
    };
    expect(bb.reviewId).not.toBe(aa.reviewId);
    expect(bb.review.payload.existingSessionId).not.toBe(aa.review.payload.existingSessionId);
    expect(
      await db.nativeHealthReview.count({ where: { sourceOperationId: `manual:${body.id}` } }),
    ).toBe(2);
    await expect((await post(a, body)).json()).resolves.toMatchObject({ reviewId: aa.reviewId });
    await expect((await post(b, body)).json()).resolves.toMatchObject({ reviewId: bb.reviewId });
  });

  it('Phase 6: known existing walk must still belong to the owner when resolving a review', async () => {
    const a = await account();
    const b = await account();
    const foreign = await db.session.create({
      data: { userId: b, startedAt: new Date(), finishedAt: new Date(), freestyle: true },
    });
    const review = await db.nativeHealthReview.create({
      data: {
        userId: a,
        instanceId: 'synthetic-foreign-reference',
        kind: 'walk',
        reason: 'overlap-review',
        payload: { existingSessionId: foreign.id },
        state: 'open',
        revision: 1,
      },
    });
    mockUser.mockResolvedValue(a);
    const response = await resolveReview(
      jsonRequest(
        `http://localhost/api/native/reviews/${review.id}/resolve`,
        {
          action: 'keep-existing',
          expectedRevision: 1,
          idempotencyKey: crypto.randomUUID(),
        },
        { 'x-account': a },
      ),
      { params: Promise.resolve({ id: review.id }) },
    );
    expect(response.status).toBe(409);
    expect(await db.nativeHealthReview.findUnique({ where: { id: review.id } })).toMatchObject({
      state: 'open',
      linkedSessionId: null,
    });
  });
});
