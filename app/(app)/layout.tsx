import { AppShell } from '@/components/shared/app-shell';
import { SyncBootstrap } from '@/components/shared/sync-bootstrap';
import { getCurrentUserId } from '@/lib/auth';
import { TimeZoneSync } from '@/components/shared/time-zone-sync';

// Layout for protected routes (post-login).
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // From the session cookie, no database call. The offline queue is scoped to
  // this account (issue #490).
  const userId = await getCurrentUserId();
  return (
    <div className="min-h-screen lg:flex">
      <SyncBootstrap userId={userId} />
      <TimeZoneSync />
      <AppShell userId={userId}>{children}</AppShell>
    </div>
  );
}
