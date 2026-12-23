import { describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { getCurrentUserId } from '@/lib/auth';
import { PATCH as patchSet } from '@/app/api/sets/[id]/route';

vi.mock('@/lib/auth', () => ({ getCurrentUserId: vi.fn() }));
const mockUser = vi.mocked(getCurrentUserId);

async function fixture(enteredWeight: string | null, enteredUnit: string | null) {
  const user = await db.user.create({
    data: { email: `p6-typed-${Date.now()}-${Math.random()}@test.dev`, passwordHash: 'fixture' },
  });
  mockUser.mockResolvedValue(user.id);
  const exercise = await db.exercise.create({
    data: {
      userId: user.id,
      name: 'Chest press',
      category: 'COMPOUND',
      muscleGroup: 'CHEST',
      equipmentType: 'MACHINE',
    },
  });
  const session = await db.session.create({
    data: {
      userId: user.id,
      startedAt: new Date(Date.now() - 60 * 60_000),
      finishedAt: new Date(Date.now() - 30 * 60_000),
      importKey: `machines:${crypto.randomUUID()}`,
    },
  });
  const set = await db.set.create({
    data: {
      sessionId: session.id,
      exerciseId: exercise.id,
      setNumber: 1,
      weight: 24.94758035,
      enteredWeight,
      enteredUnit,
      reps: 10,
      completedAt: new Date(Date.now() - 45 * 60_000),
    },
  });
  return { user, session, set, exercise };
}

function patch(setId: string, body: unknown) {
  return patchSet(
    new Request(`http://localhost/api/sets/${setId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amend: true, ...(body as Record<string, unknown>) }),
    }),
    { params: Promise.resolve({ id: setId }) },
  );
}

describe('Phase 6 typed load preservation on history edits', () => {
  it('preserves stored canonical and typed load on a no-op weight edit', async () => {
    const { set } = await fixture('55', 'lb');
    const res = await patch(set.id, { weight: set.weight, reps: 11, rir: 2 });
    expect(res.status).toBe(200);
    const saved = await db.set.findUniqueOrThrow({ where: { id: set.id } });
    expect(saved.weight).toBe(set.weight);
    expect(saved.enteredWeight).toBe('55');
    expect(saved.enteredUnit).toBe('lb');
    expect(saved.reps).toBe(11);
  });

  it('recalculates canonical and typed load consistently on an edited load', async () => {
    const { set } = await fixture('55', 'lb');
    const res = await patch(set.id, {
      weight: 27.2155422,
      reps: 10,
      rir: 2,
      enteredLoad: { value: '60', unit: 'lb' },
    });
    expect(res.status).toBe(200);
    const saved = await db.set.findUniqueOrThrow({ where: { id: set.id } });
    expect(saved.weight).toBeCloseTo(27.2155422, 6);
    expect(saved.enteredWeight).toBe('60');
    expect(saved.enteredUnit).toBe('lb');

    // Re-entering the same number with another explicit unit updates the
    // canonical weight too, so the pair never drifts apart.
    const res2 = await patch(set.id, {
      weight: 60,
      reps: 10,
      rir: 2,
      enteredLoad: { value: '60', unit: 'kg' },
    });
    expect(res2.status).toBe(200);
    const saved2 = await db.set.findUniqueOrThrow({ where: { id: set.id } });
    expect(saved2.weight).toBeCloseTo(60, 6);
    expect(saved2.enteredWeight).toBe('60');
    expect(saved2.enteredUnit).toBe('kg');
  });

  it('clears stale typed metadata when weight changes without typed data', async () => {
    const { set } = await fixture('55', 'lb');
    const res = await patch(set.id, { weight: 30, reps: 10, rir: 2 });
    expect(res.status).toBe(200);
    const saved = await db.set.findUniqueOrThrow({ where: { id: set.id } });
    expect(saved.weight).toBe(30);
    expect(saved.enteredWeight).toBeNull();
    expect(saved.enteredUnit).toBeNull();
  });

  it('refuses inconsistent typed load and stale revisions', async () => {
    const { set } = await fixture('55', 'lb');
    const mismatch = await patch(set.id, {
      weight: 27.2155422,
      reps: 10,
      rir: 2,
      enteredLoad: { value: '65', unit: 'lb' },
    });
    expect(mismatch.status).toBe(400);
    expect((await db.set.findUniqueOrThrow({ where: { id: set.id } })).enteredWeight).toBe('55');

    const garbage = await patch(set.id, {
      weight: 24.94758035,
      reps: 10,
      rir: 2,
      enteredLoad: { value: '1e3', unit: 'lb' },
    });
    expect(garbage.status).toBe(400);

    const stale = await patch(set.id, {
      weight: set.weight,
      reps: 12,
      rir: 2,
      expected: {
        weight: set.weight,
        reps: 10,
        rir: null,
        enteredWeight: '60',
        enteredUnit: 'lb',
      },
    });
    expect(stale.status).toBe(409);
    const unchanged = await db.set.findUniqueOrThrow({ where: { id: set.id } });
    expect(unchanged.reps).toBe(10);
    expect(unchanged.enteredWeight).toBe('55');

    const matching = await patch(set.id, {
      weight: set.weight,
      reps: 12,
      rir: 2,
      expected: {
        weight: set.weight,
        reps: 10,
        rir: null,
        enteredWeight: '55',
        enteredUnit: 'lb',
      },
    });
    expect(matching.status).toBe(200);
    const updated = await db.set.findUniqueOrThrow({ where: { id: set.id } });
    expect(updated.reps).toBe(12);
    expect(updated.enteredWeight).toBe('55');
  });
});
