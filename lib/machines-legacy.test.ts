import { describe, expect, it } from 'vitest';
import {
  MachineStorageError,
  dataUrlToBlob,
  isValidMachineDraft,
  parseLegacyMachineDay,
} from './machines-legacy';
import { STATION_IDS } from './machines';

const NOW = new Date(2026, 11, 21, 12, 0).getTime();
const UUID = '11111111-2222-4333-8444-555555555555';

function legacy(over: Record<string, unknown> = {}) {
  const at = NOW - 3_600_000;
  return {
    draft: {
      id: UUID,
      sets: [
        { name: 'Leg press', lb: 50, reps: 12, easy: true, at },
        { name: 'Leg press', lb: 50, reps: 11, easy: false, at: at + 90_000 },
        { name: 'Biceps curl', lb: 25, reps: 10, easy: false, at: at + 180_000 },
      ],
      rest: NOW + 45_000,
      swaps: [false, true, false, false, false, false, false, false],
      index: 3,
      ...(over.draft as Record<string, unknown> | undefined),
    },
    config: {
      'Leg press': {
        seat: ' 4 ',
        notes: 'Pad 2',
        step: '5',
        photo: 'data:image/png;base64,iVBORw0KGgo=',
      },
      'Chest press': { seat: '7', notes: '', step: 'nope' },
      Unknown: { seat: '9' },
      ...(over.config as Record<string, unknown> | undefined),
    },
  };
}

describe('starter localStorage migration', () => {
  it('returns null when there is no legacy value', () => {
    expect(parseLegacyMachineDay(null, NOW)).toBeNull();
  });

  it('rejects malformed JSON and invalid drafts without discarding the key', () => {
    expect(() => parseLegacyMachineDay('{nope', NOW)).toThrow(MachineStorageError);
    expect(() => parseLegacyMachineDay('{"draft":{}}', NOW)).toThrow(MachineStorageError);
    const badId = legacy();
    badId.draft.id = 'not-a-uuid';
    expect(() => parseLegacyMachineDay(JSON.stringify(badId), NOW)).toThrow(MachineStorageError);
    const unknown = legacy();
    unknown.draft.sets = [{ name: 'Bench press', lb: 50, reps: 10, easy: false, at: NOW }];
    expect(() => parseLegacyMachineDay(JSON.stringify(unknown), NOW)).toThrow(MachineStorageError);
    const extra = legacy();
    extra.draft.sets = [
      { name: 'Leg press', lb: 50, reps: 10, easy: false, at: NOW },
      { name: 'Leg press', lb: 50, reps: 10, easy: false, at: NOW + 1 },
      { name: 'Leg press', lb: 50, reps: 10, easy: false, at: NOW + 2 },
    ];
    expect(() => parseLegacyMachineDay(JSON.stringify(extra), NOW)).toThrow(MachineStorageError);
  });

  it('converts sets, variants, rest, setup and photo into account-scoped shapes', () => {
    const result = parseLegacyMachineDay(JSON.stringify(legacy()), NOW);
    expect(result).not.toBeNull();
    const { draft, setups, photos } = result!;
    expect(draft.id).toBe(UUID);
    expect(draft.sets).toHaveLength(3);
    expect(draft.sets[0]).toMatchObject({
      station: 'leg-press',
      variant: 'standard',
      lb: 50,
      reps: 12,
      easy: true,
    });
    // Starter legacy name maps to the durable station/variant identity.
    expect(draft.sets[2]).toMatchObject({
      station: 'biceps-curl',
      variant: 'standard',
    });
    expect('name' in draft.sets[2]!).toBe(false);
    expect(draft.variants['leg-press']).toBe('standard');
    // Swap choices without sets carry over (chest press was swapped).
    expect(draft.variants['chest-press']).toBe('alternative');
    expect(draft.current).toBe('seated-row');
    expect(draft.restEndsAt).toBe(NOW + 45_000);
    expect(draft.entry).toEqual({ lb: '', reps: '10', easy: false });
    expect(draft.order).toEqual([...STATION_IDS]);
    expect(isValidMachineDraft(draft)).toBe(true);

    expect(setups).toEqual([
      {
        kind: 'setup',
        station: 'leg-press',
        variant: 'standard',
        machineNumber: '',
        seat: '4',
        adjustments: 'Pad 2',
        stepLb: 5,
        stackPinsLb: [],
      },
      {
        kind: 'setup',
        station: 'chest-press',
        variant: 'standard',
        machineNumber: '',
        seat: '7',
        adjustments: '',
        stepLb: null,
        stackPinsLb: [],
      },
    ]);
    expect(photos).toHaveLength(1);
    expect(photos[0]).toMatchObject({
      station: 'leg-press',
      variant: 'standard',
      machineNumber: '',
    });
    const blob = dataUrlToBlob(photos[0]!.dataUrl);
    expect(blob?.type).toBe('image/png');
  });

  it('drops an expired rest deadline and pre-fills from the current station last set', () => {
    const data = legacy({ draft: { rest: NOW - 10_000, index: 0 } });
    const result = parseLegacyMachineDay(JSON.stringify(data), NOW)!;
    expect(result.draft.restEndsAt).toBeNull();
    expect(result.draft.entry).toEqual({ lb: '50', reps: '11', easy: false });
  });
});

describe('stored draft validation', () => {
  it('accepts a valid draft and rejects corrupted shapes', () => {
    const { draft } = parseLegacyMachineDay(JSON.stringify(legacy()), NOW)!;
    expect(isValidMachineDraft(draft)).toBe(true);
    expect(isValidMachineDraft({ ...draft, id: 'x' })).toBe(false);
    expect(isValidMachineDraft({ ...draft, sets: [{ ...draft.sets[0], reps: 0 }] })).toBe(false);
    expect(isValidMachineDraft({ ...draft, order: ['leg-press'] })).toBe(false);
    expect(isValidMachineDraft({ ...draft, entry: { lb: 5, reps: '10', easy: false } })).toBe(
      false,
    );
    expect(isValidMachineDraft(null)).toBe(false);
  });
});
