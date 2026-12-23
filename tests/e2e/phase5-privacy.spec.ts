import { expect, test, type Page } from '@playwright/test';

// Dedicated client IP keeps this file's signups out of the shared per-IP
// registration rate-limit bucket in the full upstream E2E run.
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.111.7.7' } });

function uniqueEmail(prefix = 'phase5-privacy') {
  return `e2e-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.dev`;
}

async function signup(page: Page, name = 'Synthetic Privacy Account') {
  const email = uniqueEmail();
  await page.goto('/signup');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(window.localStorage.getItem('gymcoach-signed-in-account'))),
    )
    .toBeTruthy();
  return { email, name };
}

async function waitForServiceWorker(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          if (!('serviceWorker' in navigator)) return false;
          await navigator.serviceWorker.ready;
          return true;
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
  // First load registers the worker; a controlled reload installs the
  // precache (including /offline.html) before the privacy checks.
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload();
  }
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          if (!navigator.serviceWorker.controller) return false;
          const cached = await caches.match('/offline.html', { ignoreSearch: true });
          return Boolean(cached);
        }),
      { timeout: 25_000 },
    )
    .toBe(true);
}

async function listCacheEntries(page: Page) {
  return page.evaluate(async () => {
    const entries: Array<{ cache: string; url: string }> = [];
    for (const cacheName of await caches.keys()) {
      const cache = await caches.open(cacheName);
      for (const request of await cache.keys()) {
        entries.push({ cache: cacheName, url: request.url });
      }
    }
    return entries;
  });
}

