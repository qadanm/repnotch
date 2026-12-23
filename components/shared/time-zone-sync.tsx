'use client';

import { useEffect } from 'react';
import { isValidTimeZone } from '@/lib/history-calendar';
import { resolveViewerTimeZoneCookie } from '@/components/shared/time-zone-cookie';
import { VIEWER_TIME_ZONE_COOKIE } from '@/lib/viewer-time-zone';

// Hands the browser's IANA zone to the server through a first-party cookie so
// server rendering, next-intl formatters and the browser agree on the day
// boundary and clock. Runs once per zone change; a refresh re-renders with the
// new zone while keeping the first hydration deterministic (cookie or UTC).
export function TimeZoneSync() {
  useEffect(() => {
    let browserZone = '';
    try {
      browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      browserZone = '';
    }
    if (!isValidTimeZone(browserZone)) return;
    if (resolveViewerTimeZoneCookie() === browserZone) return;
    const encoded = encodeURIComponent(browserZone);
    document.cookie = `${VIEWER_TIME_ZONE_COOKIE}=${encoded}; path=/; max-age=31536000; SameSite=Lax`;
  }, []);
  return null;
}
