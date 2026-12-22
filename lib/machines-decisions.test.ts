import { describe, expect, it } from 'vitest';
import { nextPin, defer, isComplete, restLeft } from './machines-decisions.mjs';
import { loadProposal } from './machines-proposal';
import { STATION_IDS, complete, machineKey, validateLiftSets, type LiftSummary } from './machines';
import {
  machineReducer,
  newDraft,
  restRemainingMs as stateRestRemainingMs,
  type DraftSet,
} from './machines-state';

const one = { machine: 'A', load: 50, reps: 12, reserve: true };
const stack = [60, 50, 55, 55, 0, -1, NaN];

function history(load = 50, reps = 12, easy: boolean | null = true): LiftSummary[] {
  return [
    { lb: load, reps, easy },
    { lb: load, reps, easy },
  ];
}

describe('shared nextPin rule via production adapter', () => {
  // Same fixtures as repnotch/engineering/decisions.test.mjs, exercised
  // through the typed production adapter (stack pins in lb, machine key).
  const cases: Array<{
    label: string;
    pins: number[];
    prev: LiftSummary[];
    machine?: string;
    expected: { lb: number | null; up: boolean; stepLb: number | null; reason: string };
  }> = [
    {
      label: 'no fabricated first load',
      pins: stack,
      prev: [],
      expected: { lb: null, up: false, stepLb: null, reason: 'new-machine' },
    },
    {
      label: 'stack has changed: previous load is missing from the pins',
      pins: [60],
      prev: history(),
      expected: { lb: null, up: false, stepLb: null, reason: 'check-stack' },
    },
    {
      label: 'two easy sets and real pin',
      pins: stack,
      prev: history(),
      expected: { lb: 55, up: true, stepLb: 5, reason: 'one-notch' },
    },
    {
      label: 'too far between pins',
      pins: [50, 60],
      prev: history(),
      expected: { lb: 50, up: false, stepLb: null, reason: 'gap' },
    },
    {
      label: 'top of stack',
      pins: [45, 50],
      prev: history(),
      expected: { lb: 50, up: false, stepLb: null, reason: 'top' },
    },
    {
      label: 'decimal pins above the 10 percent cap hold',
      pins: [22.5, 25],
      prev: history(22.5),
      expected: { lb: 22.5, up: false, stepLb: null, reason: 'gap' },
    },
    {
      label: 'only one set',
      pins: stack,
      prev: [history()[0]!],
      expected: { lb: 50, up: false, stepLb: null, reason: 'repeat' },
    },
    {
      label: 'unknown effort',
      pins: stack,
      prev: history(50, 12, null),
      expected: { lb: 50, up: false, stepLb: null, reason: 'repeat' },
    },
    {
      label: 'effort not confirmed',
      pins: stack,
      prev: history(50, 12, false),
      expected: { lb: 50, up: false, stepLb: null, reason: 'repeat' },
    },
    {
      label: 'eleven reps',
      pins: stack,
      prev: history(50, 11, true),
      expected: { lb: 50, up: false, stepLb: null, reason: 'repeat' },
    },
    {
      label: 'load changed between sets',
      pins: stack,
      prev: [
        { lb: 45, reps: 12, easy: true },
        { lb: 50, reps: 12, easy: true },
      ],
      expected: { lb: 50, up: false, stepLb: null, reason: 'repeat' },
    },
  ];

  for (const fixture of cases) {
    it(fixture.label, () => {
      const key = machineKey('leg-press', 'standard', '');
      const result = loadProposal(
        fixture.prev,
        { stackPinsLb: fixture.pins },
        fixture.machine ?? key,
      );
      expect(result).toEqual(fixture.expected);
    });
  }

  it('never carries a previous load to a different physical machine', () => {
    // The shared rule returns new-machine for a different machine id.
    expect(
      nextPin('leg-press:standard:2', [50, 55, 60], [{ ...one, machine: 'leg-press:standard:1' }]),
    ).toEqual({ load: null, reason: 'new-machine' });
    // Production lookup is keyed by physical machine (number included), so a
    // second unit with the same model has no history of its own.
    const keyA = machineKey('leg-press', 'standard', '');
    const keyB = machineKey('leg-press', 'standard', '2');
    expect(keyA).not.toBe(keyB);
    expect(loadProposal([], { stackPinsLb: [50, 55, 60] }, keyB).lb).toBeNull();
  });

  it('keeps the explicitly configured manual step when no pins exist, never as a pin', () => {
    const result = loadProposal(history(), { stepLb: 5, stackPinsLb: [] });
    expect(result).toEqual({ lb: 55, up: true, stepLb: 5, reason: 'step' });
    expect(loadProposal(history(), { stepLb: 10, stackPinsLb: [] })).toEqual({
      lb: 50,
      up: false,
      stepLb: null,
      reason: 'repeat',
    });
    expect(loadProposal(history(), { stackPinsLb: [] }).reason).toBe('repeat');
  });

  it('ignores invalid pin entries and still finds the real next pin', () => {
    expect(loadProposal(history(), { stackPinsLb: [NaN, -5, 0, 60, 55, 50] })).toEqual({
      lb: 55,
      up: true,
      stepLb: 5,
      reason: 'one-notch',
    });
  });

  it('rounds a decimal pin increase cleanly within the cap', () => {
    expect(loadProposal(history(20), { stackPinsLb: [20, 21.5] })).toEqual({
      lb: 21.5,
      up: true,
      stepLb: 1.5,
      reason: 'one-notch',
    });
    expect(loadProposal(history(22.5), { stackPinsLb: [22.5, 25] })).toEqual({
      lb: 22.5,
      up: false,
      stepLb: null,
      reason: 'gap',
    });
  });
});