async function browserLocalWalkClock(page: Page) {
  return page.evaluate(() => {
    const now = Date.now();
    const date = new Date(now);
    const pad = (value: number) => String(value).padStart(2, '0');
    return {
      at: now,
      localDate: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  });
}

test('privacy: no authenticated HTML/API in CacheStorage; obsolete page caches are purged; offline navigation is a generic shell', async ({
  page,
  context,
  browserName,
}) => {
  test.setTimeout(120_000);
  const account = await signup(page, 'Synthetic Private Name 7f3a');
  await waitForServiceWorker(page);
  const accountId = await page.evaluate(
    () => window.localStorage.getItem('gymcoach-signed-in-account') ?? '',
  );
  // Generate private account activity whose text must never appear in caches
  // or in the generic offline shell.
  const localClock = await browserLocalWalkClock(page);
  const walkRes = await page.request.post('/api/machines', {
    data: {
      version: 2,
      kind: 'walk',
      id: crypto.randomUUID(),
      generation: 1,
      miles: 0.5,
      minutes: 10,
      at: localClock.at,
      localDate: localClock.localDate,
      timeZone: localClock.timeZone,
      datePrecision: 'interval',
    },
    headers: { 'x-account': accountId },
  });
  expect(walkRes.ok()).toBeTruthy();

  // WebKit's Playwright build throws an internal error navigating while
  // offline; the generic-shell navigation is exercised in Chromium. WebKit
  // still verifies the no-private-cache policy below.
  if (browserName !== 'webkit') {
    await context.setOffline(true);
    // A deep authenticated URL opened offline in a fresh tab gets the generic
    // public shell before hydration. (Do this before reloading the first page:
    // Chromium's Playwright offline emulation can miss a service-worker network
    // target respawned by a reload, which is a harness limitation, not an app cache.)
    const deep = await context.newPage();
    await deep.goto('/history', { waitUntil: 'domcontentloaded' });
    await expect(deep.getByRole('heading', { name: /You’re offline/ })).toBeVisible();
    await expect(deep.locator('body')).not.toContainText('Partial workout');
    await expect(deep.locator('body')).not.toContainText('Walk');
    await expect(deep.locator('body')).not.toContainText(account.email);
    await expect(deep.locator('body')).toContainText(
      'Nothing private from another account or session is shown here.',
    );
    await expect(deep.locator('body')).not.toContainText('Synthetic Private Name');
    await expect(deep.locator('nav')).toHaveCount(0);
    await expect(deep.locator('body a[href="/"]')).toBeVisible();
    await deep.close();
    await context.setOffline(false);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  }

  // Visit several authenticated routes and API responses while the worker controls.
  for (const path of ['/', '/history', '/machines', '/settings']) {
    await page.goto(path);
    await expect(page.locator('main')).toBeVisible();
    if (path === '/history') {
      // History writes the browser timezone into the URL on mount; wait for
      // that replace so the next goto is not interrupted (WebKit).
      await expect(page).toHaveURL(/\/history\?tz=/);
    }
  }
  const snapshotRes = await page.request.get('/api/machines/snapshot', {
    headers: { 'x-account': accountId },
  });
  expect(snapshotRes.ok()).toBeTruthy();
  await page.goto('/');

  // Simulate an older release's shared private caches. The next boot purges
  // them (worker activate + PwaUpdateManager), while the precache remains.
  await page.evaluate(async () => {
    const pages = await caches.open('pages');
    await pages.put(
      '/history',
      new Response('<html><body>OLD PRIVATE HISTORY MARKUP</body></html>', {
        headers: { 'content-type': 'text/html' },
      }),
    );
    const api = await caches.open('api-get');
    await api.put(
      '/api/machines/snapshot',
      new Response('{"old":"private snapshot"}', {
        headers: { 'content-type': 'application/json' },
      }),
    );
    const start = await caches.open('start-url');
    await start.put('/', new Response('<html>old private start</html>'));
  });
  await page.reload();
  await waitForServiceWorker(page);
  await expect
    .poll(async () => (await page.evaluate(() => caches.keys())).join(','), { timeout: 20_000 })
    .not.toMatch(/pages|api-get|start-url/);
  expect(await page.evaluate(() => caches.match('/history'))).toBeFalsy();
  expect(await page.evaluate(() => caches.match('/'))).toBeFalsy();
  expect(
    await page.evaluate(async () =>
      Boolean(await caches.match('/offline.html', { ignoreSearch: true })),
    ),
  ).toBe(true);

  const entries = await listCacheEntries(page);
  expect(entries.length).toBeGreaterThan(0);
  const cacheNames = await page.evaluate(() => caches.keys());
  expect(
    cacheNames.every((name) => /^workbox-precache/.test(name) || name === 'static-assets'),
  ).toBe(true);
  for (const entry of entries) {
    const url = new URL(entry.url);
    expect(url.pathname.startsWith('/api/'), 'never cache API responses').toBe(false);
    expect(entry.url, 'old private markup never survives').not.toContain('OLD%20PRIVATE');
    const allowed =
      url.pathname.startsWith('/_next/static/') ||
      url.pathname === '/offline.html' ||
      url.pathname === '/manifest.json' ||
      url.pathname === '/favicon.ico' ||
      url.pathname.startsWith('/icons/') ||
      url.pathname.startsWith('/brand/') ||
      url.pathname.startsWith('/repnotch/machines/') ||
      url.pathname.startsWith('/worker-') ||
      url.pathname.startsWith('/workbox-');
    expect(allowed, `${entry.cache} → ${url.pathname}`).toBe(true);
    expect(
      ['/', '/history', '/machines', '/settings', '/login', '/signup'].includes(url.pathname),
    ).toBe(false);
  }
  // Private identity and stale cached markup are absent from every cache.
  const cacheBlob = JSON.stringify(entries.map((entry) => entry.url));
  expect(cacheBlob).not.toContain(account.email);
  expect(cacheBlob).not.toContain('Synthetic%20Private');
  expect(cacheBlob).not.toContain('private');

  // A private response itself is marked no-store at the HTTP boundary too.
  const pageRes = await page.request.get('/');
  expect(pageRes.headers()['cache-control']).toContain('no-store');
  const apiRes = await page.request.get('/api/machines/snapshot', {
    headers: { 'x-account': accountId },
  });
  expect(apiRes.ok()).toBeTruthy();
  expect(apiRes.headers()['cache-control']).toContain('no-store');
});

test('privacy: offline logout fails closed in every tab and the next online request completes sign-out', async ({
  page,
  context,
  browserName,
}) => {
  test.setTimeout(120_000);
  await signup(page, 'Synthetic Offline Logout 91bc');
  await waitForServiceWorker(page);
  const account = await page.evaluate(() => localStorage.getItem('gymcoach-signed-in-account'));
  expect(account).toBeTruthy();
  const localClock = await browserLocalWalkClock(page);
  const walkRes = await page.request.post('/api/machines', {
    data: {
      version: 2,
      kind: 'walk',
      id: crypto.randomUUID(),
      generation: 1,
      miles: 0.5,
      minutes: 10,
      at: localClock.at,
      localDate: localClock.localDate,
      timeZone: localClock.timeZone,
      datePrecision: 'interval',
    },
    headers: { 'x-account': account! },
  });
  expect(walkRes.ok()).toBeTruthy();
  await page.reload();
  const cardio = page.getByRole('region', { name: 'Optional cardio' });
  await expect(cardio.getByRole('listitem').filter({ hasText: '10:00' }).first()).toBeVisible({
    timeout: 15_000,
  });

  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(
    second
      .getByRole('region', { name: 'Optional cardio' })
      .getByRole('listitem')
      .filter({ hasText: '10:00' })
      .first(),
  ).toBeVisible();

  // Finish both tabs' initial requests before cutting the connection. A
  // navigation still in flight can consume the pending sign-out marker.
  await Promise.all([page.waitForLoadState('networkidle'), second.waitForLoadState('networkidle')]);
  await context.setOffline(true);
  await expect
    .poll(() => Promise.all([page, second].map((tab) => tab.evaluate(() => navigator.onLine))))
    .toEqual([false, false]);
  await page.getByRole('button', { name: 'Log out' }).click();
  // Offline logout does not claim success: it synchronously shows the generic
  // public shell (URL `/offline.html` when navigation succeeds; WebKit may
  // refuse offline navigation and keep `/`, still with the generic shell) and
  // marks the browser signed out for the next online request.
  await expect(page.getByRole('heading', { name: /You’re offline/ })).toBeVisible();
  if (browserName !== 'webkit') await expect(page).toHaveURL(/\/offline\.html$/);
  await expect(page.locator('body')).not.toContainText('Synthetic Offline Logout');
  await expect(page.locator('body')).not.toContainText(account!);
  let cookies = await context.cookies();
  expect(cookies.find((cookie) => cookie.name === 'repnotch-logout-pending')?.value).toBe('1');
  expect(cookies.find((cookie) => cookie.name === 'gymcoach-session')).toBeTruthy();

  // The other open tab sees the account change and fails closed too. Its
  // navigation to `/` is answered by the service worker with the generic
  // offline shell (the URL may stay `/` because the worker responded).
  await expect(second.getByRole('heading', { name: /You’re offline/ })).toBeVisible({
    timeout: 15_000,
  });
  await expect(second.locator('body')).not.toContainText('Partial workout recorded');
  await expect(second.locator('body')).not.toContainText(account!);

  await context.setOffline(false);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(account!);
  cookies = await context.cookies();
  expect(cookies.find((cookie) => cookie.name === 'repnotch-logout-pending')).toBeFalsy();
  expect(cookies.find((cookie) => cookie.name === 'gymcoach-session')).toBeFalsy();
  await second.close();
});

test('privacy: online logout in one tab navigates a stale tab away from the previous account marker', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'WebKit offline/reload navigation limitation');
  test.setTimeout(120_000);
  await signup(page);
  await page.goto('/machines');
  await page
    .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
    .click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await page.getByLabel('Load (lb)', { exact: true }).fill('45');
  await page.getByLabel('Reps', { exact: true }).fill('11');
  await page.getByLabel('Effort (optional)').selectOption('unknown');
  await page.getByRole('button', { name: /Log set 1 of 2/ }).click();
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await page.getByRole('button', { name: /End rest early/ }).click();
  await expect(page.getByText('Set 1 · 45 lb × 11')).toBeVisible();

  const other = await context.newPage();
  await other.goto('/more');
  await other.getByRole('complementary').getByRole('button', { name: 'Log out' }).click();
  await expect(other).toHaveURL(/\/login$/);

  // The stale tab never keeps showing the old workout after another tab logs out.
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#station-heading')).toHaveCount(0);
  await expect(page.getByText(/45 lb/)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await other.close();
});
