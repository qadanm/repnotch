// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogWalkDialog } from './log-walk-dialog';

const mocks = vi.hoisted(() => ({
  enqueue: vi.fn(async () => undefined),
  flush: vi.fn(async () => ({ saved: 1 })),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/machines-store', () => ({
  enqueueOperation: mocks.enqueue,
  hasSecureCrypto: () => true,
  newOperationId: () => '11111111-2222-4333-8444-555555555555',
}));
vi.mock('@/lib/machines-sync', () => ({
  buildWalkOperation: (data: unknown) => ({ body: JSON.stringify(data) }),
  flushMachineOutbox: mocks.flush,
}));
vi.mock('@/lib/signed-in-account', () => ({ isSignedInAccount: () => true }));
vi.mock('@/lib/machines-tab', () => ({ getMachineTabId: () => 'test-tab' }));

function open() {
  render(<LogWalkDialog userId="owner" label="Log walk" ownerGeneration={1} />);
  fireEvent.click(screen.getByRole('button', { name: 'Log walk' }));
}
function fields() {
  return {
    miles: document.querySelector<HTMLInputElement>('input[name="miles"]')!,
    minutes: document.querySelector<HTMLInputElement>('input[name="minutes"]')!,
  };
}
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);
describe('Phase 6 manual cardio honesty', () => {
  it('distance preset changes distance only, never invents duration', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Use 1 mi preset' }));
    expect(fields().miles.value).toBe('1');
    expect(fields().minutes.value).toBe('');
  });
  it('a calendar-date entry is not a measured interval even on today', async () => {
    open();
    fireEvent.change(fields().miles, { target: { value: '0.5' } });
    fireEvent.change(fields().minutes, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save walk' }));
    await waitFor(() => expect(mocks.enqueue).toHaveBeenCalledTimes(1));
    const body = JSON.parse(
      (mocks.enqueue.mock.calls[0] as unknown as [string, string, string, string])[3],
    );
    expect(body.datePrecision).toBe('date-only');
  });
});