describe('defer parity with production reducer', () => {
  const queue = () => {
    const draftSets = (station: (typeof STATION_IDS)[number], count: number): DraftSet[] =>
      Array.from({ length: count }, (_, i) => ({
        localId: `${station}-${i}`,
        station,
        variant: 'standard',
        machineNumber: '',
        lb: 50,
        reps: 12,
        easy: true,
        at: 1_700_000_000_000 + i,
      }));
    return { draftSets };
  };

  it('rotates an incomplete slot behind remaining work and keeps finished slots', () => {
    const { draftSets } = queue();
    const base = newDraft('draft', 1_700_000_000_000);
    const started = {
      ...base,
      sets: draftSets('leg-press', 1),
      current: 'leg-press' as const,
    };
    const after = machineReducer(started, {
      type: 'MOVE_TO_END',
      station: 'leg-press',
      nextEntry: { lb: '', reps: '10', easy: false },
    });
    expect(after.order).toEqual([...STATION_IDS.slice(1), 'leg-press']);
    expect(after.current).toBe('chest-press');
    expect(after.sets).toEqual(started.sets);
    expect(after.sets[0]!.station).toBe('leg-press');

    const deferred = defer(
      after.order.map((id) => ({ id, sets: after.sets.filter((s) => s.station === id) })),
      'chest-press',
    );
    expect(deferred.map((s) => s.id)).toEqual([
      ...STATION_IDS.slice(2),
      'leg-press',
      'chest-press',
    ]);
  });

  it('does not mutate order when no other station can move forward', () => {
    const base = newDraft('draft', 1_700_000_000_000);
    // Every station except leg press is complete, and leg press is last.
    const sets: DraftSet[] = [];
    STATION_IDS.slice(1).forEach((station, idx) => {
      for (let i = 0; i < 2; i++) {
        sets.push({
          localId: `${station}-${i}`,
          station,
          variant: 'standard',
          machineNumber: '',
          lb: 50,
          reps: 10,
          easy: true,
          at: 1_700_000_000_000 + idx * 10 + i,
        });
      }
    });
    const almost = {
      ...base,
      order: [...STATION_IDS.slice(1), 'leg-press'] as (typeof STATION_IDS)[number][],
      sets,
      current: 'leg-press' as const,
    };
    const moved = machineReducer(almost, {
      type: 'MOVE_TO_END',
      station: 'leg-press',
      nextEntry: null,
    });
    expect(moved).toBe(almost);
    expect(moved.order).toEqual([...STATION_IDS.slice(1), 'leg-press']);
    expect(moved.current).toBe('leg-press');

    // A finished slot is never rotated by defer.
    const finished = { ...almost, sets: [...sets, ...sets.slice(0, 2)] };
    const untouched = machineReducer(
      { ...finished, order: [...base.order] },
      { type: 'MOVE_TO_END', station: 'chest-press', nextEntry: null },
    );
    expect(untouched.order).toEqual([...base.order]);
  });

  it('undoes a deferral without touching logged sets or rest deadline', () => {
    const base = newDraft('draft', 1_700_000_000_000);
    const started = {
      ...base,
      sets: [
        {
          localId: 'leg-0',
          station: 'leg-press' as const,
          variant: 'standard' as const,
          machineNumber: '',
          lb: 50,
          reps: 12,
          easy: true,
          at: 1_700_000_000_000,
        },
      ],
      restEndsAt: 1_700_000_090_000,
      current: 'leg-press' as const,
    };
    const moved = machineReducer(started, {
      type: 'MOVE_TO_END',
      station: 'leg-press',
      nextEntry: { lb: '', reps: '10', easy: false },
    });
    const restored = machineReducer(moved, {
      type: 'RESTORE_ORDER',
      order: started.order,
      current: started.current,
      entry: { lb: '50', reps: '12', easy: true },
    });
    expect(restored.order).toEqual(started.order);
    expect(restored.current).toBe('leg-press');
    expect(restored.sets).toEqual(started.sets);
    expect(restored.restEndsAt).toBe(started.restEndsAt);
    expect(restored.entry).toEqual({ lb: '50', reps: '12', easy: true });
  });
});

