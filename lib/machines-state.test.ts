import { describe, expect, it } from 'vitest';
import {
  canLogAt,
  chosenMachineNumber,
  chosenVariant,
  draftComplete,
  entryValidationError,
  formatRest,
  isDraftStale,
  machineReducer,
  newDraft,
  parseEntry,
  prefillEntry,
  restRemainingMs,
  stationSetsOf,
  type MachineDraft,
} from './machines-state';
import { REST_MS, STATION_IDS, stations, type LiftSummary } from './machines';

const NOW = new Date(2026, 11, 20, 12, 0).getTime();

function log(
  draft: MachineDraft,
  station: (typeof STATION_IDS)[number],
  at: number,
  patch: Partial<{
    lb: number;
    reps: number;
    easy: boolean;
    effort?: boolean | null;
    variant: 'standard' | 'alternative';
    machineNumber: string;
  }> = {},
) {
  return machineReducer(draft, {
    type: 'LOG_SET',
    station,
    variant: patch.variant ?? chosenVariant(draft, station),
    machineNumber:
      patch.machineNumber ??
      chosenMachineNumber(draft, station, patch.variant ?? chosenVariant(draft, station)),
    lb: patch.lb ?? 50,
    reps: patch.reps ?? 10,
    easy: patch.easy ?? false,
    ...(patch.effort !== undefined ? { effort: patch.effort } : {}),
    at,
    localId: `set-${station}-${at}`,
    nextEntry: null,
  });
}

describe('draft prefill', () => {
  it('leaves the starting weight blank on a first visit', () => {
    const draft = newDraft('id', NOW);
    expect(prefillEntry(draft, 'leg-press', 'standard')).toEqual({
      lb: '',
      reps: '10',
      easy: false,
    });
  });

  it('uses the previous completed session suggestion and reps', () => {
    const draft = newDraft('id', NOW);
    const previous = {
      sets: [
        { lb: 50, reps: 12, easy: true },
        { lb: 50, reps: 12, easy: true },
      ] satisfies LiftSummary[],
    };
    expect(
      prefillEntry(draft, 'leg-press', 'standard', {
        previous,
        setup: { stepLb: 5, stackPinsLb: [] },
      }),
    ).toEqual({ lb: '55', reps: '12', easy: false });
    expect(prefillEntry(draft, 'leg-press', 'standard', { previous })).toEqual({
      lb: '50',
      reps: '12',
      easy: false,
    });
  });

  it('repeats the first set load and reps for set two, never raising it', () => {
    const draft = log(newDraft('id', NOW), 'leg-press', NOW, { lb: 50, reps: 12, easy: true });
    expect(
      prefillEntry(draft, 'leg-press', 'standard', {
        previous: {
          sets: [
            { lb: 50, reps: 12, easy: true },
            { lb: 50, reps: 12, easy: true },
          ],
        },
        setup: { stepLb: 5, stackPinsLb: [] },
      }),
    ).toEqual({ lb: '50', reps: '12', easy: false });
  });
});

describe('logging and navigation', () => {
  it('starts on the first station and keeps it after set one', () => {
    const draft = log(newDraft('id', NOW), 'leg-press', NOW, { lb: 50, reps: 10 });
    expect(draft.current).toBe('leg-press');
    expect(stationSetsOf(draft, 'leg-press')).toHaveLength(1);
    expect(draft.entry).toEqual({ lb: '50', reps: '10', easy: false });
    expect(restRemainingMs(draft, NOW + 30_000)).toBe(REST_MS - 30_000);
  });

  it('moves to the next unfinished station after set two and wraps around', () => {
    let draft = newDraft('id', NOW);
    draft = log(draft, 'leg-press', NOW);
    draft = log(draft, 'leg-press', NOW + 1000);
    expect(draft.current).toBe('chest-press');
    // Jump to the last station and complete it; wrap to the first unfinished.
    draft = machineReducer(draft, {
      type: 'SELECT_STATION',
      station: 'triceps-extension',
      entry: { lb: '', reps: '10', easy: false },
    });
    draft = log(draft, 'triceps-extension', NOW + 2000);
    draft = log(draft, 'triceps-extension', NOW + 3000);
    expect(draft.current).toBe('chest-press');
  });

  it('completes all 16 sets in order and enters review', () => {
    let draft = newDraft('id', NOW);
    let t = NOW;
    for (const station of STATION_IDS) {
      draft = log(draft, station, t++);
      draft = log(draft, station, t++);
    }
    expect(draft.sets).toHaveLength(16);
    expect(draftComplete(draft)).toBe(true);
    expect(draft.current).toBe('triceps-extension');
    expect(draft.restEndsAt).not.toBeNull();
  });

  it('rejects a third set on a station', () => {
    let draft = newDraft('id', NOW);
    draft = log(draft, 'leg-press', NOW);
    draft = log(draft, 'leg-press', NOW + 1);
    const before = draft;
    expect(log(draft, 'leg-press', NOW + 2)).toBe(before);
  });
});

