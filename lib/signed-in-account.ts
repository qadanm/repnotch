// ============================================================
// Which account this browser is signed in to, as seen by other tabs
// ============================================================
// The session cookie is shared by every tab of the browser, but a tab only
// learns the signed-in user when the server renders its layout. A tab rendered
// for user A and left open would otherwise keep flushing A's offline queue
// after user B signed in from another tab, with B's cookie (issue #490).
//
// Phase 5: this marker is a cross-tab fencing signal, NOT authorization. The
// server session cookie and no-store identity response remain authoritative.
// A logout/account switch also broadcasts so stale tabs navigate to `/` before
// another action, failing closed to the server's current identity (or the
// generic offline shell) instead of reasserting the previous owner.
//
// So the signed-in user is mirrored into localStorage, shared by the tabs, and
// every flush checks it before each set (see `flushPendingSets`):
// - `SyncBootstrap` writes the user id its layout was rendered for. A login or
//   signup ends with a full navigation that renders that layout, so the new
//   account is recorded right after it signs in.
// - A logout writes `NO_ACCOUNT` immediately, before the network call.

export const SIGNED_IN_ACCOUNT_KEY = 'gymcoach-signed-in-account';
export const NO_ACCOUNT = 'none';
const ACCOUNT_CHANNEL = 'repnotch-account-changes';
// Per-page-realm id so a BroadcastChannel message posted by this tab is not
// treated as a remote account change by another subscriber in the same tab
// (notably LogoutButton → SyncBootstrap, which would abort the logout request).
const TAB_SOURCE_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

function read(): string | null {
  try {
    return window.localStorage.getItem(SIGNED_IN_ACCOUNT_KEY);
  } catch {
    return null;
  }
}

function postToChannel(value: string): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(ACCOUNT_CHANNEL);
    channel.postMessage({ account: value, source: TAB_SOURCE_ID });
    channel.close();
  } catch {
    // Storage events still reach same-origin tabs when available.
  }
}

export function recordSignedInAccount(userId: string | null): void {
  const value = userId ?? NO_ACCOUNT;
  try {
    window.localStorage.setItem(SIGNED_IN_ACCOUNT_KEY, value);
  } catch {
    // Storage unavailable: broadcast still tells tabs that support it.
  }
  postToChannel(value);
}

// False once another tab recorded a different account (or a logout) than the
// one this tab was rendered for. Nothing recorded yet reads as still current.
// Prefer the latest marker over a delayed event. If storage is unavailable,
// still honor an explicit cross-tab signal such as a broadcast sign-out.
export function isSignedInAccount(userId: string, reportedAccount?: string | null): boolean {
  const recorded = read() ?? reportedAccount ?? null;
  return recorded === null || recorded === userId;
}

// Cross-tab change notification (storage event + BroadcastChannel fallback).
// Returns an unsubscribe function. The listener receives the newly recorded
// account value (or NO_ACCOUNT / null when unknown).
export function subscribeSignedInAccount(onChange: (account: string | null) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== SIGNED_IN_ACCOUNT_KEY) return;
    onChange(event.newValue);
  };
  window.addEventListener('storage', handleStorage);
  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(ACCOUNT_CHANNEL);
      channel.onmessage = (event: MessageEvent) => {
        if (
          event.data &&
          typeof event.data === 'object' &&
          (event.data as { source?: unknown }).source === TAB_SOURCE_ID
        ) {
          return;
        }
        const account =
          event.data && typeof event.data === 'object' && 'account' in event.data
            ? String((event.data as { account: unknown }).account)
            : read();
        onChange(account);
      };
    }
  } catch {
    channel = null;
  }
  return () => {
    window.removeEventListener('storage', handleStorage);
    try {
      channel?.close();
    } catch {
      // Ignore close errors.
    }
  };
}
