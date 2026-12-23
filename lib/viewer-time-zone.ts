import { isValidTimeZone } from '@/lib/history-calendar';

export const VIEWER_TIME_ZONE_COOKIE = 'repnotch_tz';

// Cookie values may arrive URI-encoded; accept either form and only return a
// real IANA zone.
export function normalizeViewerTimeZone(value: string | undefined | null): string | null {
  if (!value) return null;
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    decoded = value;
  }
  return isValidTimeZone(decoded) ? decoded : null;
}
