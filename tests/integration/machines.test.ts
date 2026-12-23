import { it, expect, vi } from 'vitest';
import { db } from '@/lib/db';
import { getCurrentUserId } from '@/lib/auth';
import { POST } from '@/app/api/machines/route';
import { POST as postSetup } from '@/app/api/machines/setup/route';
import { POST as postBodyweight } from '@/app/api/bodyweight/route';
import { POST as postMeasurement } from '@/app/api/measurements/route';
import { GET as getBackup, POST as postBackup } from '@/app/api/backup/route';
import { loadMachineSnapshot } from '@/lib/machines-server';
import { machineKey, stations, suggestion } from '@/lib/machines';

vi.mock('@/lib/auth', () => ({ getCurrentUserId: vi.fn() }));

async function account(email = 'fixture@example.invalid') {
  const u = await db.user.create({
    data: { email, passwordHash: 'fixture' },
  });
  vi.mocked(getCurrentUserId).mockResolvedValue(u.id);
  return u.id;
}

function post(user: string, body: unknown, path = 'machines') {
  return POST(
    new Request(`http://localhost/api/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': user },
      body: JSON.stringify(body),
    }),
  );
}

function setupReq(user: string, body: unknown) {
  return postSetup(
    new Request('http://localhost/api/machines/setup', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': user },
      body: JSON.stringify(body),
    }),
  );
}

function liftSet(station: (typeof stations)[number]['id'], patch: Record<string, unknown> = {}) {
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

function fullLift(overrides: (index: number) => Record<string, unknown> = () => ({})) {
  const at = Date.now() - 5000;
  return stations.flatMap((station, index) =>
    [0, 1].map((setIndex) =>
      liftSet(station.id, { at: at + index, ...overrides(index * 2 + setIndex) }),
    ),
  );
}

const walkBody = () => ({
  kind: 'walk' as const,
  miles: 1,
  minutes: 20,
  id: crypto.randomUUID(),
  at: Date.now(),
});

it('rejects stale accounts and unauthenticated requests', async () => {
  const id = await account();
  expect((await post('wrong', walkBody())).status).toBe(403);
  expect((await setupReq('wrong', { station: 'leg-press', variant: 'standard' })).status).toBe(403);
  vi.mocked(getCurrentUserId).mockResolvedValue(null);
  expect((await post(id, walkBody())).status).toBe(401);
  expect((await setupReq(id, { station: 'leg-press', variant: 'standard' })).status).toBe(401);
});

it('replays a saved walk without counting twice and rejects changed content', async () => {
  const id = await account();
  const walk = walkBody();
  const first = await post(id, walk);
  expect(first.ok).toBe(true);
  const firstJson = (await first.json()) as { id: string };
  const replay = await post(id, walk);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual({ id: firstJson.id });
  expect(await db.session.count()).toBe(1);

  const sets = await db.set.findMany();
  expect(sets).toHaveLength(1);
  expect(sets[0]?.distanceM).toBeCloseTo(1609.344, 3);
  expect(sets[0]?.durationSec).toBe(1200);
  expect(new Date(sets[0]!.completedAt).getTime()).toBe(walk.at);
  const session = await db.session.findFirst();
  expect(session?.startedAt.getTime()).toBe(walk.at - 20 * 60_000);
  expect(session?.finishedAt?.getTime()).toBe(walk.at);

  const mutated = await post(id, { ...walk, miles: 2 });
  expect(mutated.status).toBe(409);
  expect(await db.session.count()).toBe(1);
  expect(await db.set.count()).toBe(1);
});

it('stores 16 sets and eight ordered exercise links in standard history', async () => {
  const id = await account();
  const at = Date.now() - 5000;
  const sets = stations.flatMap((s) =>
    [0, 1].map(() => ({
      station: s.id,
      variant: 'standard' as const,
      machineNumber: '',
      lb: 50,
      reps: 10,
      easy: true as const,
      at,
    })),
  );
  const body = { kind: 'lift', id: crypto.randomUUID(), sets };
  expect((await post(id, body)).ok).toBe(true);
  expect(await db.sessionExercise.count()).toBe(8);
  expect(await db.set.count()).toBe(16);
  expect(await db.exercise.count()).toBe(8);

  const exercises = await db.sessionExercise.findMany({ orderBy: { order: 'asc' } });
  expect(exercises.map((e) => e.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  const stored = await db.set.findFirst();
  expect(stored?.weight).toBeCloseTo(22.6796185, 5);
  expect(stored?.rir).toBe(2);
  expect(stored?.notes).toBeNull();

  const session = await db.session.findFirst({ include: { sets: true } });
  expect(session?.gymId).not.toBeNull();
  expect(session?.importFingerprint).toHaveLength(64);
  expect(session?.sets.every((s) => s.gymEquipmentId != null)).toBe(true);
  expect(session?.sets.every((s) => s.equipmentNameSnapshot != null)).toBe(true);

  // Identical replay returns the same session; changed replay conflicts.
  const replay = await post(id, body);
  expect(replay.status).toBe(200);
  expect(await db.session.count()).toBe(1);
  const changed = { ...body, sets: body.sets.map((s, i) => (i === 0 ? { ...s, reps: 11 } : s)) };
  expect((await post(id, changed)).status).toBe(409);
  expect(await db.set.count()).toBe(16);
});

it('rolls back mixed variants of a single station', async () => {
  const id = await account();
  const at = Date.now() - 5000;
  const sets = [
    liftSet('leg-press', { variant: 'standard', at }),
    liftSet('leg-press', { variant: 'alternative', at }),
  ];
  expect((await post(id, { kind: 'lift', id: crypto.randomUUID(), sets })).status).toBe(400);
  expect(await db.session.count()).toBe(0);
  expect(await db.exercise.count()).toBe(0);
  expect(await db.gym.count()).toBe(0);
});

it('rejects invalid lifts without partial writes', async () => {
  const id = await account();
  const bad = [
    [liftSet('not-a-station' as never)],
    [liftSet('leg-press', { variant: 'nope' })],
    [liftSet('leg-press', { reps: 101 })],
    [liftSet('leg-press', { reps: 0 })],
    [liftSet('leg-press', { lb: -5 })],
    [liftSet('leg-press', { lb: 0 })],
    [liftSet('leg-press', { lb: 5000 })],
    [liftSet('leg-press', { at: Date.now() + 10 * 60_000 })],
    [liftSet('leg-press', { station: 'Leg press' as never })],
    [liftSet('leg-press'), liftSet('leg-press'), liftSet('leg-press')],
    [liftSet('leg-press', { machineNumber: 'toolong!' })],
    [
      liftSet('leg-press', { at: Date.now() - 60_000 }),
      liftSet('chest-press', { at: Date.now() - 120_000 }),
    ],
    [
      liftSet('leg-press', { at: Date.now() - 25 * 60 * 60_000 }),
      liftSet('chest-press', { at: Date.now() - 1000 }),
    ],
    [],
  ];
  for (const sets of bad) {
    const res = await post(id, { kind: 'lift', id: crypto.randomUUID(), sets });
    expect(res.status, JSON.stringify(sets).slice(0, 120)).toBe(400);
  }
  expect(await db.session.count()).toBe(0);
  expect(await db.exercise.count()).toBe(0);
  expect(await db.gym.count()).toBe(0);
});

it('creates a single session under simultaneous identical requests', async () => {
  const id = await account();
  const body = walkBody();
  const results = await Promise.all([post(id, body), post(id, body), post(id, body)]);
  expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
  const ids = await Promise.all(results.map((r) => r.json()));
  expect(new Set(ids.map((x: { id: string }) => x.id)).size).toBe(1);
  expect(await db.session.count()).toBe(1);
  expect(await db.set.count()).toBe(1);
});

it('serializes simultaneous lift requests and rejects a conflicting replay', async () => {
  const id = await account();
  const at = Date.now() - 5000;
  const sets = stations.flatMap((s) => [0, 1].map(() => liftSet(s.id, { at })));
  const body = { kind: 'lift', id: crypto.randomUUID(), sets };
  const changed = {
    ...body,
    sets: body.sets.map((s, i) => (i === 0 ? { ...s, lb: 55 } : s)),
  };
  const [a, b, c] = await Promise.all([post(id, body), post(id, body), post(id, changed)]);
  expect(a.status).toBe(200);
  expect(b.status).toBe(200);
  expect(c.status).toBe(409);
  expect(await db.session.count()).toBe(1);
  expect(await db.set.count()).toBe(16);
  expect(await db.exercise.count()).toBe(8);
});

it('accepted stale drafts older than a day so recovery never strands data', async () => {
  const id = await account();
  const at = Date.now() - 2 * 24 * 60 * 60_000;
  const body = {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [liftSet('leg-press', { at }), liftSet('leg-press', { at: at + 90_000 })],
  };
  expect((await post(id, body)).ok).toBe(true);
  const snapshot = await loadMachineSnapshot(id);
  expect(snapshot.weekSessions).toHaveLength(1);
  expect(snapshot.weekSessions[0]!.at).toBe(at);
  // Two sets in the finished session are the previous result for the machine.
  const previous = snapshot.previous.find((p) => p.key === machineKey('leg-press', 'standard', ''));
  expect(previous?.sets).toHaveLength(2);
  // Unconfirmed effort is stored as unknown (no invented RIR), never easy.
  expect(previous?.sets[0]).toMatchObject({ lb: 50, reps: 10, easy: null });
});

it('keeps one-set partial history as previous load data that holds the load', async () => {
  const id = await account('partial-prev@example.invalid');
  const at = Date.now() - 5000;
  const body = {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [liftSet('leg-press', { lb: 60, reps: 12, easy: true, at })],
  };
  expect((await post(id, body)).ok).toBe(true);
  const snapshot = await loadMachineSnapshot(id);
  const previous = snapshot.previous.find((p) => p.key === machineKey('leg-press', 'standard', ''));
  expect(previous?.sets).toHaveLength(1);
  expect(previous?.sets[0]).toMatchObject({ lb: 60, reps: 12, easy: true });
  // Partial history never unlocks an increase: a configured step still holds.
  expect(suggestion(previous!.sets, 5)).toEqual({ lb: 60, up: false, stepLb: null });
});

it('keeps physical machines, variants and accounts separate', async () => {
  const userA = await account('a@example.invalid');
  const userB = await account('b@example.invalid');
  const actAs = (userId: string) => vi.mocked(getCurrentUserId).mockResolvedValue(userId);
  actAs(userA);

  // Variant-specific setup on the default machine.
  const legA = await setupReq(userA, {
    station: 'leg-press',
    variant: 'standard',
    seat: '4',
    adjustments: 'Pad 2',
    stepLb: 5,
    stackPinsLb: [50, 55, 60],
  });
  expect(legA.status).toBe(200);
  const legAJson = (await legA.json()) as {
    setup: {
      key: string;
      seat: string;
      stepLb: number;
      stackPinsLb: number[];
      equipmentId: string;
    };
    previous: unknown;
  };
  expect(legAJson.setup.key).toBe('leg-press:standard:');
  expect(legAJson.setup.seat).toBe('4');
  expect(legAJson.setup.stepLb).toBe(5);
  expect(legAJson.setup.stackPinsLb).toEqual([50, 55, 60]);
  expect(legAJson.previous).toBeNull();

  // Alternative variant starts blank and has its own row.
  const altA = await setupReq(userA, {
    station: 'leg-press',
    variant: 'alternative',
    seat: '7',
    stepLb: 10,
  });
  expect(altA.status).toBe(200);
  const altAJson = (await altA.json()) as {
    setup: { key: string; seat: string; stepLb: number; equipmentId: string };
  };
  expect(altAJson.setup.key).toBe('leg-press:alternative:');
  expect(altAJson.setup.equipmentId).not.toBe(legAJson.setup.equipmentId);

  // Second physical copy has its own key and config.
  const secondCopy = await setupReq(userA, {
    station: 'leg-press',
    variant: 'standard',
    machineNumber: '2',
    seat: '6',
    stepLb: 10,
  });
  const secondJson = (await secondCopy.json()) as {
    setup: { key: string; seat: string; equipmentId: string; name: string };
  };
  expect(secondJson.setup.key).toBe('leg-press:standard:2');
  expect(secondJson.setup.seat).toBe('6');
  expect(secondJson.setup.equipmentId).not.toBe(legAJson.setup.equipmentId);
  expect(secondJson.setup.name).toContain('#2');

  // Default machine setup stays untouched.
  const after = await setupReq(userA, {
    station: 'leg-press',
    variant: 'standard',
    seat: '4',
    adjustments: 'Pad 2',
    stepLb: 5,
    stackPinsLb: [50, 55, 60],
  });
  const afterJson = (await after.json()) as { setup: { seat: string; equipmentId: string } };
  expect(afterJson.setup.seat).toBe('4');
  expect(afterJson.setup.equipmentId).toBe(legAJson.setup.equipmentId);
  expect(await db.gymEquipment.count({ where: { gym: { userId: userA } } })).toBe(3);

  // Log the same machine-number-2 variant on A, with easy sets at 12 reps.
  const at = Date.now() - 5000;
  const bodyA = {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [0, 1].map(() =>
      liftSet('leg-press', { machineNumber: '2', lb: 50, reps: 12, easy: true, at }),
    ),
  };
  expect((await post(userA, bodyA)).ok).toBe(true);
  const machine2Equipment = await db.gymEquipment.findFirst({
    where: { id: secondJson.setup.equipmentId },
  });
  const stored = await db.set.findMany({ where: { session: { userId: userA } } });
  expect(stored.every((s) => s.gymEquipmentId === machine2Equipment?.id)).toBe(true);

  const snapshotA = await loadMachineSnapshot(userA);
  const prev2 = snapshotA.previous.find((p) => p.key === 'leg-press:standard:2');
  expect(prev2?.sets).toHaveLength(2);
  expect(prev2?.sets[0]).toMatchObject({ lb: 50, reps: 12, easy: true });
  // Other physical machines have no previous history yet.
  expect(snapshotA.previous.find((p) => p.key === 'leg-press:standard:')).toBeUndefined();
  expect(snapshotA.previous.find((p) => p.key === 'leg-press:alternative:')).toBeUndefined();

  // Account B cannot see A's setups, history or equipment.
  const snapshotB = await loadMachineSnapshot(userB);
  expect(snapshotB.setups).toHaveLength(0);
  expect(snapshotB.previous).toHaveLength(0);
  expect(snapshotB.weekSessions).toHaveLength(0);

  actAs(userB);
  const setupB = await setupReq(userB, {
    station: 'leg-press',
    variant: 'standard',
    seat: '1',
  });
  const setupBJson = (await setupB.json()) as { setup: { equipmentId: string; seat: string } };
  expect(setupBJson.setup.equipmentId).not.toBe(legAJson.setup.equipmentId);
  expect(setupBJson.setup.seat).toBe('1');
  expect(await db.gymEquipment.count({ where: { machineKey: { not: null } } })).toBe(4);
});

it('keeps sessions with the structured effort and variant identity of each set', async () => {
  const id = await account();
  const at = Date.now() - 5000;
  const body = {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [
      liftSet('lat-pulldown', { variant: 'alternative', lb: 70, reps: 12, easy: true, at }),
      liftSet('lat-pulldown', {
        variant: 'alternative',
        lb: 70,
        reps: 12,
        easy: null,
        at: at + 1000,
      }),
    ],
  };
  expect((await post(id, body)).ok).toBe(true);
  const sets = await db.set.findMany({ orderBy: { completedAt: 'asc' } });
  expect(sets.map((s) => s.rir)).toEqual([2, null]);
  expect(sets.every((s) => s.notes === null)).toBe(true);
  const exercise = await db.exercise.findFirst();
  expect(exercise?.machineKey).toBe('lat-pulldown:alternative');
  expect(exercise?.name).toBe('Neutral-grip pulldown');
  const snapshot = await loadMachineSnapshot(id);
  const previous = snapshot.previous.find((p) => p.key === 'lat-pulldown:alternative:');
  expect(previous?.sets.map((s) => s.easy)).toEqual([true, null]);
});

it('refuses a Walking name owned by a non-cardio exercise', async () => {
  const id = await account();
  await db.exercise.create({
    data: { userId: id, name: 'Walking', muscleGroup: 'OTHER', category: 'ISOLATION' },
  });
  const res = await post(id, walkBody());
  expect(res.status).toBe(409);
  expect(await db.session.count()).toBe(0);
});

it('guards bodyweight and measurements against a stale account header', async () => {
  const userA = await account('bw-a@example.invalid');
  const userB = await account('bw-b@example.invalid');

  const stale = await postBodyweight(
    new Request('http://localhost/api/bodyweight', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': userA },
      body: JSON.stringify({ weightKg: 90.718474 }),
    }),
  );
  // Current mocked session is user B while the tab says A: refused.
  expect(stale.status).toBe(403);
  expect(await db.bodyweightEntry.count()).toBe(0);

  const staleMeasurement = await postMeasurement(
    new Request('http://localhost/api/measurements', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': userA },
      body: JSON.stringify({ site: 'WAIST', valueCm: 101.6 }),
    }),
  );
  expect(staleMeasurement.status).toBe(403);
  expect(await db.bodyMeasurement.count()).toBe(0);

  vi.mocked(getCurrentUserId).mockResolvedValue(userB);
  const ok = await postBodyweight(
    new Request('http://localhost/api/bodyweight', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': userB },
      body: JSON.stringify({ weightKg: 90.718474 }),
    }),
  );
  expect(ok.status).toBe(201);
  const okMeasurement = await postMeasurement(
    new Request('http://localhost/api/measurements', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': userB },
      body: JSON.stringify({ site: 'WAIST', valueCm: 101.6 }),
    }),
  );
  expect(okMeasurement.status).toBe(201);
  expect((await db.bodyweightEntry.findFirst())?.userId).toBe(userB);
  expect((await db.bodyMeasurement.findFirst())?.userId).toBe(userB);
});

it('rejects duplicate or invalid stack pins and never adopts equipment by display name', async () => {
  const id = await account('pins@example.invalid');
  // Create the gym and an alternative-variant record first.
  const alt = await setupReq(id, {
    station: 'leg-press',
    variant: 'alternative',
    seat: '2',
  });
  expect(alt.status).toBe(200);
  const gym = await db.gym.findFirstOrThrow({ where: { userId: id } });
  // A hand-created Settings item that happens to share the translated name.
  const manual = await db.gymEquipment.create({
    data: { gymId: gym.id, name: 'Leg press', equipmentType: 'MACHINE' },
  });

  const ok = await setupReq(id, {
    station: 'leg-press',
    variant: 'standard',
    seat: '4',
    stackPinsLb: [50, 55, 60],
  });
  expect(ok.status).toBe(200);
  const okJson = (await ok.json()) as { setup: { equipmentId: string; stackPinsLb: number[] } };
  expect(okJson.setup.equipmentId).not.toBe(manual.id);
  expect(okJson.setup.stackPinsLb).toEqual([50, 55, 60]);
  const untouched = await db.gymEquipment.findUniqueOrThrow({ where: { id: manual.id } });
  expect(untouched.machineKey).toBeNull();

  for (const stackPinsLb of [[50, 50], [50, 55, 55], [-5], [0], [1200]]) {
    const bad = await setupReq(id, {
      station: 'leg-press',
      variant: 'standard',
      seat: '4',
      stackPinsLb,
    });
    expect(bad.status, JSON.stringify(stackPinsLb)).toBe(400);
  }
});

it('stores a walk on its editable event date and refuses future dates', async () => {
  const id = await account('walkdate@example.invalid');
  const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
  const saved = await post(id, { ...walkBody(), at: twoDaysAgo });
  expect(saved.status).toBe(200);
  const session = await db.session.findFirstOrThrow({
    where: { userId: id, finishedAt: { not: null } },
    include: { sets: true },
  });
  expect(session.finishedAt?.getTime()).toBe(twoDaysAgo);
  expect(session.sets[0]?.completedAt.getTime()).toBe(twoDaysAgo);

  const future = await post(id, { ...walkBody(), at: Date.now() + 60 * 60 * 1000 });
  expect(future.status).toBe(400);
  expect(await db.session.count({ where: { userId: id } })).toBe(1);
});

it('keeps machine setup and identity through a backup export and restore (v19)', async () => {
  const id = await account('machine-backup@example.invalid');
  const saved = await setupReq(id, {
    station: 'leg-press',
    variant: 'standard',
    seat: '4',
    adjustments: 'Feet mid-plate',
    stepLb: 5,
    stackPinsLb: [50, 55, 60],
  });
  expect(saved.status).toBe(200);
  const at = Date.now() - 5000;
  const lift = await post(id, {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [0, 1].map(() => liftSet('leg-press', { lb: 50, reps: 12, easy: true, at })),
  });
  expect(lift.ok).toBe(true);

  vi.mocked(getCurrentUserId).mockResolvedValue(id);
  const exported = await getBackup();
  expect(exported.status).toBe(200);
  const dump = (await exported.json()) as Record<string, unknown>;
  expect(dump.version).toBe(22);
  const gyms = dump.gyms as Array<{ equipment: Array<Record<string, unknown>> }>;
  const equipment = gyms[0]!.equipment.find((item) => item.machineKey === 'leg-press:standard:');
  expect(equipment).toMatchObject({
    seatPosition: '4',
    setupNotes: 'Feet mid-plate',
    weightOptions: expect.arrayContaining([expect.any(Number)]),
  });
  expect((equipment!.weightOptions as number[]).length).toBe(3);
  const exercises = dump.exercises as Array<Record<string, unknown>>;
  expect(exercises.find((exercise) => exercise.machineKey === 'leg-press:standard')).toBeTruthy();

  // Restore into a fresh account through the real import route.
  const idB = await account('machine-backup-restore@example.invalid');
  vi.mocked(getCurrentUserId).mockResolvedValue(idB);
  const restored = await postBackup(
    new Request('http://localhost/api/backup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ payload: dump, confirmReplace: true }),
    }),
  );
  expect(restored.status).toBe(200);
  const restoredEquipment = await db.gymEquipment.findFirstOrThrow({
    where: { gym: { userId: idB }, machineKey: 'leg-press:standard:' },
  });
  expect(restoredEquipment.seatPosition).toBe('4');
  expect(restoredEquipment.setupNotes).toBe('Feet mid-plate');
  expect(restoredEquipment.machineStation).toBe('leg-press');
  expect(restoredEquipment.machineVariant).toBe('standard');
  expect(restoredEquipment.machineNumber).toBe('');
  expect(restoredEquipment.weightOptions).toHaveLength(3);
  const restoredExercise = await db.exercise.findFirstOrThrow({
    where: { userId: idB, machineKey: 'leg-press:standard' },
  });
  expect(restoredExercise.name).toBe('Leg press');
  const snapshotB = await loadMachineSnapshot(idB);
  expect(snapshotB.setups.some((setup) => setup.key === 'leg-press:standard:')).toBe(true);
  expect(snapshotB.previous.find((p) => p.key === 'leg-press:standard:')?.sets).toHaveLength(2);
});

it('returns a receipt only for an owned operation and never reveals a foreign one', async () => {
  const { GET: getReceipt } = await import('@/app/api/machines/receipt/route');
  const owner = await account('receipt-owner@example.invalid');
  const other = await account('receipt-other@example.invalid');
  vi.mocked(getCurrentUserId).mockResolvedValue(owner);
  const id = crypto.randomUUID();
  const saved = await post(owner, {
    kind: 'lift',
    id,
    sets: [
      liftSet('leg-press', { lb: 50, reps: 10, easy: null, effort: null, at: Date.now() - 4000 }),
    ],
  });
  expect(saved.status).toBe(200);
  const { id: sessionId } = (await saved.json()) as { id: string };

  const request = (opId: string, accountId: string | null) =>
    getReceipt(
      new Request(`http://localhost/api/machines/receipt?opId=${encodeURIComponent(opId)}`, {
        headers: accountId ? { 'x-account': accountId } : {},
      }),
    );

  vi.mocked(getCurrentUserId).mockResolvedValue(owner);
  const owned = await request(id, owner);
  expect(owned.status).toBe(200);
  const ownedJson = (await owned.json()) as {
    status: string;
    opId: string;
    sessionId: string;
    fingerprint: string;
  };
  expect(ownedJson).toMatchObject({ status: 'confirmed', opId: id, sessionId });
  expect(ownedJson.fingerprint).toMatch(/^[a-f0-9]{64}$/);

  vi.mocked(getCurrentUserId).mockResolvedValue(other);
  const foreign = await request(id, other);
  expect(foreign.status).toBe(200);
  await expect(foreign.json()).resolves.toEqual({
    status: 'not-found',
    state: 'not_found',
    opId: id,
  });

  vi.mocked(getCurrentUserId).mockResolvedValue(owner);
  const missing = await request(crypto.randomUUID(), owner);
  await expect(missing.json()).resolves.toMatchObject({ status: 'not-found' });
  expect((await request('not-a-uuid', owner)).status).toBe(400);
  expect((await request(id, other)).status).toBe(403);
});

