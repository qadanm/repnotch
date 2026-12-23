import { requireSession } from '@/lib/auth';
import { loadMachineSnapshot } from '@/lib/machines-server';
import { loadMachinePreferences } from '@/lib/machines-preferences-server';
import { TodayDashboard } from '@/components/shared/today-dashboard';
import { getViewerTimeZone } from '@/lib/viewer-time-zone-server';

export default async function DashboardPage() {
  const session = await requireSession();
  const [snapshot, preferences, timeZone] = await Promise.all([
    loadMachineSnapshot(session.userId),
    loadMachinePreferences(session.userId),
    getViewerTimeZone(),
  ]);
  return (
    <main className="flex-1 px-4 py-6 sm:px-6">
      <TodayDashboard
        userId={session.userId}
        snapshot={snapshot}
        preferences={preferences}
        initialTimeZone={timeZone}
      />
    </main>
  );
}
