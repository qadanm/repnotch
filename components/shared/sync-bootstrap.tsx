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
    let replacing = false;
    const recheckOwner = (reportedAccount?: string | null) => {
      if (replacing || !userId || isSignedInAccount(userId, reportedAccount)) return;
      replacing = true;
      // Another tab signed out or switched accounts. Remove private DOM
      // synchronously even when WebKit cannot navigate while disconnected.
      renderFailClosedShell();
      window.location.replace('/');
    };
    const unsubscribe = userId ? subscribeSignedInAccount(recheckOwner) : () => {};
    // A suspended page can miss a storage or broadcast event. On resume,
    // verify the current marker without reasserting this page's old owner.
    const onVisible = () => {
      if (document.visibilityState === 'visible') recheckOwner();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) recheckOwner();
    };
    if (userId) {
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('pageshow', onPageShow);
    }
    const cleanup = bindAutoSync(userId);
    void pruneSyncedSets();
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onPageShow);
      unsubscribe();
      cleanup();
    };
  }, [userId]);
  return null;
}
