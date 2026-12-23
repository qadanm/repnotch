import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WALK_GOAL_METERS,
  type MachinePlanPreferences,
  WALK_GOAL_MAX_METERS,
  WALK_GOAL_MIN_METERS,
  defaultMachinePreferences,
  newDraftWithPlan,
  normalizeMachinePreferences,
  parseMachinePreferencesInput,
  preferencesFromRow,
} from './machines-preferences';
import { chosenMachineNumber, chosenVariant, newDraft } from './machines-state';
import { isValidMachineDraft } from './machines-legacy';
import { STATION_IDS } from './machines';

const NOW = new Date(2026, 11, 21, 12, 0).getTime();

describe('machine plan preferences', () => {
  it('defaults match the original circuit and are freshly cloned', () => {
    const a = defaultMachinePreferences();
    const b = defaultMachinePreferences();
    expect(a).toEqual({
      schemaVersion: 1,
      trainingDays: [1, 3, 5],
      walkGoalEnabled: false,
      walkGoalMeters: DEFAULT_WALK_GOAL_METERS,
      weightUnit: 'LB',
      preferredVariants: {},
      preferredMachines: {},
      stationOrder: [...STATION_IDS],
    });
    a.trainingDays.push(6);
    a.stationOrder.reverse();
    expect(b.trainingDays).toEqual([1, 3, 5]);
    expect(b.stationOrder).toEqual([...STATION_IDS]);
  });

  it('accepts a complete valid preference payload and rejects invalid writes', () => {
    const valid = {
      schemaVersion: 1,
      trainingDays: [5, 1, 3],
      walkGoalEnabled: true,
      walkGoalMeters: 3218.688,
      weightUnit: 'KG',
      preferredVariants: { 'leg-press': 'alternative' },
      preferredMachines: { 'leg-press:alternative': '2' },
      stationOrder: [...STATION_IDS].reverse(),
    };
    expect(parseMachinePreferencesInput(valid)).toEqual({
      ok: true,
      value: { ...valid, trainingDays: [1, 3, 5] },
    });
    for (const bad of [
      null,
      [],
      { ...valid, schemaVersion: 2 },
      { ...valid, trainingDays: [1, 1] },
      { ...valid, trainingDays: [7] },
      { ...valid, trainingDays: '1,3' },
      { ...valid, walkGoalEnabled: 'yes' },
      { ...valid, walkGoalMeters: WALK_GOAL_MIN_METERS - 1 },
      { ...valid, walkGoalMeters: WALK_GOAL_MAX_METERS + 1 },
      { ...valid, walkGoalMeters: Infinity },
      { ...valid, weightUnit: 'STONE' },
      { ...valid, preferredVariants: { 'leg-press': 'sideways' } },
      { ...valid, preferredVariants: { 'not-a-station': 'standard' } },
      { ...valid, preferredMachines: { 'leg-press:standard': 'bad value' } },
      { ...valid, preferredMachines: { 'leg-press': '2' } },
      { ...valid, stationOrder: STATION_IDS.slice(0, 7) },
      { ...valid, stationOrder: [...STATION_IDS.slice(0, 7), STATION_IDS[0]] },
    ]) {
      expect(parseMachinePreferencesInput(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it('normalizes old/partial rows field-by-field without trusting unknown fields', () => {
    const normalized = normalizeMachinePreferences({
      trainingDays: [0, 6, 6, 9],
      walkGoalEnabled: false,
      walkGoalMeters: 50,
      weightUnit: 'KG',
      preferredVariants: { 'leg-press': 'alternative', nope: 'standard' },
      preferredMachines: { 'leg-press:alternative': '3', bad: '4' },
      stationOrder: ['leg-press'],
      unknownSecret: 'ignored',
    });
    expect(normalized).toEqual({
      schemaVersion: 1,
      trainingDays: [1, 3, 5],
      walkGoalEnabled: false,
      walkGoalMeters: DEFAULT_WALK_GOAL_METERS,
      weightUnit: 'KG',
      preferredVariants: {},
      preferredMachines: {},
      stationOrder: [...STATION_IDS],
    });
    expect(normalizeMachinePreferences(null)).toEqual(defaultMachinePreferences());
    const row = preferencesFromRow({
      schemaVersion: 99,
      trainingDays: [2, 4],
      walkGoalEnabled: false,
      walkGoalMeters: 4000,
      weightUnit: 'LB',
      preferredVariants: { 'seated-row': 'alternative' },
      preferredMachines: { 'seated-row:alternative': 'B' },
      stationOrder: [...STATION_IDS].reverse(),
    });
    expect(row).toMatchObject({
      schemaVersion: 1,
      trainingDays: [2, 4],
      walkGoalEnabled: false,
      walkGoalMeters: 4000,
      preferredVariants: { 'seated-row': 'alternative' },
      preferredMachines: { 'seated-row:alternative': 'B' },
    });
  });

  it('applies order, variants and physical machine preferences only to a new draft snapshot', () => {
    const base = defaultMachinePreferences();
    const prefs: MachinePlanPreferences = {
      ...base,
      trainingDays: [2, 4],
      walkGoalEnabled: false,
      weightUnit: 'KG' as const,
      stationOrder: [
        'seated-row',
        'leg-press',
        ...STATION_IDS.filter((s) => s !== 'seated-row' && s !== 'leg-press'),
      ],
      preferredVariants: {
        'leg-press': 'alternative' as const,
        'seated-row': 'alternative' as const,
      },
      preferredMachines: { 'leg-press:alternative': '2', 'seated-row:alternative': 'B' },
    };
    const draft = newDraftWithPlan(crypto.randomUUID(), NOW, prefs);
    expect(draft.current).toBe('seated-row');
    expect(draft.order[0]).toBe('seated-row');
    expect(draft.order).toHaveLength(8);
    expect(chosenVariant(draft, 'leg-press')).toBe('alternative');
    expect(chosenMachineNumber(draft, 'leg-press', 'alternative')).toBe('2');
    expect(chosenVariant(draft, 'seated-row')).toBe('alternative');
    expect(chosenMachineNumber(draft, 'seated-row', 'alternative')).toBe('B');
    expect(chosenVariant(draft, 'chest-press')).toBe('standard');
    expect(chosenMachineNumber(draft, 'chest-press', 'standard')).toBe('');
    expect(draft.plan).toEqual({
      schemaVersion: 1,
      trainingDays: [2, 4],
      walkGoalEnabled: false,
      walkGoalMeters: DEFAULT_WALK_GOAL_METERS,
      weightUnit: 'KG',
    });
    expect(isValidMachineDraft(draft)).toBe(true);
    // The snapshot does not change when preferences are later edited.
    const changed = { ...prefs, weightUnit: 'LB' as const, stationOrder: [...STATION_IDS] };
    expect(draft.plan?.weightUnit).toBe('KG');
    expect(newDraftWithPlan(crypto.randomUUID(), NOW, changed).plan?.weightUnit).toBe('LB');
    expect(draft.order[0]).toBe('seated-row');
  });

  it('keeps old drafts without a plan snapshot valid and unchanged', () => {
    const legacy = newDraft(crypto.randomUUID(), NOW);
    expect(legacy.plan).toBeUndefined();
    expect(isValidMachineDraft(legacy)).toBe(true);
    expect(isValidMachineDraft({ ...legacy, plan: { schemaVersion: 2 } })).toBe(false);
    expect(
      isValidMachineDraft({
        ...legacy,
        plan: {
          schemaVersion: 1,
          trainingDays: [1],
          walkGoalEnabled: true,
          walkGoalMeters: 1609,
          weightUnit: 'ST',
        },
      }),
    ).toBe(false);
  });
});