describe('variant swap, occupied and undo', () => {
  it('loads the alternative variant before set one and locks it after', () => {
    let draft = newDraft('id', NOW);
    draft = machineReducer(draft, {
      type: 'SWAP_VARIANT',
      station: 'leg-press',
      variant: 'alternative',
      entry: { lb: '', reps: '12', easy: false },
    });
    expect(chosenVariant(draft, 'leg-press')).toBe('alternative');
    draft = log(draft, 'leg-press', NOW, { variant: 'alternative', lb: 70 });
    const afterSet = machineReducer(draft, {
      type: 'SWAP_VARIANT',
      station: 'leg-press',
      variant: 'standard',
      entry: { lb: '', reps: '10', easy: false },
    });
    expect(chosenVariant(afterSet, 'leg-press')).toBe('alternative');
    // Undo unlocks the swap and restores the logged values.
    draft = machineReducer(afterSet, { type: 'UNDO_LAST' });
    expect(draft.current).toBe('leg-press');
    expect(draft.entry).toEqual({ lb: '70', reps: '10', easy: false });
    expect(draft.restEndsAt).toBeNull();
    const swapped = machineReducer(draft, {
      type: 'SWAP_VARIANT',
      station: 'leg-press',
      variant: 'standard',
      entry: { lb: '', reps: '10', easy: false },
    });
    expect(chosenVariant(swapped, 'leg-press')).toBe('standard');
  });

  it('keeps machine numbers per station variant and locks them after set one', () => {
    let draft = newDraft('id', NOW);
    draft = machineReducer(draft, {
      type: 'SET_MACHINE',
      station: 'leg-press',
      machineNumber: '2',
      entry: { lb: '', reps: '10', easy: false },
    });
    expect(chosenMachineNumber(draft, 'leg-press', 'standard')).toBe('2');
    expect(chosenMachineNumber(draft, 'leg-press', 'alternative')).toBe('');
    draft = log(draft, 'leg-press', NOW, { machineNumber: '2' });
    const locked = machineReducer(draft, {
      type: 'SET_MACHINE',
      station: 'leg-press',
      machineNumber: '3',
      entry: { lb: '', reps: '10', easy: false },
    });
    expect(chosenMachineNumber(locked, 'leg-press', 'standard')).toBe('2');
  });

  it('moves an occupied station to the end without counting it complete', () => {
    const draft = newDraft('id', NOW);
    const moved = machineReducer(draft, {
      type: 'MOVE_TO_END',
      station: 'leg-press',
      nextEntry: { lb: '', reps: '10', easy: false },
    });
    expect(moved.order.at(-1)).toBe('leg-press');
    expect(moved.current).toBe('chest-press');
    expect(stationSetsOf(moved, 'leg-press')).toHaveLength(0);
    expect(draftComplete(moved)).toBe(false);
  });

  it('undoes exactly the last set and reopens its station', () => {
    let draft = newDraft('id', NOW);
    draft = log(draft, 'leg-press', NOW, { lb: 50, reps: 9, easy: true });
    draft = log(draft, 'leg-press', NOW + 1000, { lb: 50, reps: 8, easy: false });
    expect(draft.current).toBe('chest-press');
    const undone = machineReducer(draft, { type: 'UNDO_LAST' });
    expect(undone.sets).toHaveLength(1);
    expect(undone.current).toBe('leg-press');
    expect(undone.entry).toEqual({ lb: '50', reps: '8', easy: false });
    expect(undone.restEndsAt).toBeNull();
    // A mismatched expected local id does nothing.
    expect(machineReducer(draft, { type: 'UNDO_LAST', localId: 'wrong' })).toBe(draft);
  });

  it('extends and skips rest from the absolute deadline', () => {
    let draft = log(newDraft('id', NOW), 'leg-press', NOW);
    const deadline = NOW + REST_MS;
    expect(draft.restEndsAt).toBe(deadline);
    draft = machineReducer(draft, { type: 'EXTEND_REST', now: NOW + 1000 });
    expect(draft.restEndsAt).toBe(deadline + 30_000);
    draft = machineReducer(draft, { type: 'SKIP_REST' });
    expect(draft.restEndsAt).toBeNull();
    expect(restRemainingMs(draft, NOW + 30_000)).toBe(0);
    expect(formatRest(89_001)).toBe('1:30');
    expect(formatRest(0)).toBe('0:00');
  });
});

describe('entry validation and stale drafts', () => {
  it('validates weight and reps with clear codes', () => {
    expect(entryValidationError({ lb: '', reps: '10' })).toBe('weight');
    expect(entryValidationError({ lb: '0', reps: '10' })).toBe('weight');
    expect(entryValidationError({ lb: '-5', reps: '10' })).toBe('weight');
    expect(entryValidationError({ lb: '1103', reps: '10' })).toBe('weight');
    expect(entryValidationError({ lb: '50', reps: '1.5' })).toBe('reps');
    expect(entryValidationError({ lb: '50', reps: '0' })).toBe('reps');
    expect(entryValidationError({ lb: '50', reps: '101' })).toBe('reps');
    expect(entryValidationError({ lb: '50', reps: '12' })).toBeNull();
    expect(parseEntry({ lb: '55.5', reps: '10' })).toEqual({ lb: 55.5, reps: 10 });
  });

  it('flags drafts older than a day and refuses new sets outside 24 hours', () => {
    const draft = newDraft('id', NOW);
    expect(isDraftStale(draft, NOW + 23 * 3600_000)).toBe(false);
    expect(isDraftStale(draft, NOW + 25 * 3600_000)).toBe(true);
    expect(canLogAt(draft, NOW + 25 * 3600_000)).toBe(false);
    expect(canLogAt(draft, NOW + 60_000)).toBe(true);
    expect(stations).toHaveLength(8);
  });
});

