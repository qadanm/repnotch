// Service worker route matchers, shared by next.config.js and the tests.
//
// Workbox writes each matcher into sw.js as source text (Function#toString),
// so a matcher must not use anything defined outside its own body.
//
// Phase 5 privacy policy: authenticated HTML and API/RSC responses are never
// stored in CacheStorage. Only immutable versioned build assets and this
// project's public static icons/brand/machine drawings are runtime-cached. A
// failed same-origin navigation gets the generic public /offline.html shell
// from worker/index.js, never a cached signed-in page.

function isApiRequest({ url }) {
  if (url.origin !== self.location.origin) return false;
  return url.pathname === '/api' || url.pathname.startsWith('/api/');
}

function isStaticPublicAsset({ url }) {
  if (url.origin !== self.location.origin) return false;
  const path = url.pathname;
  if (path.startsWith('/_next/static/')) return true;
  if (path === '/manifest.json' || path === '/favicon.ico') return true;
  if (
    path.startsWith('/icons/') ||
    path.startsWith('/brand/') ||
    path.startsWith('/repnotch/machines/')
  ) {
    return /\.(?:png|svg|webp|ico|jpe?g|woff2?)$/.test(path);
  }
  return false;
}

// Kept as an explicit false for older tests/callers: no page is cacheable now.
function isCacheablePage() {
  return false;
}

// Shared upstream exercise frames were removed from the distribution (see
// data/exercise-media.json). Their folder stays out of the precache manifest
// so a reintroduced file can never be installed into the app shell; old
// runtime cache entries are deleted by purgeRetiredExerciseMediaCache() in
// lib/pwa-cache.ts.
//
// The first entry is the plugin's default, which an explicit list replaces.
const PUBLIC_PRECACHE_EXCLUDES = ['!noprecache/**/*', '!exercise-media/**/*'];

module.exports = {
  isApiRequest,
  isStaticPublicAsset,
  isCacheablePage,
  PUBLIC_PRECACHE_EXCLUDES,
};
