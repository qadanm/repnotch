/* eslint-env serviceworker */
// Custom service-worker additions for Repnotch Phase 5.
//
// 1) Authenticated HTML is never cached. Every same-origin navigation goes to
//    the network; when offline it receives the public generic /offline.html
//    shell (precached, no private identity/body/history). Workbox-only runtime
//    caches stay limited to public static assets and the precache manifest.
// 2) On activation, obsolete caches from older releases (`pages`, `api-get`,
//    `start-url`, retired media, etc.) are deleted. Only the versioned precache
//    and the public static-assets cache survive.
const OFFLINE_URL = '/offline.html';
const SHARED_CACHE_PREFIXES = ['workbox-precache', 'static-assets'];

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === OFFLINE_URL || url.pathname.startsWith('/api/')) return;
  event.respondWith(
    (async () => {
      try {
        return await fetch(request);
      } catch {
        const cached = await caches.match(OFFLINE_URL, { ignoreSearch: true });
        if (cached) return cached;
        return new Response(
          '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Repnotch</title><body style="font:16px system-ui;padding:24px"><h1>You’re offline.</h1><p>Reconnect and open Repnotch to continue. No private data is shown in this shell.</p><a href="/">Try again</a></body>',
          {
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          },
        );
      }
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const names = await caches.keys();
        await Promise.all(
          names
            .filter((name) => !SHARED_CACHE_PREFIXES.some((prefix) => name.startsWith(prefix)))
            .map((name) => caches.delete(name)),
        );
      } catch {
        // Best-effort migration; page-level purge also runs on boot.
      }
    })(),
  );
});
