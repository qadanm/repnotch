// Service worker route matchers, shared by next.config.js and the tests.
//
// Workbox writes each matcher into sw.js as source text (Function#toString),
// so a matcher must not use anything defined outside its own body.

// App pages kept for offline use: every page navigation except the API and
// the login and signup pages. Those two are useless offline, and before #593
// a form submitted before the page was interactive reached them as
// `/login?email=...&password=...`, a URL that must never be stored.
function isCacheablePage({ request, url }) {
  return (
    request.mode === 'navigate' &&
    !url.pathname.startsWith('/api/') &&
    url.pathname !== '/login' &&
    url.pathname !== '/signup'
  );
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
  isCacheablePage,
  PUBLIC_PRECACHE_EXCLUDES,
};
