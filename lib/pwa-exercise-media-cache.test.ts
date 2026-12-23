import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// Upstream exercise frames were removed from the distribution
// (data/exercise-media.json). The service worker must not precache or
// runtime-cache anything under /exercise-media, and old cache entries are
// purged on the next page load (lib/pwa-cache.ts).

const require = createRequire(import.meta.url);
const { PUBLIC_PRECACHE_EXCLUDES, isCacheablePage, isStaticPublicAsset } =
  require('./pwa-runtime-caching.cjs') as {
    PUBLIC_PRECACHE_EXCLUDES: string[];
    isCacheablePage: (context: { request: { mode: string }; url: URL }) => boolean;
    isStaticPublicAsset: (context: { url: URL }) => boolean;
  };
const ROOT = path.join(__dirname, '..');

describe('retired exercise media in the service worker config', () => {
  it('leaves the media folder out of the precache and defines no media runtime cache', () => {
    expect(PUBLIC_PRECACHE_EXCLUDES).toEqual(['!noprecache/**/*', '!exercise-media/**/*']);
    const config = readFileSync(path.join(ROOT, 'next.config.js'), 'utf8');
    expect(config).not.toMatch(/EXERCISE_MEDIA_CACHE/);
    expect(config).not.toMatch(/cacheName:\s*['"]exercise-media['"]/);
    expect(config).not.toMatch(/\/exercise-media\//);
    expect(config).toMatch(/publicExcludes: PUBLIC_PRECACHE_EXCLUDES,/);
    // Phase 5 removed HTML/start-url caches entirely; API is network-only and
    // only public static assets use the CacheFirst runtime cache.
    expect(config).not.toMatch(/handler:\s*['"]NetworkFirst['"]/);
    expect(config).not.toContain("cacheName: 'pages'");
    expect(config).toContain('cacheStartUrl: false');
    expect(config).toContain('dynamicStartUrl: false');
    expect(config).toMatch(/urlPattern: isApiRequest,\s+handler:\s*'NetworkOnly'/);
    expect(config).toMatch(/urlPattern: isStaticPublicAsset,\s+handler:\s*'CacheFirst'/);
    // Cached entries from older installs are still purged by cache name.
    expect(readFileSync(path.join(ROOT, 'lib', 'pwa-cache.ts'), 'utf8')).not.toContain(
      "'static-assets', 'api-get'",
    );
  });

  it('never caches HTML and allows only public static assets', () => {
    const page = (pathname: string, mode = 'navigate') => ({
      request: { mode },
      url: new URL('https://gym.example' + pathname),
    });
    for (const pathname of ['/machines', '/login', '/signup', '/api/machines']) {
      expect(isCacheablePage(page(pathname))).toBe(false);
    }
    vi.stubGlobal('self', { location: { origin: 'https://gym.example' } });
    expect(isStaticPublicAsset({ url: new URL('https://gym.example/icons/icon-192.png') })).toBe(
      true,
    );
    expect(isStaticPublicAsset({ url: new URL('https://gym.example/machines') })).toBe(false);
    vi.unstubAllGlobals();
  });

  it('does not precache any retired exercise media file', () => {
    const pluginRequire = createRequire(require.resolve('@ducanh2912/next-pwa'));
    const fg = pluginRequire('fast-glob') as {
      sync: (p: string[], o: { cwd: string }) => string[];
    };
    const precached = fg.sync(
      [
        '**/*',
        '!{workbox,fallback,swe-worker,worker}-*.js',
        '!{workbox,fallback,swe-worker,worker}-*.js.map',
        '!sw.js',
        '!sw.js.map',
        ...PUBLIC_PRECACHE_EXCLUDES,
      ],
      { cwd: path.join(ROOT, 'public') },
    );
    expect(precached.filter((file) => file.startsWith('exercise-media/'))).toEqual([]);
    expect(precached).toEqual(
      expect.arrayContaining(['manifest.json', 'icons/icon-192.png', 'offline.html']),
    );
  });
});
