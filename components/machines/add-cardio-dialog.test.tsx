// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddCardioDialog } from './add-cardio-dialog';

const mocks = vi.hoisted(() => ({
  enqueue: vi.fn(async () => undefined),
  flush: vi.fn(async () => ({
    saved: 0,
    retried: 0,
    actionRequired: 0,
    reviewRequired: 0,
    resolved: 0,
    accountChanged: false,
    offline: false,
    processed: 0,
    savedOps: [],
  })),
  refresh: vi.fn(),
  markSaved: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock('@/lib/machines-store', () => ({
  enqueueOperation: mocks.enqueue,
  hasSecureCrypto: () => true,
  newOperationId: () => '11111111-2222-4333-8444-555555555555',
}));
vi.mock('@/lib/machines-sync', async (original) => {
  const actual = await original<typeof import('@/lib/machines-sync')>();
  return {
    buildCardioOperationBody: actual.buildCardioOperationBody,
    flushMachineOutbox: mocks.flush,
  };
});
vi.mock('@/lib/signed-in-account', () => ({ isSignedInAccount: () => true }));
vi.mock('@/lib/machines-tab', () => ({ getMachineTabId: () => 'tab' }));
vi.mock('@/lib/machines-notice', () => ({
  markMachineJustSaved: mocks.markSaved,
  JUST_SAVED_KEY: 'k',
  consumeMachineJustSaved: () => null,
  JUST_SAVED_EVENT: 'e',
}));

function open(label = 'Add cardio') {
  render(
    <AddCardioDialog
      userId="owner"
      label={label}
      ownerGeneration={1}
      gyms={[{ id: 'gym-a', name: 'Riverside' }]}
      defaultDistanceUnit="mi"
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: label }));
  return screen.getByRole('dialog');
}

function choose(dialog: HTMLElement, name: string) {
  fireEvent.click(within(dialog).getByRole('button', { name: new RegExp(`^${name}`) }));
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe('Phase 6 optional cardio dialog', () => {
  it('offers all four equally available activities and blank duration/optional distance', () => {
    const dialog = open();
    for (const name of ['Walk', 'Treadmill', 'Stationary bike', 'Elliptical']) {
      expect(within(dialog).getByRole('button', { name: new RegExp(`^${name}`) })).toBeTruthy();
    }
    choose(dialog, 'Walk');
    const minutes = dialog.querySelector<HTMLInputElement>('input[name="minutes"]')!;
    const distance = dialog.querySelector<HTMLInputElement>('input[name="distance"]')!;
    expect(minutes.value).toBe('');
    expect(distance.value).toBe('');
    const save = within(dialog).getByRole('button', { name: 'Save cardio' });
    expect(save).toBeDisabled();
    fireEvent.change(minutes, { target: { value: '12.5' } });
    expect(save).not.toBeDisabled();
    fireEvent.change(distance, { target: { value: '0.5' } });
    expect(save).not.toBeDisabled();
  });

  it('commits a walk v3 operation with actual duration and no invented distance', async () => {
    const dialog = open();
    choose(dialog, 'Walk');
    fireEvent.change(dialog.querySelector('input[name="minutes"]')!, { target: { value: '10' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save cardio' }));
    await waitFor(() => expect(mocks.enqueue).toHaveBeenCalledTimes(1));
    const call = mocks.enqueue.mock.calls[0] as unknown as [string, string, string, string];
    expect(call[0]).toBe('owner');
    expect(call[1]).toBe('11111111-2222-4333-8444-555555555555');
    expect(call[2]).toBe('cardio');
    const body = JSON.parse(call[3]) as Record<string, unknown>;
    expect(body).toMatchObject({
      version: 3,
      kind: 'cardio',
      id: call[1],
      activity: 'walk',
      durationSec: 600,
      localDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      zone: expect.any(String),
      generation: 1,
    });
    expect(body).not.toHaveProperty('distance');
    expect(body).not.toHaveProperty('gymId');
    expect(body).not.toHaveProperty('details');
  });

  it('records stationary bike without distance and captures treadmill details explicitly', async () => {
    let dialog = open();
    choose(dialog, 'Stationary bike');
    fireEvent.change(dialog.querySelector('input[name="minutes"]')!, { target: { value: '30' } });
    expect(within(dialog).getByRole('button', { name: 'Save cardio' })).not.toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save cardio' }));
    await waitFor(() => expect(mocks.enqueue).toHaveBeenCalledTimes(1));
    let body = JSON.parse(
      (mocks.enqueue.mock.calls[0] as unknown as [string, string, string, string])[3],
    );
    expect(body).toMatchObject({ activity: 'bike', durationSec: 1800 });
    expect(body).not.toHaveProperty('distance');
    cleanup();
    vi.clearAllMocks();
    dialog = open();
    choose(dialog, 'Treadmill');
    fireEvent.change(dialog.querySelector('input[name="minutes"]')!, { target: { value: '20' } });
    const yesterday = new Date(Date.now() - 86_400_000);
    const yesterdayKey = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    fireEvent.change(dialog.querySelector('input[name="date"]')!, {
      target: { value: yesterdayKey },
    });
    fireEvent.change(dialog.querySelector('input[name="startTime"]')!, {
      target: { value: '10:30' },
    });
    fireEvent.change(dialog.querySelector('input[name="distance"]')!, { target: { value: '2.5' } });
    fireEvent.change(dialog.querySelector('input[name="speed"]')!, { target: { value: '6' } });
    fireEvent.change(dialog.querySelector('input[name="incline"]')!, { target: { value: '2.5' } });
    fireEvent.change(dialog.querySelector('select[name="gymId"]')!, { target: { value: 'gym-a' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save cardio' }));
    await waitFor(() => expect(mocks.enqueue).toHaveBeenCalledTimes(1));
    body = JSON.parse(
      (mocks.enqueue.mock.calls[0] as unknown as [string, string, string, string])[3],
    );
    expect(body).toMatchObject({
      activity: 'treadmill',
      durationSec: 1200,
      distance: { value: 2.5, unit: 'mi' },
      gymId: 'gym-a',
      startInstant: expect.stringMatching(/Z$/),
    });
    expect(body.details).toEqual({ speedKmh: expect.closeTo(9.656, 2), inclinePct: 2.5 });
  });

  it('disables Save for a future date even when duration and distance are valid', () => {
    const dialog = open();
    choose(dialog, 'Walk');
    fireEvent.change(dialog.querySelector('input[name="minutes"]')!, { target: { value: '10' } });
    fireEvent.change(dialog.querySelector('input[name="distance"]')!, { target: { value: '1' } });
    const future = new Date(Date.now() + 2 * 86_400_000);
    const dateKey = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}`;
    fireEvent.change(dialog.querySelector('input[name="date"]')!, { target: { value: dateKey } });
    expect(within(dialog).getByRole('alert').textContent).toContain('today or an earlier date');
    expect(within(dialog).getByRole('button', { name: 'Save cardio' })).toBeDisabled();
  });

  it('blocks invalid duration/distance and discard clears a draft', () => {
    const dialog = open();
    choose(dialog, 'Elliptical');
    const minutes = dialog.querySelector<HTMLInputElement>('input[name="minutes"]')!;
    fireEvent.change(minutes, { target: { value: '0' } });
    expect(within(dialog).getByRole('button', { name: 'Save cardio' })).toBeDisabled();
    expect(within(dialog).getByRole('alert').textContent).toContain('0.02');
    fireEvent.change(minutes, { target: { value: '15' } });
    fireEvent.change(dialog.querySelector('input[name="distance"]')!, { target: { value: 'abc' } });
    expect(within(dialog).getByRole('button', { name: 'Save cardio' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard this entry' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add cardio' }));
    const reopened = screen.getByRole('dialog');
    expect(within(reopened).getByText('Add optional cardio')).toBeTruthy();
  });
});

describe('Phase 7 activity switching', () => {
  it('clears inactive settings and keeps measured common fields', async () => {
    const dialog = open();
    choose(dialog, 'Treadmill');
    fireEvent.change(dialog.querySelector('input[name="minutes"]')!, { target: { value: '15' } });
    fireEvent.change(dialog.querySelector('input[name="speed"]')!, { target: { value: '3' } });
    fireEvent.change(dialog.querySelector('input[name="incline"]')!, { target: { value: '2' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change activity' }));
    choose(dialog, 'Stationary bike');
    expect(dialog.querySelector<HTMLInputElement>('input[name="minutes"]')!.value).toBe('15');
    const save = within(dialog).getByRole('button', { name: 'Save cardio' });
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    await waitFor(() => expect(mocks.enqueue).toHaveBeenCalledTimes(1));
    const raw = (mocks.enqueue.mock.calls[0] as unknown as [string, string, string, string])[3];
    expect(JSON.parse(raw)).toMatchObject({ activity: 'bike', durationSec: 900 });
    expect(JSON.parse(raw)).not.toHaveProperty('details');
  });
});

describe('Phase 7 cardio unit conversion and visible validation', () => {
  it('converts distance and treadmill speed explicitly without drift across toggles', async () => {
    const dialog = open();
    choose(dialog, 'Treadmill');
    fireEvent.change(dialog.querySelector('input[name="minutes"]')!, { target: { value: '15' } });
    fireEvent.change(dialog.querySelector('input[name="distance"]')!, { target: { value: '1' } });
    fireEvent.change(dialog.querySelector('input[name="speed"]')!, { target: { value: '5' } });
    const unit = dialog.querySelector<HTMLSelectElement>('select[name="distanceUnit"]')!;
    fireEvent.change(unit, { target: { value: 'km' } });
    expect(dialog.querySelector<HTMLInputElement>('input[name="distance"]')!.value).toBe(
      '1.609344',
    );
    expect(dialog.querySelector<HTMLInputElement>('input[name="speed"]')!.value).toBe('8.05');
    expect(within(dialog).getByText(/Converted from 1 mi/)).toBeTruthy();
    expect(within(dialog).getByText(/Converted from 5 mph/)).toBeTruthy();
    fireEvent.change(unit, { target: { value: 'mi' } });
    expect(dialog.querySelector<HTMLInputElement>('input[name="distance"]')!.value).toBe('1');
    expect(dialog.querySelector<HTMLInputElement>('input[name="speed"]')!.value).toBe('5');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save cardio' }));
    await waitFor(() => expect(mocks.enqueue).toHaveBeenCalledTimes(1));
    const body = JSON.parse(
      (mocks.enqueue.mock.calls[0] as unknown as [string, string, string, string])[3],
    );
    expect(body).toMatchObject({
      activity: 'treadmill',
      durationSec: 900,
      distance: { value: 1, unit: 'mi' },
      details: { speedKmh: 8.05 },
    });
  });

  it('clears the converted label when the user types a new measurement', () => {
    const dialog = open();
    choose(dialog, 'Walk');
    fireEvent.change(dialog.querySelector('input[name="distance"]')!, { target: { value: '1' } });
    fireEvent.change(dialog.querySelector('select[name="distanceUnit"]')!, {
      target: { value: 'km' },
    });
    expect(within(dialog).getByText(/Converted from 1 mi/)).toBeTruthy();
    fireEvent.change(dialog.querySelector('input[name="distance"]')!, {
      target: { value: '2' },
    });
    expect(within(dialog).queryByText(/Converted from 1 mi/)).toBeNull();
  });

  it('reopens details for an active optional-field error and never keeps a hidden block', () => {
    const dialog = open();
    choose(dialog, 'Treadmill');
    const details = dialog.querySelector('details')!;
    expect(details.open).toBe(false);
    fireEvent.click(details.querySelector('summary')!);
    expect(details.open).toBe(true);
    fireEvent.change(dialog.querySelector('input[name="speed"]')!, { target: { value: 'abc' } });
    expect(within(dialog).getByRole('alert').textContent).toContain('Enter speed');
    details.open = false;
    fireEvent(details, new Event('toggle'));
    // The invalid active field cannot hide behind collapsed details.
    expect(details.open).toBe(true);
    expect(within(dialog).getByRole('button', { name: 'Save cardio' })).toBeDisabled();
  });

  it('keeps common fields and drops incompatible equipment when switching activity', () => {
    const dialog = open();
    choose(dialog, 'Treadmill');
    fireEvent.change(dialog.querySelector('input[name="minutes"]')!, { target: { value: '12' } });
    fireEvent.change(dialog.querySelector('input[name="distance"]')!, { target: { value: '2' } });
    fireEvent.change(dialog.querySelector('input[name="speed"]')!, { target: { value: '4' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change activity' }));
    choose(dialog, 'Elliptical');
    expect(dialog.querySelector<HTMLInputElement>('input[name="minutes"]')!.value).toBe('12');
    expect(dialog.querySelector<HTMLInputElement>('input[name="distance"]')!.value).toBe('2');
    expect(dialog.querySelector('input[name="speed"]')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Save cardio' })).not.toBeDisabled();
  });
});
