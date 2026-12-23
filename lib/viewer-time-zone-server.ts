import { cookies } from 'next/headers';
import { normalizeViewerTimeZone, VIEWER_TIME_ZONE_COOKIE } from '@/lib/viewer-time-zone';

// The viewer's validated IANA zone from the cookie written by the browser.
// Falls back to UTC before the first visit sync so server and client render
// the same deterministic day boundary on the very first paint.
export async function getViewerTimeZone(): Promise<string> {
  const store = await cookies();
  return normalizeViewerTimeZone(store.get(VIEWER_TIME_ZONE_COOKIE)?.value) ?? 'UTC';
}