describe('isComplete and restLeft parity with production rules', () => {
  it('matches validateLiftSets/complete for planned unique stations', () => {
    const lift = (station: string) => ({
      station,
      variant: 'standard' as const,
      machineNumber: '',
      lb: 50,
      reps: 10,
      easy: true,
      at: 1_700_000_000_000,
    });
    const all = STATION_IDS.flatMap((station) => [lift(station), lift(station)]);
    expect(validateLiftSets(all).ok).toBe(true);
    expect(complete(all)).toBe(true);
    const queue = STATION_IDS.map((id) => ({
      id,
      sets: all
        .filter((s) => s.station === id)
        .map((s) => ({ machine: 'm', load: s.lb, reps: s.reps, reserve: s.easy })),
    }));
    expect(isComplete(queue, [...STATION_IDS])).toBe(true);

    const partial = all.slice(0, -1);
    expect(validateLiftSets(partial).ok).toBe(false);
    expect(complete(partial)).toBe(false);
    const partialQueue = queue.map((q) =>
      q.id === 'triceps-extension' ? { ...q, sets: q.sets.slice(0, 1) } : q,
    );
    expect(isComplete(partialQueue, [...STATION_IDS])).toBe(false);
  });

  it('derives whole remaining seconds from an absolute deadline', () => {
    for (const [end, now] of [
      [90_000, 30_100],
      [90_000, 92_000],
      [90_000, 90_000],
      [123_456, 1_000],
    ] as const) {
      expect(restLeft(end, now)).toBe(Math.ceil(Math.max(0, end - now) / 1000));
      const stateMs = stateRestRemainingMs({ restEndsAt: end }, now);
      expect(restLeft(end, now)).toBe(Math.ceil(stateMs / 1000));
    }
  });
});

describe('stepper helpers', () => {
  it('steps weight through real stack pins and clamps at the ends', async () => {
    const { stepWeightValue } = await import('./machines-proposal');
    expect(stepWeightValue('50', 1, { stackPinsLb: [50, 55, 60] })).toBe('55');
    expect(stepWeightValue('55', -1, { stackPinsLb: [50, 55, 60] })).toBe('50');
    expect(stepWeightValue('50', -1, { stackPinsLb: [50, 55, 60] })).toBe('50');
    expect(stepWeightValue('60', 1, { stackPinsLb: [50, 55, 60] })).toBe('60');
    // Typed value between pins snaps to the next real pin in that direction.
    expect(stepWeightValue('52', 1, { stackPinsLb: [50, 55, 60] })).toBe('55');
    expect(stepWeightValue('52', -1, { stackPinsLb: [50, 55, 60] })).toBe('50');
    expect(stepWeightValue('', 1, { stackPinsLb: [50, 55, 60] })).toBe('50');
  });

  it('uses the configured step or 5 lb when no pins exist', async () => {
    const { stepWeightValue } = await import('./machines-proposal');
    expect(stepWeightValue('50', 1, { stepLb: 2.5, stackPinsLb: [] })).toBe('52.5');
    expect(stepWeightValue('50', 1, { stackPinsLb: [] })).toBe('55');
    expect(stepWeightValue('', 1, { stepLb: 2.5, stackPinsLb: [] })).toBe('');
    expect(stepWeightValue('', -1, {})).toBe('');
    expect(stepWeightValue('', 1, {})).toBe('');
    expect(stepWeightValue('', -1, { stackPinsLb: [50, 55] })).toBe('');
  });

  it('steps reps within 1..100', async () => {
    const { stepRepsValue } = await import('./machines-proposal');
    expect(stepRepsValue('10', 1)).toBe('11');
    expect(stepRepsValue('10', -1)).toBe('9');
    expect(stepRepsValue('1', -1)).toBe('1');
    expect(stepRepsValue('100', 1)).toBe('100');
    expect(stepRepsValue('', 1)).toBe('11');
  });
});
