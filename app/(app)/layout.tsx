import { AppShell } from '@/components/shared/app-shell';
import { SyncBootstrap } from '@/components/shared/sync-bootstrap';
import { getCurrentUserId } from '@/lib/auth';

// Layout for protected routes (post-login).
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // From the session cookie, no database call. The offline queue is scoped to
  // this account (issue #490).
  const userId = await getCurrentUserId();
  return (
    <div className="min-h-screen lg:flex">
      <SyncBootstrap userId={userId} />
      <AppShell userId={userId}>{children}</AppShell>
    </div>
  );
}
