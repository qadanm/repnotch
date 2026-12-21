import { AppHeader } from '@/components/shared/app-header';
import { SyncBootstrap } from '@/components/shared/sync-bootstrap';
import { getCurrentUserId } from '@/lib/auth';

// Layout for protected routes (post-login).
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // From the session cookie, no database call. The offline queue is scoped to
  // this account (issue #490).
  const userId = await getCurrentUserId();
  return (
    <div className="flex min-h-screen flex-col">
      <SyncBootstrap userId={userId} />
      <AppHeader userId={userId} />
      {children}
    </div>
  );
}
