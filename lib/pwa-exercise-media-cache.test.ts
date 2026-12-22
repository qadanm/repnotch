import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Upstream exercise frames were removed from the distribution
// (data/exercise-media.json). The service worker must not precache or
// runtime-cache anything under /exercise-media, and old cache entries are
// purged on the next page load (lib/pwa-cache.ts).

const require = createRequire(import.meta.url);
const { PUBLIC_PRECACHE_EXCLUDES, isCacheablePage } = require('./pwa-runtime-caching.cjs') as {
  PUBLIC_PRECACHE_EXCLUDES: string[];
  isCacheablePage: (context: { request: { mode: string }; url: URL }) => boolean;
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
    // The surviving page rule is intact, and authenticated API responses are
    // network-only (no CacheStorage entry another account could read).
    expect(config).toMatch(
      /urlPattern: isCacheablePage,\s+handler: 'NetworkFirst',\s+options: \{\s+cacheName: 'pages'/,
    );
    expect(config).not.toMatch(/urlPattern:[^\n]*\n?[^\n]*startsWith\('\/api\/'\)/);
    // Cached entries from older installs are still purged by cache name.
    expect(readFileSync(path.join(ROOT, 'lib', 'pwa-cache.ts'), 'utf8')).not.toContain(
      "'static-assets', 'api-get'",
    );
  });

  it('keeps the page cache matcher unchanged', () => {
    const page = (pathname: string, mode = 'navigate') => ({
      request: { mode },
      url: new URL('https://gym.example' + pathname),
    });
    expect(isCacheablePage(page('/machines'))).toBe(true);
    expect(isCacheablePage(page('/login'))).toBe(false);
    expect(isCacheablePage(page('/signup'))).toBe(false);
    expect(isCacheablePage(page('/api/machines', 'cors'))).toBe(false);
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
    expect(precached).toEqual(expect.arrayContaining(['manifest.json', 'icons/icon-192.png']));
  });
});
