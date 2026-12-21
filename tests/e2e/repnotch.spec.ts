import { deflateSync } from 'node:zlib';
import { test, expect, type Page } from '@playwright/test';

// Repnotch acceptance flows on the production build against a disposable
// PostgreSQL database. Every test creates its own synthetic account; no
// production data, tokens or real photos are used.

const PIN_LABEL = 'Actual stack pins in lb (optional)';

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

// Synthetic 16x16 PNG (no binary fixture in the repo, no personal photo).
function solidPng(r: number, g: number, b: number, size = 16): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const offset = y * (size * 3 + 1) + 1 + x * 3;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
    }
  }
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

const PHOTO_PNG = solidPng(210, 80, 40);

let ipSuffix = 0;
test.beforeEach(async ({ context }) => {
  ipSuffix = (ipSuffix + 1) % 200;
  const ip = `10.${90 + (ipSuffix % 50)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`;
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': ip });
});

function uniqueEmail(prefix = 'repnotch') {
  return `e2e-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.dev`;
}

async function signup(page: Page) {
  const email = uniqueEmail();
  await page.goto('/signup');
  await page.getByLabel('Name').fill('Repnotch E2E');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  return email;
}

async function startWorkout(page: Page) {
  await page.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
}

async function ensureSetupOpen(page: Page) {
  const details = page.locator('details', { hasText: 'Machine photo and settings' }).first();
  const open = await details.evaluate((el) => (el as HTMLDetailsElement).open);
  if (!open) await details.locator('summary').click();
  return details;
}

async function saveSetup(page: Page, values: { seat?: string; pins?: string }) {
  await ensureSetupOpen(page);
  if (values.seat !== undefined) await page.getByLabel('Seat position').fill(values.seat);
  if (values.pins !== undefined) await page.getByLabel(PIN_LABEL).fill(values.pins);
  const persisted = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/machines/setup') &&
      response.request().method() === 'POST' &&
      response.status() === 200,
    { timeout: 15_000 },
  );
  await page.getByRole('button', { name: 'Save setup' }).click();
  await persisted;
  await expect(page.getByText('Setup saved.').first()).toBeVisible({ timeout: 15_000 });
}

async function skipRest(page: Page) {
  const skip = page.getByRole('button', { name: 'Skip', exact: true });
  if ((await skip.count()) > 0) await skip.click();
}

async function logSet(page: Page, lb: number, reps: number, easy: boolean) {
  await page.getByLabel('Weight (lb)').fill(String(lb));
  await page.getByLabel('Reps · aim for 10 to 12').fill(String(reps));
  const easyBox = page.getByLabel('I had at least 2 reps left');
  if (easy) await easyBox.check();
  else await easyBox.uncheck();
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
}

async function finishEarly(page: Page) {
  await page.getByRole('button', { name: 'Finish early' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 15_000 });
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

test('today: first use starts with machines, keeps every section and drops zoom clamp', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await signup(page);

  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Your last set, right where you left it.' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start with machines' }).first()).toBeVisible();
  const skip = page.getByRole('link', { name: 'Skip setup' });
  await expect(skip).toHaveAttribute('href', '#other-training');
  await expect(page.getByText('No body metrics, photo or gym membership required.')).toBeVisible();
  await expect(page.locator('#other-training')).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Sections' });
  for (const name of [
    'Home',
    'Machines',
    'History',
    'Progress',
    'Coach',
    'Chat',
    'Programs',
    'Catalog',
    'Settings',
  ]) {
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  }

  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(viewport).not.toMatch(/maximum-scale|user-scalable\s*=\s*no/i);
  expect(await page.locator('link[rel="manifest"]').getAttribute('href')).toBe('/manifest.json');
  const manifestResponse = await page.request.get('/manifest.json');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as {
    name: string;
    short_name: string;
    start_url: string;
    scope: string;
    display: string;
    icons: Array<{ src: string; purpose?: string }>;
  };
  expect(manifest).toMatchObject({
    name: 'Repnotch',
    short_name: 'Repnotch',
    start_url: '/',
    scope: '/',
    display: 'standalone',
  });
  expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
  for (const asset of [
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/icon-maskable-512.png',
    '/icons/apple-touch-icon.png',
    '/brand/repnotch-ink.svg',
    '/brand/repnotch-paper.svg',
    '/brand/selector.jpg',
  ]) {
    const res = await page.request.get(asset);
    expect(res.status(), asset).toBe(200);
  }
  expect(errors).toEqual([]);
});

