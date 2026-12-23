'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import {
  purgeAuthPageCacheEntries,
  purgeRetiredExerciseMediaCache,
  purgeUserCaches,
} from '@/lib/pwa-cache';

interface Props {
  // Test seam only: production renders the manager with no props and reloads
  // through window.location. Injecting a stub keeps the lifecycle tests free
  // of a real navigation.
  reloadPage?: () => void;
}

// A live session keeps its position, mode and half-typed set in component
// state, so a forced reload there drops the lifter back to exercise 1. Updates
// arriving on these routes wait for the next navigation away or the next
// return to the tab.
const LIVE_SESSION_ROUTE_PREFIX = '/session/';
const OPEN_DIALOG_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], dialog[open]';

// Guard against a reload cycle across page loads (mixed-version serving during
// a rolling deploy can make each reload install the other service worker). One
// update reload per window; a second one within it keeps the current bundle
// until a natural navigation.
export const RELOAD_GUARD_STORAGE_KEY = 'gymcoach.pwa.update-reload';
export const RELOAD_GUARD_WINDOW_MS = 30_000;

export function isLiveSessionRoute(pathname: string | null): boolean {
  return (
    pathname !== null &&
    (pathname.startsWith(LIVE_SESSION_ROUTE_PREFIX) ||
      pathname === '/machines' ||
      pathname.startsWith('/machines/'))
  );
}

export function reloadedRecently(now = Date.now()): boolean {
  try {
    const raw = window.sessionStorage.getItem(RELOAD_GUARD_STORAGE_KEY);
    if (!raw) return false;
    const at = Number(raw);
    return Number.isFinite(at) && now - at < RELOAD_GUARD_WINDOW_MS;
  } catch {
    return false;
  }
}

function markReloaded(now = Date.now()) {
  try {
    window.sessionStorage.setItem(RELOAD_GUARD_STORAGE_KEY, String(now));
  } catch {
    // Storage can be unavailable (private mode, quota); the in-page flag still
    // prevents a double reload within this page load.
  }
}

function reloadCurrentPage() {
  window.location.reload();
}

export function PwaUpdateManager({ reloadPage = reloadCurrentPage }: Props = {}) {
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  // Set when a controller replacement was seen but the page could not be
  // reloaded at that moment (hidden tab, or a live session on screen).
  const reloadPendingRef = useRef(false);
  const reloadRef = useRef<() => void>(() => {});

  // Once per page load: drop what an earlier service worker cached for the
  // login and signup pages (#593) and retired upstream exercise frames.
  useEffect(() => {
    // Phase 5: delete any legacy per-user caches (including old `pages`,
    // `api-get` and `start-url`) on every boot. Nothing private is cached by
    // the new worker, so this only removes stale releases' data. Run them in
    // sequence: purgeAuthPageCacheEntries opens every remaining cache and
    // must not race the per-user deletion by reopening a just-deleted cache.
    void (async () => {
      await purgeUserCaches();
      await purgeAuthPageCacheEntries();
      await purgeRetiredExerciseMediaCache();
    })();
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    let controller = navigator.serviceWorker.controller;
    let reloading = false;

    function reloadForUpdate() {
      if (reloading) return;
      // A cold navigation offline can only serve the generic fallback. Keep
      // the open tab and any half-entered set or optional cardio form intact.
      if (
        document.visibilityState !== 'visible' ||
        navigator.onLine === false ||
        isLiveSessionRoute(pathnameRef.current) ||
        document.querySelector(OPEN_DIALOG_SELECTOR)
      ) {
        reloadPendingRef.current = true;
        return;
      }
      if (reloadedRecently()) {
        reloadPendingRef.current = false;
        return;
      }

      reloading = true;
      markReloaded();
      reloadPage();
    }
    reloadRef.current = reloadForUpdate;

    function handleControllerChange() {
      // A controller appearing for the first time is the initial PWA install,
      // not an update to a page that is already running.
      if (controller === null) {
        controller = navigator.serviceWorker.controller;
        return;
      }

      reloadForUpdate();
    }

    async function checkForUpdate() {
      try {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration?.update();
      } catch {
        // Best effort. The current page stays usable without a network.
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState !== 'visible') return;
      if (reloadPendingRef.current) {
        reloadForUpdate();
        return;
      }
      void checkForUpdate();
    }

    function handlePageShow(event: PageTransitionEvent) {
      // Restoring a page from the back/forward cache need not reload JS.
      if (event.persisted) handleVisibilityChange();
    }

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    void navigator.serviceWorker.ready
      .then((registration) => registration.update())
      .catch(() => {});

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [reloadPage]);

  // A pending update reload fires once the app navigates off the live session.
  useEffect(() => {
    pathnameRef.current = pathname;
    if (reloadPendingRef.current && !isLiveSessionRoute(pathname)) {
      reloadRef.current();
    }
  }, [pathname]);

  return null;
}
