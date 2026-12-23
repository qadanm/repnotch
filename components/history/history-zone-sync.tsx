'use client';

import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { isValidTimeZone } from '@/lib/history-calendar';

// Hands the browser's validated IANA zone to the server when a history detail
// URL has none (e.g. opened from Today). The first client render keeps the
// server zone so hydration is stable; the replace re-renders server data in
// the viewer's real zone. An explicit valid tz (from the calendar link) wins.
export function HistoryZoneSync() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  useEffect(() => {
    let browserZone = '';
    try {
      browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      browserZone = '';
    }
    if (!isValidTimeZone(browserZone)) return;
    const current = search.get('tz');
    if (isValidTimeZone(current)) return;
    const params = new URLSearchParams(search.toString());
    params.set('tz', browserZone);
    router.replace(`${pathname}?${params.toString()}`);
  }, [pathname, router, search]);

  return null;
}