it('amends a finished set with a stale-edit guard and keeps the creation fingerprint idempotent', async () => {
  const { PATCH } = await import('@/app/api/sets/[id]/route');
  const { lbToKg, kgToLb } = await import('@/lib/machines');
  const owner = await account('amend-owner@example.invalid');
  const other = await account('amend-other@example.invalid');
  vi.mocked(getCurrentUserId).mockResolvedValue(owner);
  const opId = crypto.randomUUID();
  const at = Date.now() - 5000;
  const originalBody = {
    kind: 'lift',
    id: opId,
    sets: [
      liftSet('leg-press', { lb: 50, reps: 10, easy: null, effort: null, at }),
      liftSet('leg-press', { lb: 50, reps: 10, easy: null, effort: null, at: at + 1 }),
    ],
  };
  const created = await post(owner, originalBody);
  expect(created.status).toBe(200);
  const { id: sessionId } = (await created.json()) as { id: string };
  const before = await db.session.findUniqueOrThrow({ where: { id: sessionId } });
  const sets = await db.set.findMany({
    where: { sessionId },
    orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
  });
  const target = sets[0]!;
  const patch = (body: unknown, userId = owner) => {
    vi.mocked(getCurrentUserId).mockResolvedValue(userId);
    return PATCH(
      new Request(`http://localhost/api/sets/${target.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: target.id }) },
    );
  };
  const expected = { weight: target.weight, reps: target.reps, rir: target.rir };

  // Matching expected values amend successfully.
  const amended = await patch({
    weight: lbToKg(55),
    reps: 12,
    rir: 2,
    amend: true,
    expected,
  });
  expect(amended.status).toBe(200);
  // The same stale token can no longer overwrite the row.
  const stale = await patch({
    weight: lbToKg(45),
    reps: 9,
    rir: 1,
    amend: true,
    expected,
  });
  expect(stale.status).toBe(409);
  let stored = await db.set.findUniqueOrThrow({ where: { id: target.id } });
  expect(kgToLb(stored.weight)).toBeCloseTo(55, 4);
  expect(stored.reps).toBe(12);
  expect(stored.rir).toBe(2);

  // Legacy callers without an expected token still work.
  const legacy = await patch({ weight: lbToKg(56), reps: 11, rir: 1, amend: true });
  expect(legacy.status).toBe(200);

  // Another account can never amend the set.
  const foreign = await patch(
    {
      weight: lbToKg(40),
      reps: 8,
      rir: 0,
      amend: true,
      expected: { weight: lbToKg(56), reps: 11, rir: 1 },
    },
    other,
  );
  expect(foreign.status).toBe(404);

  // Retrying the original finish returns the same session and never reverts
  // the accepted amendment; the immutable creation fingerprint is unchanged.
  vi.mocked(getCurrentUserId).mockResolvedValue(owner);
  const replay = await post(owner, originalBody);
  expect(replay.status).toBe(200);
  await expect(replay.json()).resolves.toEqual({ id: sessionId });
  const after = await db.session.findUniqueOrThrow({ where: { id: sessionId } });
  expect(after.importFingerprint).toBe(before.importFingerprint);
  stored = await db.set.findUniqueOrThrow({ where: { id: target.id } });
  expect(kgToLb(stored.weight)).toBeCloseTo(56, 4);
  expect(stored.reps).toBe(11);
  expect(stored.rir).toBe(1);
});

it('validates and persists plan preferences per account through the real API', async () => {
  const { GET: getPrefs, PUT: putPrefs } = await import('@/app/api/machines/preferences/route');
  const a = await account('prefs-a@example.invalid');
  const b = await account('prefs-b@example.invalid');
  vi.mocked(getCurrentUserId).mockResolvedValue(a);
  const getReq = (user: string) =>
    getPrefs(
      new Request('http://localhost/api/machines/preferences', { headers: { 'x-account': user } }),
    );
  const putReq = (user: string, body: unknown) =>
    putPrefs(
      new Request('http://localhost/api/machines/preferences', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-account': user },
        body: JSON.stringify(body),
      }),
    );

  const defaults = await getReq(a);
  expect(defaults.status).toBe(200);
  await expect(defaults.json()).resolves.toMatchObject({
    preferences: {
      schemaVersion: 1,
      trainingDays: [1, 3, 5],
      walkGoalEnabled: false,
      weightUnit: 'LB',
    },
  });
  expect((await getReq(b)).status).toBe(403);

  const valid = {
    schemaVersion: 1,
    trainingDays: [6, 2],
    walkGoalEnabled: true,
    walkGoalMeters: 3218.688,
    weightUnit: 'KG',
    preferredVariants: { 'leg-press': 'alternative' },
    preferredMachines: { 'leg-press:alternative': '2' },
    stationOrder: [
      'seated-row',
      'leg-press',
      'chest-press',
      'lat-pulldown',
      'seated-leg-curl',
      'shoulder-press',
      'biceps-curl',
      'triceps-extension',
    ],
  };
  const saved = await putReq(a, { preferences: valid });
  expect(saved.status).toBe(200);
  await expect(saved.json()).resolves.toMatchObject({
    preferences: { ...valid, trainingDays: [2, 6] },
  });

  // Another account still sees its own defaults, never A's preferences.
  vi.mocked(getCurrentUserId).mockResolvedValue(b);
  await expect((await getReq(b)).json()).resolves.toMatchObject({
    preferences: { trainingDays: [1, 3, 5], weightUnit: 'LB', preferredVariants: {} },
  });

  vi.mocked(getCurrentUserId).mockResolvedValue(a);
  expect((await putReq(a, { preferences: { ...valid, walkGoalMeters: 1 } })).status).toBe(400);
  expect((await putReq(a, { preferences: { ...valid, stationOrder: ['leg-press'] } })).status).toBe(
    400,
  );
  expect((await putReq(a, { preferences: { ...valid, weightUnit: 'STONE' } })).status).toBe(400);
  const after = await getPrefs(
    new Request('http://localhost/api/machines/preferences', { headers: { 'x-account': a } }),
  );
  await expect(after.json()).resolves.toMatchObject({
    preferences: { weightUnit: 'KG', trainingDays: [2, 6], walkGoalMeters: 3218.688 },
  });
});

it('derives progress only from the owner’s actual sets, grouped by exact machine and re-derived after edits/deletes', async () => {
  const { loadMachineProgress } = await import('@/lib/machines-progress-server');
  const owner = await account('progress-owner@example.invalid');
  const other = await account('progress-other@example.invalid');
  vi.mocked(getCurrentUserId).mockResolvedValue(owner);
  const day = 24 * 60 * 60 * 1000;
  const at1 = Date.now() - 3 * day;
  const at2 = Date.now() - 1 * day;
  const first = await post(owner, {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [
      liftSet('leg-press', { lb: 50, reps: 10, easy: null, effort: null, at: at1 }),
      liftSet('leg-press', { lb: 55, reps: 8, easy: true, effort: true, at: at1 + 1000 }),
    ],
  });
  expect(first.status).toBe(200);
  const second = await post(owner, {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [
      liftSet('leg-press', { lb: 60, reps: 8, easy: null, effort: null, at: at2 }),
      liftSet('chest-press', {
        variant: 'standard',
        lb: 35,
        reps: 12,
        easy: null,
        effort: null,
        at: at2 + 1000,
      }),
    ],
  });
  expect(second.status).toBe(200);
  const third = await post(owner, {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [
      liftSet('chest-press', {
        variant: 'alternative',
        machineNumber: '2',
        lb: 40,
        reps: 12,
        easy: null,
        effort: null,
        at: at2 + 2000,
      }),
    ],
  });
  expect(third.status).toBe(200);
  // A walk stored in a separate session is never mixed into machine totals.
  const walk = await post(owner, walkBody());
  expect(walk.status).toBe(200);

  const data = await loadMachineProgress(owner);
  expect(data.machines.map((group) => group.equipmentId)).toHaveLength(3);
  expect(data.machines.map((group) => group.key.startsWith('equipment:'))).toEqual([
    true,
    true,
    true,
  ]);
  expect(data.machines.map((group) => group.unknown)).toEqual([false, false, false]);
  expect(data.machines.map((group) => group.station)).toEqual([
    'leg-press',
    'chest-press',
    'chest-press',
  ]);
  expect(data.machines.map((group) => group.variant)).toEqual([
    'standard',
    'standard',
    'alternative',
  ]);
  expect(data.machines.map((group) => group.machineNumber)).toEqual(['', '', '2']);
  const leg = data.machines[0]!;
  expect(leg.points).toHaveLength(3);
  expect(leg.points.map((point) => [point.lb, point.reps, point.effort])).toEqual([
    [50, 10, null],
    [55, 8, true],
    [60, 8, null],
  ]);
  // Alternative variant and machine #2 stay separate from standard chest press.
  expect(data.machines[1]!.points).toHaveLength(1);
  expect(data.machines[1]!.points[0]).toMatchObject({ lb: 35, reps: 12 });
  expect(data.machines[2]!.points).toHaveLength(1);
  expect(data.machines[2]!.points[0]).toMatchObject({ lb: 40, reps: 12 });
  expect(data.walks).toHaveLength(1);

  // Another account sees none of the owner's actual sets.
  const otherId = other;
  // account() last set the mock to `other`; set it explicitly for clarity.
  vi.mocked(getCurrentUserId).mockResolvedValue(otherId);
  const otherData = await loadMachineProgress(otherId);
  expect(otherData.machines).toEqual([]);
  expect(otherData.walks).toEqual([]);

  // Editing a stored set and deleting another re-derives the group on the
  // next read; no cached points survive.
  const storedLegSets = await db.set.findMany({
    where: {
      session: { userId: owner },
      exercise: { name: 'Leg press' },
    },
    orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
  });
  await db.set.update({
    where: { id: storedLegSets[0]!.id },
    data: { weight: 60 * 0.45359237, reps: 12 },
  });
  await db.set.delete({ where: { id: storedLegSets[1]!.id } });
  const rederived = await loadMachineProgress(owner);
  const legAfter = rederived.machines.find(
    (group) => group.station === 'leg-press' && group.variant === 'standard' && !group.unknown,
  )!;
  expect(legAfter.points).toHaveLength(2);
  expect(legAfter.points[0]).toMatchObject({ lb: 60, reps: 12 });
  expect(legAfter.points[1]).toMatchObject({ lb: 60, reps: 8 });
});

it('keeps legacy sets without exact machine keys in a separate unknown progress bucket and out of load suggestions', async () => {
  const { loadMachineProgress } = await import('@/lib/machines-progress-server');
  const { loadMachineSnapshot } = await import('@/lib/machines-server');
  const owner = await account('progress-legacy@example.invalid');
  vi.mocked(getCurrentUserId).mockResolvedValue(owner);
  const legacyExercise = await db.exercise.create({
    data: {
      userId: owner,
      name: 'Legacy leg press',
      category: 'ISOLATION',
      muscleGroup: 'QUADS',
      machineKey: null,
    },
  });
  const finished = new Date(Date.now() - 60 * 60 * 1000);
  const session = await db.session.create({
    data: {
      userId: owner,
      freestyle: true,
      startedAt: finished,
      finishedAt: finished,
      notes: 'Old imported session',
    },
  });
  await db.set.create({
    data: {
      sessionId: session.id,
      exerciseId: legacyExercise.id,
      setNumber: 1,
      weight: 50 * 0.45359237,
      reps: 10,
      completedAt: finished,
    },
  });
  const data = await loadMachineProgress(owner);
  expect(data.machines).toHaveLength(1);
  expect(data.machines[0]).toMatchObject({
    key: 'unknown:Legacy leg press',
    station: null,
    variant: null,
    unknown: true,
    unknownLabel: 'Legacy leg press',
  });
  expect(data.machines[0]!.points[0]).toMatchObject({ lb: 50, reps: 10 });

  // Name-only legacy rows cannot prefill or suggest a load for the exact
  // machine (`leg-press`, standard variant, unnumbered).
  const snapshot = await loadMachineSnapshot(owner);
  expect(snapshot.previous.some((item) => item.key === 'leg-press:standard:')).toBe(false);

  // Once a canonical exact machine result exists it forms exactly that group,
  // while the unknown legacy group remains separate.
  const exact = await post(owner, {
    kind: 'lift',
    id: crypto.randomUUID(),
    sets: [
      liftSet('leg-press', { lb: 55, reps: 8, easy: null, effort: null, at: Date.now() - 2000 }),
    ],
  });
  expect(exact.status).toBe(200);
  const after = await loadMachineProgress(owner);
  expect(after.machines.map((group) => group.key)).toEqual([
    expect.stringMatching(/^equipment:/),
    'unknown:Legacy leg press',
  ]);
  expect(after.machines[0]).toMatchObject({
    unknown: false,
    station: 'leg-press',
    variant: 'standard',
    machineNumber: '',
    gymId: expect.any(String),
    gymName: expect.any(String),
  });
  const snapAfter = await loadMachineSnapshot(owner);
  expect(
    snapAfter.previous.find((item) => item.key === 'leg-press:standard:')?.sets[0],
  ).toMatchObject({ lb: 55, reps: 8 });
});
