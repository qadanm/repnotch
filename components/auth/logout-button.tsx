'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { purgeUserCaches } from '@/lib/pwa-cache';
import { clearLogoutPendingCookie, setLogoutPendingCookie } from '@/lib/logout-cookie';
import { renderFailClosedShell } from '@/lib/fail-closed-shell';
import { recordSignedInAccount } from '@/lib/signed-in-account';
import { deleteSyncedSets } from '@/lib/sync';

export function LogoutButton() {
  const t = useTranslations('auth');
  const [isPending, startTransition] = useTransition();

  function handleLogout() {
    startTransition(async () => {
      // Fail closed immediately across tabs: the pending marker makes the next
      // online request treat the browser as signed out even if this network
      // logout cannot complete while offline. Purge before and after the call so
      // nothing cached can reassert the previous owner.
      setLogoutPendingCookie();
      recordSignedInAccount(null);
      await purgeUserCaches();

      let loggedOut = false;
      try {
        const res = await fetch('/api/auth/logout', {
          method: 'POST',
          cache: 'no-store',
        });
        loggedOut = res.ok;
      } catch {
        // Offline: fail closed below with the generic shell + pending marker.
      }
      await purgeUserCaches();
      if (!loggedOut) {
        // Do not claim success while the httpOnly session cookie may still
        // exist. Replace the DOM synchronously with the generic public shell
        // first (works even when a browser refuses offline navigation), then
        // attempt the offline page; the pending marker completes sign-out on
        // the next online request.
        renderFailClosedShell();
        window.location.replace('/offline.html');
        return;
      }

      clearLogoutPendingCookie();
      await deleteSyncedSets();
      // Full navigation resets the client router cache as well.
      window.location.replace('/login');
    });
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={handleLogout}
      disabled={isPending}
      aria-label={t('logout')}
    >
      <LogOut className="size-4" />
      <span className="ml-2 hidden sm:inline">{t('logout')}</span>
    </Button>
  );
}
