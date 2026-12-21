// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  isPerUserCache,
  isRetiredExerciseMediaEntry,
  purgeRetiredExerciseMediaCache,
  purgeUserCaches,
} from './pwa-cache';

function stubCaches(names: string[]) {
  const deleted: string[] = [];
  const caches = {
    keys: vi.fn(async () => names),
    delete: vi.fn(async (name: string) => {
      deleted.push(name);
      return true;
    }),
  };
  vi.stubGlobal('caches', caches);
  return { caches, deleted };
}

describe('purgeUserCaches (#357)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('deletes the per-user caches and keeps the build-asset caches', async () => {
    const { deleted } = stubCaches([
      'api-get',
      'pages',
      'start-url',
      'workbox-precache-v2-http://localhost/',
      'static-assets',
    ]);

    await purgeUserCaches();

    expect(deleted.sort()).toEqual(['api-get', 'pages', 'start-url']);
  });

  it('treats an unknown cache as per-user', () => {
    expect(isPerUserCache('some-future-cache')).toBe(true);
    expect(isPerUserCache('static-assets')).toBe(false);
  });

  it('treats a leftover retired media cache as disposable, never shared', () => {
    expect(isPerUserCache('exercise-media')).toBe(true);
  });

  it('resolves without throwing when CacheStorage fails', async () => {
    const { caches } = stubCaches([]);
    caches.keys.mockRejectedValueOnce(new Error('SecurityError'));

    await expect(purgeUserCaches()).resolves.toBeUndefined();
  });

  it('resolves when CacheStorage is unavailable', async () => {
    expect('caches' in window).toBe(false);
    await expect(purgeUserCaches()).resolves.toBeUndefined();
  });
});

describe('purgeRetiredExerciseMediaCache', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('deletes old exercise-media caches and leaves app caches alone', async () => {
    const deleted: string[] = [];
    vi.stubGlobal('caches', {
      keys: vi.fn(async () => [
        'exercise-media',
        'exercise-media-v2',
        'static-assets',
        'pages',
        'workbox-precache-v2-http://localhost/',
      ]),
      delete: vi.fn(async (name: string) => {
        deleted.push(name);
        return true;
      }),
    });
    await purgeRetiredExerciseMediaCache();
    expect(deleted.sort()).toEqual(['exercise-media', 'exercise-media-v2']);
  });

  it('recognizes retired entries by cache name or URL path', () => {
    expect(isRetiredExerciseMediaEntry({ cacheName: 'exercise-media' })).toBe(true);
    expect(isRetiredExerciseMediaEntry({ url: 'http://localhost/exercise-media/a/0.jpg' })).toBe(
      true,
    );
    expect(isRetiredExerciseMediaEntry({ cacheName: 'static-assets' })).toBe(false);
    expect(isRetiredExerciseMediaEntry({ url: 'http://localhost/icons/icon-192.png' })).toBe(false);
    expect(isRetiredExerciseMediaEntry({})).toBe(false);
  });

  it('resolves without throwing when CacheStorage fails or is unavailable', async () => {
    vi.stubGlobal('caches', {
      keys: vi.fn(async () => {
        throw new Error('SecurityError');
      }),
    });
    await expect(purgeRetiredExerciseMediaCache()).resolves.toBeUndefined();
    vi.unstubAllGlobals();
    await expect(purgeRetiredExerciseMediaCache()).resolves.toBeUndefined();
  });
});
