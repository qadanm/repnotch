// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

const { bindAutoSync, pruneSyncedSets } = vi.hoisted(() => ({
  bindAutoSync: vi.fn((_userId: string | null) => () => undefined),
  pruneSyncedSets: vi.fn(async () => 0),
}));

vi.mock('@/lib/sync', () => ({ bindAutoSync, pruneSyncedSets }));

vi.mock('@/lib/fail-closed-shell', () => ({ renderFailClosedShell: vi.fn() }));
import { renderFailClosedShell } from '@/lib/fail-closed-shell';
import { NO_ACCOUNT, SIGNED_IN_ACCOUNT_KEY } from '@/lib/signed-in-account';
import { SyncBootstrap } from './sync-bootstrap';

describe('SyncBootstrap (#490)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    bindAutoSync.mockClear();
    vi.mocked(renderFailClosedShell).mockClear();
  });

  afterEach(cleanup);

  it('binds the auto-sync to the account the layout was rendered for and records it', () => {
    render(<SyncBootstrap userId="user-a" />);

    expect(bindAutoSync).toHaveBeenCalledWith('user-a');
    expect(window.localStorage.getItem('gymcoach-signed-in-account')).toBe('user-a');
  });

  it('records nothing and binds a no-op without a session', () => {
    render(<SyncBootstrap userId={null} />);

    expect(bindAutoSync).toHaveBeenCalledWith(null);
    expect(window.localStorage.getItem('gymcoach-signed-in-account')).toBeNull();
  });

  it('rebinds when the layout renders for another account', () => {
    const view = render(<SyncBootstrap userId="user-a" />);
    view.rerender(<SyncBootstrap userId="user-b" />);

    expect(bindAutoSync).toHaveBeenLastCalledWith('user-b');
    expect(window.localStorage.getItem('gymcoach-signed-in-account')).toBe('user-b');
  });

  it.each(['pageshow', 'visibilitychange'])(
    'rechecks the owner on %s even when no cross-tab event arrived',
    (event) => {
      render(<SyncBootstrap userId="user-a" />);
      // Simulate another tab changing accounts while this page was suspended.
      window.localStorage.setItem(SIGNED_IN_ACCOUNT_KEY, 'user-b');
      if (event === 'pageshow') {
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      } else {
        document.dispatchEvent(new Event('visibilitychange'));
      }
      expect(renderFailClosedShell).toHaveBeenCalledTimes(1);
      expect(window.localStorage.getItem(SIGNED_IN_ACCOUNT_KEY)).toBe('user-b');
      // Overlapping lifecycle events must not start a second replacement.
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      expect(renderFailClosedShell).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the same owner’s page and removes resume listeners when unmounted', () => {
    const view = render(<SyncBootstrap userId="user-a" />);
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    document.dispatchEvent(new Event('visibilitychange'));
    view.unmount();
    window.localStorage.setItem(SIGNED_IN_ACCOUNT_KEY, NO_ACCOUNT);
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(renderFailClosedShell).not.toHaveBeenCalled();
  });

  it('uses a sign-out signal if the local account marker is unavailable', () => {
    render(<SyncBootstrap userId="user-a" />);
    window.localStorage.removeItem(SIGNED_IN_ACCOUNT_KEY);
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: SIGNED_IN_ACCOUNT_KEY,
        newValue: NO_ACCOUNT,
      }),
    );
    expect(renderFailClosedShell).toHaveBeenCalledTimes(1);
  });

  it('ignores an old notification after a newer local sign-in', () => {
    render(<SyncBootstrap userId="user-a" />);
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: SIGNED_IN_ACCOUNT_KEY,
        newValue: NO_ACCOUNT,
      }),
    );
    expect(renderFailClosedShell).not.toHaveBeenCalled();
  });
});
