// PWA via @ducanh2912/next-pwa (the maintained successor to next-pwa, which
// did not support Next 15). Phase 5 privacy policy: authenticated HTML, RSC
// and API responses are never stored in CacheStorage. Only public static
// assets are runtime-cached; generic offline navigation fallback is provided
// by worker/index.js using the public /offline.html shell.
const {
  isApiRequest,
  isStaticPublicAsset,
  PUBLIC_PRECACHE_EXCLUDES,
} = require('./lib/pwa-runtime-caching.cjs');
const withPWA = require('@ducanh2912/next-pwa').default({
  dest: 'public',
  register: true,
  // Disabled in dev to avoid aggressive caching during hot-reload.
  disable: process.env.NODE_ENV === 'development',
  // Do not precache the authenticated start URL, swap its HTML dynamically or
  // cache any front-end navigation. Those were the Phase 4 shared HTML leak
  // surfaces.
  cacheStartUrl: false,
  dynamicStartUrl: false,
  cacheOnFrontEndNav: false,
  aggressiveFrontEndNavCaching: false,
  reloadOnOnline: false,
  // Retired upstream exercise frames (public/exercise-media) are never
  // precached or runtime-cached; the app renders setup notes instead.
  publicExcludes: PUBLIC_PRECACHE_EXCLUDES,
  workboxOptions: {
    skipWaiting: true,
    clientsClaim: true,
    cleanupOutdatedCaches: true,
    // Do not pre-cache API routes: too volatile and auth-dependent.
    exclude: [/middleware-manifest\.json$/, /app-build-manifest\.json$/],
    runtimeCaching: [
      // Authenticated API/RSC and private downloads are network-only.
      {
        urlPattern: isApiRequest,
        handler: 'NetworkOnly',
      },
      // Public versioned static assets only: CacheFirst (long-lived).
      {
        urlPattern: isStaticPublicAsset,
        handler: 'CacheFirst',
        options: {
          cacheName: 'static-assets',
          expiration: { maxEntries: 200, maxAgeSeconds: 30 * 24 * 60 * 60 },
        },
      },
    ],
  },
});
const withNextIntl = require('next-intl/plugin')('./i18n/request.ts');
const { headers } = require('./lib/security-headers.cjs');

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  headers,
};

module.exports = withPWA(withNextIntl(nextConfig));
