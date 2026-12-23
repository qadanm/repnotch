import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { defaultLocale, isLocale, localeCookieName } from './config';
import { loadMessages } from './messages';
import { normalizeViewerTimeZone, VIEWER_TIME_ZONE_COOKIE } from '@/lib/viewer-time-zone';

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const requestedLocale = cookieStore.get(localeCookieName)?.value;
  const locale = isLocale(requestedLocale) ? requestedLocale : defaultLocale;

  return {
    locale,
    messages: await loadMessages(locale),
    timeZone: normalizeViewerTimeZone(cookieStore.get(VIEWER_TIME_ZONE_COOKIE)?.value) ?? 'UTC',
  };
});
