// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MachineSetupRecord } from '@/lib/machines';
import { MachineDetailsSheet } from '@/app/(app)/machines/components/machine-details';

const record = (extra: Partial<MachineSetupRecord>): MachineSetupRecord => ({
  key: 'chest-press:standard:2',
  equipmentId: 'equip-2',
  alias: null,
  station: 'chest-press',
  variant: 'standard',
  machineNumber: '2',
  name: 'Chest press #2',
  seat: '',
  adjustments: '',
  stepLb: null,
  stackPinsLb: [],
  ...extra,
});

const setups: MachineSetupRecord[] = [
  record({
    key: 'chest-press:standard:1',
    equipmentId: 'equip-1',
    machineNumber: '1',
    name: 'Chest press #1',
  }),
  record({
    key: 'chest-press:standard:2',
    equipmentId: 'equip-2',
    machineNumber: '2',
    name: 'Chest press #2',
    alias: 'Near window',
    lastUsedAt: 2000,
  }),
  record({
    key: 'chest-press:alternative:3',
    equipmentId: 'equip-3',
    machineNumber: '3',
    variant: 'alternative',
    name: 'Chest press alternative #3',
    lastUsedAt: 9999,
  }),
  record({
    key: 'leg-press:standard:4',
    equipmentId: 'equip-4',
    machineNumber: '4',
    station: 'leg-press',
    name: 'Leg press #4',
    lastUsedAt: 9999,
  }),
  record({
    key: 'chest-press:standard:5',
    equipmentId: 'equip-5',
    machineNumber: '5',
    name: 'Chest press #5',
    archived: true,
    lastUsedAt: 9999,
  }),
];

function renderSheet(overrides: Partial<Parameters<typeof MachineDetailsSheet>[0]> = {}) {
  const props: Parameters<typeof MachineDetailsSheet>[0] = {
    open: true,
    onOpenChange: vi.fn(),
    station: 'chest-press',
    variant: 'standard',
    machineNumber: '2',
    setup: setups[1]!,
    setupList: setups,
    photoUrl: null,
    hasSets: false,
    onSelectEquipment: vi.fn(async () => 'ok' as const),
    onUseUnknown: vi.fn(),
    onSelectVariant: vi.fn(),
    onSaveSetup: vi.fn(async () => 'ok' as const),
    onPickPhoto: vi.fn(async () => 'ok' as const),
    onRotatePhoto: vi.fn(async () => 'ok' as const),
    onRemovePhoto: vi.fn(async () => 'ok' as const),
    ...overrides,
  };
  render(<MachineDetailsSheet {...props} />);
  return props;
}

afterEach(cleanup);

describe('Phase 6 exact equipment chooser in Machine details', () => {
  it('lists only active same-variant equipment with recent exact use first and selects exact target', async () => {
    const props = renderSheet();
    const chooser = screen.getByRole('group', { name: 'Choose this exact machine' });
    const names = [...chooser.querySelectorAll('button')].map((button) =>
      button.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(names).toHaveLength(2);
    expect(names[0]).toContain('Near window');
    expect(names[1]).toContain('Chest press #1');
    expect(names.join(' ')).not.toContain('alternative');
    expect(names.join(' ')).not.toContain('Leg press');
    expect(names.join(' ')).not.toContain('#5');
    const current = chooser.querySelector('[aria-pressed="true"]');
    expect(current?.textContent).toContain('Near window');
    expect(current?.textContent).toContain('Selected');
    const first = chooser.querySelector('button')!;
    expect(first.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chooser.querySelectorAll('button')[1]!);
    expect(props.onSelectEquipment).toHaveBeenCalledWith(
      expect.objectContaining({ equipmentId: 'equip-1', machineNumber: '1' }),
    );
  });

  it('locks the chooser once the current machine has sets and never offers unknown then', () => {
    renderSheet({ hasSets: true, onUseUnknown: undefined });
    const target = screen.getByRole('button', { name: /Chest press #1/ });
    expect(target).toBeDisabled();
    expect(screen.getAllByText(/Undo this machine/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Use without identifying' })).toBeNull();
  });

  it('offers explicit Use without identifying before any set is logged', () => {
    const props = renderSheet();
    fireEvent.click(screen.getByRole('button', { name: 'Use without identifying' }));
    expect(props.onUseUnknown).toHaveBeenCalledTimes(1);
  });
});
