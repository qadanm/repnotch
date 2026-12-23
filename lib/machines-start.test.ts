import { expect, it } from 'vitest';
import { freshMachineDraft } from './machines-start';
import { defaultMachinePreferences } from './machines-preferences';
import { STATION_IDS } from './machines';

it('prefills the actual first station from the immutable custom plan, not the canonical first', () => {
  const prefs = defaultMachinePreferences();
  prefs.stationOrder = ['chest-press', ...STATION_IDS.filter((s) => s !== 'chest-press')];
  const draft = freshMachineDraft(
    {
      setups: [],
      previous: [
        {
          key: 'leg-press:standard:',
          sessionId: 'leg',
          day: Date.now(),
          sets: [{ lb: 100, reps: 10, easy: null }],
        },
        {
          key: 'chest-press:standard:',
          sessionId: 'chest',
          day: Date.now(),
          sets: [{ lb: 35, reps: 10, easy: null }],
        },
      ],
    },
    Date.now(),
    prefs,
  );
  expect(draft.current).toBe('chest-press');
  expect(draft.entryStation).toBe('chest-press');
  expect(draft.entry.lb).toBe('35');
});
