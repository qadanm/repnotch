import { normalizeViewerTimeZone, VIEWER_TIME_ZONE_COOKIE } from '@/lib/viewer-time-zone';

export function resolveViewerTimeZoneCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const entry = document.cookie
    .split('; ')
    .find((part) => part.startsWith(`${VIEWER_TIME_ZONE_COOKIE}=`));
  if (!entry) return null;
  return normalizeViewerTimeZone(entry.slice(VIEWER_TIME_ZONE_COOKIE.length + 1));
}
