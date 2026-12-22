import { expect, it, vi } from 'vitest';
import { loadMachineSnapshot } from './machines-server';

vi.mock('@/lib/db', () => ({ db: {} }));

const now = new Date(2026, 11, 22, 12).getTime();
const gym = { id: 'gym-a', name: 'First gym' };
const gymB = { id: 'gym-b', name: 'Second gym' };
const exercise = {
  id: 'leg',
  category: 'COMPOUND',
  machineKey: 'leg-press:standard',
  name: 'Leg press',
};
const equipment = {
  id: 'equip-a',
  gymId: gym.id,
  machineKey: 'leg-press:standard:2',
  machineStation: 'leg-press',
  machineVariant: 'standard',
  machineNumber: '2',
  name: 'Leg press #2',
  seatPosition: null,
  setupNotes: null,
  stepKg: null,
  weightOptions: [],
};
const equipmentB = { ...equipment, id: 'equip-b', gymId: gymB.id };
const lift = (
  id: string,
  place: string,
  equip: typeof equipment | null,
  lb: number,
  when: number,
) => ({
  id,
  gymId: place,
  startedAt: new Date(when),
  finishedAt: new Date(when),
  importKey: 'machines:' + id,
  sets: [
    {
      weight: lb * 0.45359237,
      reps: 10,
      rir: null,
      notes: null,
      completedAt: new Date(when),
      distanceM: null,
      durationSec: null,
      gymEquipmentId: equip?.id ?? null,
      exercise,
      gymEquipment: equip,
    },
  ],
});
function reader(sessions: unknown[]) {
  return {
    user: { findUnique: async () => ({ activeGymId: gym.id }) },
    gym: { findMany: async () => [gym, gymB] },
    session: { findMany: vi.fn().mockResolvedValueOnce(sessions).mockResolvedValueOnce([]) },
    gymEquipment: { findMany: async () => [equipment] },
    bodyweightEntry: { findMany: async () => [] },
    bodyMeasurement: { findMany: async () => [] },
  };
}
it('uses history only of the selected gym and exact equipment row, not duplicate labels across gyms', async () => {
  const snap = await loadMachineSnapshot(
    'owner',
    now,
    reader([
      lift('b-newer', gymB.id, equipmentB, 95, now - 1000),
      lift('a-incorrect', gym.id, equipmentB, 90, now - 2000),
      lift('a-unknown', gym.id, null, 80, now - 3000),
      lift('a-known', gym.id, equipment, 40, now - 4000),
    ]) as never,
  );
  expect(snap.previous).toHaveLength(1);
  expect(snap.previous[0]?.sessionId).toBe('a-known');
  expect(snap.previous[0]?.sets[0]?.lb).toBe(40);
  expect(snap.weekSessions).toHaveLength(4); // historical data is not deleted
});
it('uses walk completion day, not inferred start before midnight', async () => {
  const start = new Date(2026, 11, 21, 23, 50);
  const end = new Date(2026, 11, 22, 0, 10);
  const session = {
    id: 'walk',
    gymId: null,
    startedAt: start,
    finishedAt: end,
    importKey: 'machines:walk',
    sets: [
      {
        weight: 0,
        reps: 1,
        rir: null,
        notes: null,
        completedAt: end,
        distanceM: 1609.344,
        durationSec: 1200,
        gymEquipmentId: null,
        exercise: { name: 'Walking', category: 'CARDIO', machineKey: null },
        gymEquipment: null,
      },
    ],
  };
  const snap = await loadMachineSnapshot('owner', now, reader([session]) as never);
  expect(snap.weekSessions[0]?.at).toBe(end.getTime());
});
