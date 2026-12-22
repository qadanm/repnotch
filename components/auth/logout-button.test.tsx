// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LogoutButton } from './logout-button';

const { replace, deleteSyncedSets, calls, renderShell } = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    renderShell: vi.fn(),
    replace: vi.fn(),
    deleteSyncedSets: vi.fn(async () => {
      calls.push('dexie');
    }),
  };
});

vi.mock('@/lib/sync', () => ({ deleteSyncedSets }));
vi.mock('@/lib/fail-closed-shell', () => ({ renderFailClosedShell: renderShell }));

const originalLocation = window.location;
function stubLocation() {
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { replace, protocol: 'http:', href: 'http://localhost/' } as unknown as Location,
  });
}
function clearPendingCookie() {
  document.cookie = 'repnotch-logout-pending=; Path=/; Max-Age=0';
}

// Records fetch and cache deletions in one log, so the order is pinned.
function stubCaches() {
  vi.stubGlobal('caches', {
    keys: async () => ['api-get', 'pages', 'static-assets'],
    delete: async (name: string) => {
      calls.push(`delete:${name}`);
      return true;
    },
  });
}

function stubFetch(result: () => Promise<{ ok: boolean }>) {
  const fetchMock = vi.fn(async () => {
    calls.push('fetch');
    return result();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function clickLogout() {
  render(<LogoutButton />);
  await userEvent.click(screen.getByRole('button', { name: /log out/i }));
}

describe('LogoutButton (#357 / Phase 5 offline fail-closed)', () => {
  beforeEach(() => {
    stubLocation();
  });
  afterEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
    vi.unstubAllGlobals();
    replace.mockReset();
    renderShell.mockReset();
    deleteSyncedSets.mockClear();
    calls.length = 0;
    window.localStorage.clear();
    clearPendingCookie();
  });

  it('marks logout pending, purges caches before/after, clears synced sets and navigates fully to login', async () => {
    stubCaches();
    const fetchMock = stubFetch(async () => ({ ok: true }));

    await clickLogout();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', {
      method: 'POST',
      cache: 'no-store',
    });
    expect(calls).toEqual([
      'delete:api-get',
      'delete:pages',
      'fetch',
      'delete:api-get',
      'delete:pages',
      'dexie',
    ]);
    // Other tabs stop flushing this account's queue (#490).
    expect(window.localStorage.getItem('gymcoach-signed-in-account')).toBe('none');
    // The one-time pending marker is cleared after a confirmed online logout.
    expect(document.cookie).not.toContain('repnotch-logout-pending=1');
  });

  it('offline logout sets the pending marker, purges caches and fails closed to the generic offline shell', async () => {
    stubCaches();
    stubFetch(async () => {
      throw new Error('offline');
    });

    await clickLogout();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/offline.html'));
    expect(renderShell).toHaveBeenCalledTimes(1);
    // Pending marker is already set so the next online request cannot re-enter
    // the previous account even though the httpOnly cookie still exists.
    expect(document.cookie).toContain('repnotch-logout-pending=1');
    expect(calls).toEqual([
      'delete:api-get',
      'delete:pages',
      'fetch',
      'delete:api-get',
      'delete:pages',
    ]);
    expect(replace).not.toHaveBeenCalledWith('/login');
    expect(deleteSyncedSets).not.toHaveBeenCalled();
    // Other tabs immediately stop flushing/sign out locally.
    expect(window.localStorage.getItem('gymcoach-signed-in-account')).toBe('none');
  });

  it('treats a refused logout call like an offline failure', async () => {
    stubCaches();
    stubFetch(async () => ({ ok: false }));

    await clickLogout();

    await waitFor(() => expect(replace).toHaveBeenCalledWith('/offline.html'));
    expect(renderShell).toHaveBeenCalledTimes(1);
    expect(document.cookie).toContain('repnotch-logout-pending=1');
    expect(deleteSyncedSets).not.toHaveBeenCalled();
  });
});
