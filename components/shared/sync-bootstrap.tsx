'use client';

import { useEffect } from 'react';
import {
  isSignedInAccount,
  recordSignedInAccount,
  subscribeSignedInAccount,
} from '@/lib/signed-in-account';
import { bindAutoSync, pruneSyncedSets } from '@/lib/sync';
import { renderFailClosedShell } from '@/lib/fail-closed-shell';

// Invisible component that starts automatic sync on mount.
// Lives in the (app)/ and (print)/ layouts, so it is active on all protected routes.
// - On mount: flush if online + listener for the 'online' event.
// - On mount: prune synced sets older than 7 days to keep Dexie lean.
// `userId` is the signed-in account, read from the session cookie by the
// server layout; the sync only sends that account's rows (issue #490). It is
// also recorded for the other tabs, which stop flushing for a previous account
// once they see it (lib/signed-in-account.ts).
export function SyncBootstrap({ userId }: { userId: string | null }) {
  useEffect(() => {
    if (userId) recordSignedInAccount(userId);
    const unsubscribe = userId
      ? subscribeSignedInAccount(() => {
          if (!isSignedInAccount(userId)) {
            // Another tab signed out or switched accounts. Wipe private DOM
            // synchronously first, then let a full navigation load the current
            // server identity (or the generic offline shell when disconnected).
            renderFailClosedShell();
            window.location.replace('/');
          }
        })
      : () => {};
    const cleanup = bindAutoSync(userId);
    void pruneSyncedSets();
    return () => {
      unsubscribe();
      cleanup();
    };
  }, [userId]);
  return null;
}
