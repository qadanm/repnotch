import type { Metadata } from 'next';
import { requireSession } from '@/lib/auth';
import { loadMachineSnapshot } from '@/lib/machines-server';
import { loadMachinePreferences } from '@/lib/machines-preferences-server';
import Tracker from './tracker';

export const metadata: Metadata = {
  title: 'Machine Day',
};

// Authenticated server reader: loads a bounded snapshot (week sessions, latest
// matching results per physical machine, recent measurements) and hands it to
// the small client controller. The heavy lifting for the workout lives in the
// account-scoped IndexedDB stores on the client.
export default async function MachinesPage() {
  const { userId } = await requireSession();
  const [snapshot, preferences] = await Promise.all([
    loadMachineSnapshot(userId),
    loadMachinePreferences(userId),
  ]);
  return <Tracker key={userId} userId={userId} snapshot={snapshot} preferences={preferences} />;
}