test('today: a suggested walking day opens the walk first', async ({ page }) => {
  // Tuesday 22 Dec 2026, local browser calendar: a suggested walking day.
  await page.clock.install({ time: new Date(2026, 11, 22, 9, 0, 0) });
  await signup(page);
  const openWalk = page.getByRole('link', { name: 'Open today’s walk' });
  await expect(openWalk).toBeVisible();
  await expect(openWalk).toHaveAttribute('href', '/machines#walk-heading');
  await openWalk.click();
  await expect(page).toHaveURL(/\/machines#walk-heading$/);
  await expect(page.getByRole('heading', { name: 'Daily walk' })).toBeInViewport();
  const walkBox = await page.locator('#walk').boundingBox();
  const planBox = await page.getByRole('heading', { name: 'Today', exact: true }).boundingBox();
  expect(walkBox).not.toBeNull();
  expect(planBox).not.toBeNull();
  expect(walkBox!.y).toBeLessThan(planBox!.y);
});

test('today: an unfinished circuit is resumed before any new start', async ({ page }) => {
  await signup(page);
  await page.goto('/machines');
  await startWorkout(page);
  await logSet(page, 45, 11, false);
  await expect(page.getByText('Set 1 · 45 lb × 11')).toBeVisible();

  await page.getByRole('link', { name: 'Repnotch' }).click();
  await expect(page).toHaveURL('/');
  const resume = page.getByRole('link', { name: 'Resume unfinished circuit' });
  await expect(resume).toBeVisible();
  await expect(page.getByText('1 of 16 sets logged · saved on this phone')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Start with machines', exact: true })).toHaveCount(0);

  await resume.click();
  await expect(page).toHaveURL(/\/machines$/);
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Set 1 · 45 lb × 11')).toBeVisible();
});

test('pins: a real next pin is offered, a second unit starts clean and survives reload; gaps hold', async ({
  page,
}) => {
  await signup(page);
  await page.goto('/machines');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await startWorkout(page);
  await saveSetup(page, { seat: '4', pins: '50, 55, 60' });

  await logSet(page, 50, 12, true);
  await expect(page.getByText('Set 1 · 50 lb × 12')).toBeVisible();
  await skipRest(page);
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('50');
  await logSet(page, 50, 12, true);
  await expect(page.locator('#station-heading')).toHaveText('Chest press');
  await skipRest(page);
  await finishEarly(page);

  // Returning to the same physical machine offers the next real pin (55).
  await page.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('55');
  await expect(
    page.getByText('Try 55 lb. Both sets had 12+ reps with 2+ left, and this is the next pin.'),
  ).toBeVisible();
  await expect(page.getByText(/Seat 4/).first()).toBeVisible();

  // Switching to a second physical unit reloads only its own (empty) history.
  await ensureSetupOpen(page);
  await page.getByLabel('Machine number (optional)').fill('2');
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByText(/Machine #2/).first()).toBeVisible();
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('');
  await expect(page.getByText('First visit · Choose a comfortable starting weight.')).toBeVisible();
  await expect(page.getByText(/Try 55 lb/)).toHaveCount(0);

  // The stale load from machine 1 must never come back after a reload.
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText(/Machine #2/).first()).toBeVisible();
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('');
  await expect(page.getByText('First visit · Choose a comfortable starting weight.')).toBeVisible();
  await expect(page.getByText(/Try 55 lb/)).toHaveCount(0);

  // Machine 2 keeps its own settings; switching back restores machine 1.
  await saveSetup(page, { seat: '9', pins: '60, 70' });
  await ensureSetupOpen(page);
  await page.getByLabel('Machine number (optional)').fill('');
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('55');
  await expect(page.getByText(/Try 55 lb/)).toBeVisible();

  // Changing the real stack to 50, 60 makes the next pin too large a jump.
  await ensureSetupOpen(page);
  await page.getByLabel(PIN_LABEL).fill('50, 60');
  const gapPersisted = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/machines/setup') &&
      response.request().method() === 'POST' &&
      response.status() === 200,
    { timeout: 15_000 },
  );
  await page.getByRole('button', { name: 'Save setup' }).click();
  await gapPersisted;
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('50');
  await expect(
    page.getByText('Repeat 50 lb. The next pin is more than 10% heavier.'),
  ).toBeVisible();
});

test('circuit: rest announces readiness once, never auto-logs, and defer can be undone', async ({
  page,
}) => {
  await page.clock.install();
  await signup(page);
  await page.goto('/machines');
  await startWorkout(page);
  await logSet(page, 50, 10, false);
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(page.getByText('Seat 4')).toHaveCount(0);

  // Rest expires while the tab is open: readiness once, no automatic set.
  await page.clock.fastForward(91_000);
  await expect(page.getByRole('timer')).toHaveCount(0);
  await expect(page.getByText('Rest done. Ready for set 2.')).toBeVisible();
  await expect(page.getByText('1 of 16 sets logged')).toBeVisible();
  await page.getByRole('button', { name: 'Return to set 2' }).click();
  await expect(page.getByLabel('Weight (lb)')).toBeFocused();

  // Do later keeps the logged set and preserves typed values on return.
  await page.getByRole('button', { name: 'Do later' }).click();
  await expect(page.getByText(/Leg press moved to the end/)).toBeVisible();
  await expect(page.locator('#station-heading')).toHaveText('Chest press');
  await expect(page.getByText('1 of 16 sets logged')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('50');

  // Defer again: the station list shows it at the end with its partial work.
  await page.getByRole('button', { name: 'Do later' }).click();
  await expect(page.locator('#station-heading')).toHaveText('Chest press');
  await page.locator('details', { hasText: 'Workout ·' }).locator('summary').click();
  await expect(page.getByRole('button', { name: /Go to Leg press, 1 of 2 sets/ })).toBeVisible();
});

test('walking: editable event dates, partial accumulation and weekly machine loads table', async ({
  page,
}) => {
  await signup(page);
  await page.goto('/machines');
  await startWorkout(page);
  await logSet(page, 40, 10, false);
  await skipRest(page);
  await finishEarly(page);

  const table = page.getByRole('table', { name: 'This week by machine' });
  await expect(table).toBeVisible();
  const legRow = table.getByRole('row', { name: /Leg press/ });
  await expect(legRow).toContainText('40 lb × 10');

  const walk = page.locator('section', { has: page.getByRole('heading', { name: 'Daily walk' }) });
  const today = new Date();
  const todayKey = localDateKey(today);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  // Yesterday only belongs to the current Monday-Sunday week when today is not
  // Monday; otherwise it counts toward last week's total instead.
  const pastWalkInThisWeek = today.getDay() !== 1;
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  await expect(walk.getByLabel('Date')).toHaveAttribute('max', todayKey);
  await expect(walk.getByLabel('Date')).toHaveValue(todayKey);

  for (let i = 0; i < 2; i++) {
    await walk.getByLabel('Miles').fill('0.5');
    await walk.getByLabel('Minutes').fill('10');
    await walk.getByRole('button', { name: 'Add walk' }).click();
    await expect(page.getByText(`${i === 0 ? '0.50' : '1.00'} / 1 mile today`)).toBeVisible({
      timeout: 15_000,
    });
  }
  await expect(page.getByText('0 of 3 full workouts · 1 of 7 mile goals')).toBeVisible();

  // A past day's walk counts on that day, not today.
  await walk.getByLabel('Date').fill(localDateKey(yesterday));
  await walk.getByLabel('Miles').fill('1');
  await walk.getByLabel('Minutes').fill('20');
  await walk.getByRole('button', { name: 'Add walk' }).click();
  await expect(
    page.getByText(`0 of 3 full workouts · ${pastWalkInThisWeek ? '2' : '1'} of 7 mile goals`),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible();

  // Future dates are refused without changing totals.
  await walk.getByLabel('Date').fill(localDateKey(tomorrow));
  await walk.getByLabel('Miles').fill('1');
  await walk.getByLabel('Minutes').fill('20');
  await walk.getByRole('button', { name: 'Add walk' }).click();
  await expect(walk.getByText('Choose today or an earlier date.')).toBeVisible();
  await expect(
    page.getByText(`0 of 3 full workouts · ${pastWalkInThisWeek ? '2' : '1'} of 7 mile goals`),
  ).toBeVisible();
});

test.describe('upgrade with a synthetic outage', () => {
  // No service worker in this flow so Playwright can intercept the walk POST
  // consistently in Chromium and WebKit; offline/PWA recovery itself is
  // covered by tests/e2e/machines.spec.ts.
  test.use({ serviceWorkers: 'block' });

  test('upgrade: same-origin draft, photo, setup and queued walk reopen, sync once and export', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signup(page);
    await page.goto('/machines');
    await startWorkout(page);
    await saveSetup(page, { seat: '4', pins: '50, 55, 60' });

    // Device-local synthetic photo.
    await ensureSetupOpen(page);
    await page.getByLabel('Choose photo').setInputFiles({
      name: 'synthetic-gym.png',
      mimeType: 'image/png',
      buffer: PHOTO_PNG,
    });
    await expect(page.getByText('Photo saved on this device.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByAltText('Leg press setup photo')).toBeVisible();

    // Persisted workout draft (the same stores and schema version as Phase 1).
    await logSet(page, 50, 10, false);
    await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();

    // Queue a walk while the server has a synthetic outage, so the immutable
    // outbox row survives a reload and must sync exactly once.
    let failWalk = true;
    let walkPosts = 0;
    await page.route('**/api/machines', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      let body: { kind?: string } | null = null;
      try {
        const raw = route.request().postData();
        body = raw ? (JSON.parse(raw) as { kind?: string }) : null;
      } catch {
        body = null;
      }
      if (body?.kind === 'walk') walkPosts += 1;
      if (body?.kind === 'walk' && failWalk) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Synthetic temporary outage' }),
        });
      }
      return route.continue();
    });
    const walk = page.locator('section', {
      has: page.getByRole('heading', { name: 'Daily walk' }),
    });
    await walk.getByLabel('Miles').fill('0.5');
    await walk.getByLabel('Minutes').fill('10');
    await walk.getByRole('button', { name: 'Add walk' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: /1 item waiting to sync/ }),
    ).toBeVisible({
      timeout: 15_000,
    });
    await expect.poll(() => walkPosts).toBeGreaterThanOrEqual(1);
    // Let the 503 settle into the persisted queued state before reopening.
    await expect
      .poll(() =>
        page
          .getByRole('status')
          .filter({ hasText: /item waiting to sync/ })
          .count(),
      )
      .toBeGreaterThan(0);

    const stored = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('GymCoachDB');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const read = <T>(storeName: string) =>
        new Promise<T>((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const request = tx.objectStore(storeName).getAll();
          request.onsuccess = () => resolve(request.result as T);
          request.onerror = () => reject(request.error);
        });
      const drafts = await read<Array<{ draft: { sets: unknown[] } }>>('machineDrafts');
      const outbox = await read<Array<{ kind: string; status: string }>>('machineOutbox');
      const photos = await read<Array<{ bytes: ArrayBuffer }>>('machinePhotos');
      const result = {
        name: db.name,
        version: db.version,
        draftSets: drafts[0]?.draft.sets.length ?? 0,
        queuedKinds: outbox
          .filter((op) => op.status === 'queued' || op.status === 'syncing')
          .map((op) => op.kind),
        photoBytes: photos[0]?.bytes?.byteLength ?? 0,
      };
      db.close();
      return result;
    });
    expect(stored.name).toBe('GymCoachDB');
    expect(stored.version).toBeGreaterThanOrEqual(2);
    expect(stored.draftSets).toBe(1);
    expect(stored.queuedKinds).toContain('walk');
    expect(stored.photoBytes).toBeGreaterThan(0);

    // Reopen after the "upgrade": everything is restored from the same origin
    // and the queued walk syncs once.
    failWalk = false;
    walkPosts = 0;
    await page.reload();
    await expect(page.locator('#station-heading')).toHaveText('Leg press');
    await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
    await expect(page.getByAltText('Leg press setup photo')).toBeVisible();
    await expect(page.getByText(/Seat 4/).first()).toBeVisible();
    await expect(page.getByText('0.50 / 1 mile today')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('status').filter({ hasText: /item waiting to sync/ })).toHaveCount(
      0,
    );
    expect(walkPosts).toBe(1);

    // Finish the draft and verify the server export has one walk, one lift and
    // the physical machine setup, but never the device-local photo.
    await finishEarly(page);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const backupRes = await page.request.get('/api/backup');
    expect(backupRes.ok()).toBe(true);
    const backup = (await backupRes.json()) as {
      sessions: Array<{ sets: Array<{ exerciseName: string | null; weight: number }> }>;
      gyms: Array<{
        equipment?: Array<{
          machineKey: string | null;
          seatPosition: string | null;
          weightOptions: number[];
        }>;
      }>;
    };
    const walkSessions = backup.sessions.filter((session) =>
      session.sets.some((set) => set.exerciseName === 'Walking'),
    );
    const liftSessions = backup.sessions.filter((session) =>
      session.sets.some((set) => set.weight > 0),
    );
    expect(walkSessions).toHaveLength(1);
    expect(liftSessions).toHaveLength(1);
    const equipment = backup.gyms
      .flatMap((gym) => gym.equipment ?? [])
      .find((item) => item.machineKey === 'leg-press:standard:');
    expect(equipment?.seatPosition).toBe('4');
    expect(equipment?.weightOptions).toHaveLength(3);
    expect(JSON.stringify(backup)).not.toContain('synthetic-gym.png');
    expect(JSON.stringify(backup)).not.toContain('data:image');

    await page.goto('/history');
    await expect(page.locator('a[href^="/history/"]')).toHaveCount(2);
  });
});
