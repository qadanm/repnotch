import { it, expect, vi, beforeEach } from 'vitest';
import { db } from '@/lib/db';
import { getCurrentUserId } from '@/lib/auth';
import { resetRateLimits } from '@/lib/rate-limit';
import { POST as postMachines } from '@/app/api/machines/route';
import { POST as postAppleHealth } from '@/app/api/import/apple-health/route';
import { loadMachineSnapshot } from '@/lib/machines-server';
import { localDay, milesToMeters, weeklySummary } from '@/lib/machines';

vi.mock('@/lib/auth', () => ({ getCurrentUserId: vi.fn() }));

async function account(email: string) {
  const user = await db.user.create({ data: { email, passwordHash: 'fixture' } });
  vi.mocked(getCurrentUserId).mockResolvedValue(user.id);
  return user.id;
}

function appleHealthReq(body: unknown) {
  return postAppleHealth(
    new Request('http://localhost/api/import/apple-health', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
}

function manualWalk(userId: string, at: number, minutes = 20, miles = 1) {
  return postMachines(
    new Request('http://localhost/api/machines', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-account': userId },
      body: JSON.stringify({
        kind: 'walk',
        id: crypto.randomUUID(),
        miles,
        minutes,
        at,
      }),
    }),
  );
}

beforeEach(() => {
  resetRateLimits();
});

it('detects a walk overlapping a manual walk, skips it on request, and never double counts', async () => {
  const userId = await account('health-overlap@example.invalid');
  const now = Date.now();
  const manualEnd = now - 15 * 60_000;
  expect((await manualWalk(userId, manualEnd, 20, 1)).ok).toBe(true);

  const overlappingWalk = {
    activityType: 'Walking',
    startedAt: new Date(now - 30 * 60_000).toISOString(),
    durationSec: 1200,
    distanceM: milesToMeters(1),
    avgHr: null,
    maxHr: null,
  };

  const preview = await appleHealthReq({ mode: 'preview', workouts: [overlappingWalk] });
  expect(preview.status).toBe(200);
  const previewJson = (await preview.json()) as {
    workouts: { importable: number; duplicates: number };
    walkOverlaps?: number;
  };
  expect(previewJson.workouts.importable).toBe(1);
  expect(previewJson.walkOverlaps).toBe(1);

  // Confirm with the overlap skip chosen: nothing is created.
  const skipped = await appleHealthReq({
    mode: 'confirm',
    workouts: [overlappingWalk],
    skipWalkOverlaps: true,
  });
  const skippedJson = (await skipped.json()) as {
    createdSessions: number;
    skippedOverlaps?: number;
  };
  expect(skippedJson.createdSessions).toBe(0);
  expect(skippedJson.skippedOverlaps).toBe(1);
  expect(await db.session.count({ where: { userId } })).toBe(1);

  // Without skipping (default importers), the workout imports once; a reimport
  // is a duplicate and adds nothing.
  const imported = await appleHealthReq({
    mode: 'confirm',
    workouts: [overlappingWalk],
  });
  expect(((await imported.json()) as { createdSessions: number }).createdSessions).toBe(1);
  const reimport = await appleHealthReq({ mode: 'preview', workouts: [overlappingWalk] });
  const reimportJson = (await reimport.json()) as {
    workouts: { importable: number; duplicates: number };
    walkOverlaps?: number;
  };
  expect(reimportJson.workouts).toMatchObject({ importable: 0, duplicates: 1 });
  expect(reimportJson.walkOverlaps).toBeUndefined();
  expect(await db.session.count({ where: { userId } })).toBe(2);
});

it('reports a Walking workout without distance honestly and does not count it toward the mile', async () => {
  const userId = await account('health-missing-distance@example.invalid');
  const now = Date.now();
  const walk = {
    activityType: 'Walking',
    startedAt: new Date(now - 20 * 60_000).toISOString(),
    durationSec: 600,
    distanceM: null,
    avgHr: null,
    maxHr: null,
  };
  const confirm = await appleHealthReq({ mode: 'confirm', workouts: [walk] });
  expect(((await confirm.json()) as { createdSessions: number }).createdSessions).toBe(1);

  const snapshot = await loadMachineSnapshot(userId, now);
  const session = snapshot.weekSessions.find((s) => s.walkCount > 0);
  expect(session).toBeTruthy();
  expect(session!.walkMeters).toBe(0);
  expect(session!.missingWalkDistance).toBe(1);
  expect(session!.sets).toHaveLength(0);

  const summary = weeklySummary(
    snapshot.weekSessions.map((s) => ({ at: s.at, sets: s.sets, walkMeters: s.walkMeters })),
    new Date(now),
  );
  const today = summary.days.find((d) => d.day === localDay(new Date(now)));
  expect(today?.walkMeters).toBe(0);
  expect(today?.walkGoal).toBe(false);
  expect(summary.strengthSets).toBe(0);
});

it('includes imported body mass in the weight series with its source and dedupes reimports', async () => {
  const userId = await account('health-weight@example.invalid');
  const now = Date.now();
  const mass = {
    measuredAt: new Date(now - 60 * 60_000).toISOString(),
    weightKg: 90.718474,
    utcOffsetMin: 0,
  };
  const first = await appleHealthReq({ mode: 'confirm', workouts: [], bodyMass: [mass] });
  expect(first.status).toBe(200);
  expect(((await first.json()) as { bodyMass: { created: number } }).bodyMass.created).toBe(1);

  const snapshot = await loadMachineSnapshot(userId, now);
  expect(snapshot.weights[0]).toMatchObject({ kg: 90.718474, source: 'apple-health' });

  const again = await appleHealthReq({ mode: 'confirm', workouts: [], bodyMass: [mass] });
  expect(
    ((await again.json()) as { bodyMass: { created: number; duplicates: number } }).bodyMass,
  ).toEqual({
    created: 0,
    duplicates: 1,
  });
  expect(await db.bodyweightEntry.count({ where: { userId } })).toBe(1);
});

it('counts recorded Walking sessions from any source in the daily walk total', async () => {
  const userId = await account('health-two-walks@example.invalid');
  const now = Date.now();
  // Both walks start within the current local day (short durations keep them
  // inside today even just after local midnight).
  expect((await manualWalk(userId, now, 1, 0.5)).ok).toBe(true);
  const imported = await appleHealthReq({
    mode: 'confirm',
    workouts: [
      {
        activityType: 'Walking',
        startedAt: new Date(now - 4 * 60_000).toISOString(),
        durationSec: 60,
        distanceM: milesToMeters(0.5),
        avgHr: null,
        maxHr: null,
      },
    ],
  });
  expect(((await imported.json()) as { createdSessions: number }).createdSessions).toBe(1);
  const snapshot = await loadMachineSnapshot(userId, now);
  const summary = weeklySummary(
    snapshot.weekSessions.map((s) => ({ at: s.at, sets: s.sets, walkMeters: s.walkMeters })),
    new Date(now),
  );
  expect(summary.walkMeters).toBeCloseTo(milesToMeters(1), 4);
  expect(summary.mileDays).toBeGreaterThanOrEqual(1);
  expect(summary.strengthSets).toBe(0);
  expect(summary.strengthVolumeLb).toBe(0);
});