describe('correct any unsubmitted set by its durable local ID', () => {
  const first = log(newDraft('fixture-draft', NOW), 'leg-press', NOW, { lb: 50, reps: 12 });
  const second = log(first, 'leg-press', NOW + REST_MS, { lb: 50, reps: 12, easy: true });
  const full = log(second, 'chest-press', NOW + REST_MS * 2, { lb: 40, reps: 10 });
  const edit = {
    type: 'EDIT_SET',
    localId: full.sets[0]!.localId,
    lb: 45,
    reps: 11,
    easy: null,
  } as const;
  it('changes only the targeted values, preserving equipment, time, draft and current entry', () => {
    const next = machineReducer(full, edit);
    expect(next.sets[0]).toEqual({ ...full.sets[0], lb: 45, reps: 11, easy: null });
    expect(next.sets.slice(1)).toEqual(full.sets.slice(1));
    expect({ ...next, sets: full.sets }).toEqual(full);
    expect(full.sets[0]?.lb).toBe(50);
  });
  it('rejects missing ID, invalid values and repeated identical edits', () => {
    for (const change of [
      { localId: 'missing' },
      { lb: -1 },
      { lb: Infinity },
      { reps: 0 },
      { reps: 1.5 },
    ]) {
      expect(machineReducer(full, { ...edit, ...change })).toBe(full);
    }
    const once = machineReducer(full, edit);
    expect(machineReducer(once, edit)).toBe(once);
  });
});

describe('Phase 3 explicit effort and protected fields on EDIT_SET', () => {
  it('records optional effort explicitly and editing it keeps every other draft field', () => {
    let draft = newDraft('fixture-effort', NOW);
    draft = machineReducer(draft, {
      type: 'SET_ENTRY',
      field: 'effort',
      value: false,
    });
    expect(draft.entry).toMatchObject({ effort: false, easy: false });
    draft = log(draft, 'leg-press', NOW, {
      lb: 50,
      reps: 12,
      easy: true,
      effort: true,
    });
    draft = log(draft, 'leg-press', NOW + REST_MS, {
      lb: 50,
      reps: 12,
      easy: false,
      effort: false,
    });
    draft = machineReducer(draft, {
      type: 'SELECT_STATION',
      station: 'chest-press',
      entry: { lb: '', reps: '10', easy: false },
    });
    const before = draft;
    const target = draft.sets[1]!;
    const next = machineReducer(draft, {
      type: 'EDIT_SET',
      localId: target.localId,
      lb: 52.5,
      reps: 11,
      easy: false,
      effort: false,
    });
    expect(next.sets[1]).toEqual({
      ...target,
      lb: 52.5,
      reps: 11,
      easy: false,
      effort: false,
    });
    expect(next.sets[1]?.localId).toBe(target.localId);
    expect(next.sets[1]?.at).toBe(target.at);
    expect(next.sets[1]?.station).toBe('leg-press');
    expect(next.sets[0]).toEqual(before.sets[0]);
    expect(next.order).toEqual(before.order);
    expect(next.current).toBe('chest-press');
    expect(next.entry).toEqual(before.entry);
    expect(next.restEndsAt).toBe(before.restEndsAt);
    // The same edit again is a no-op and returns the identical object.
    expect(
      machineReducer(next, {
        type: 'EDIT_SET',
        localId: target.localId,
        lb: 52.5,
        reps: 11,
        easy: false,
        effort: false,
      }),
    ).toBe(next);
    // Changing only the effort flag is accepted and does not touch load/reps.
    const markedEasy = machineReducer(next, {
      type: 'EDIT_SET',
      localId: target.localId,
      lb: 52.5,
      reps: 11,
      easy: true,
      effort: true,
    });
    expect(markedEasy.sets[1]).toMatchObject({ lb: 52.5, reps: 11, easy: true, effort: true });
  });

  it('keeps invalid corrections and out-of-range effort on the original draft', () => {
    const draft = log(newDraft('fixture-invalid', NOW), 'leg-press', NOW, {
      lb: 50,
      reps: 12,
      easy: false,
      effort: false,
    });
    for (const patch of [{ lb: 0 }, { lb: 2000 }, { reps: 101 }, { effort: 'easy' }]) {
      expect(
        machineReducer(draft, {
          type: 'EDIT_SET',
          localId: draft.sets[0]!.localId,
          lb: 55,
          reps: 10,
          easy: false,
          effort: false,
          ...(patch as object),
        }),
      ).toBe(draft);
    }
  });
});
