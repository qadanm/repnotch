import fs from 'node:fs';
import { deflateSync } from 'node:zlib';
import { test, expect, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';

// Machine Day verification matrix. Every test signs up its own fresh account
// and uses synthetic data only. A unique client IP keeps the signup rate limit
// per test, and every wait targets a visible result or persisted record.

const STATIONS = [
  { name: 'Leg press', alt: 'Horizontal leg press' },
  { name: 'Chest press', alt: 'Converging chest press' },
  { name: 'Lat pulldown', alt: 'Neutral-grip pulldown' },
  { name: 'Seated row', alt: 'Chest-supported row' },
  { name: 'Seated leg curl', alt: 'Lying leg curl' },
  { name: 'Shoulder press', alt: 'Neutral-grip shoulder press' },
  { name: 'Biceps curl machine', alt: 'Cable curl' },
  { name: 'Triceps extension machine', alt: 'Cable pushdown' },
] as const;

// Two distinct synthetic solid-color PNG images (no personal photos): red and
// blue 16x16 squares encoded locally so no binary fixture lives in the repo.
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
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

const PNG_A = solidPng(220, 40, 40);
const PNG_B = solidPng(30, 70, 220);

let ipSuffix = 0;
test.beforeEach(async ({ context }) => {
  ipSuffix = (ipSuffix + 1) % 200;
  const ip = `10.${40 + (ipSuffix % 50)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`;
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': ip });
});

function uniqueEmail(prefix = 'machines') {
  return `e2e-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.dev`;
}

async function signup(page: Page, name = 'Machine E2E', email = uniqueEmail()) {
  await page.goto('/signup');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  return email;
}

async function openMachines(page: Page) {
  await page.getByRole('link', { name: /Start with machines|Resume unfinished circuit/ }).click();
  await expect(page).toHaveURL(/\/machines$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function startWorkout(page: Page) {
  await page.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
  await expect(page.locator('#station-heading')).toHaveText(STATIONS[0].name);
}

async function logSet(page: Page, lb: number, reps: number, easy = false) {
  await page.getByLabel('Weight (lb)').fill(String(lb));
  await page.getByLabel('Reps · aim for 10 to 12').fill(String(reps));
  const easyBox = page.getByLabel('I had at least 2 reps left');
  if (easy) await easyBox.check();
  else await easyBox.uncheck();
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
}

async function gotoHistory(page: Page, expectedSessions: number) {
  await page.goto('/history');
  await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible();
  await expect(page.locator('a[href^="/history/"]')).toHaveCount(expectedSessions);
  if (expectedSessions > 0) {
    // HistoryCalendar writes the browser time zone into the URL on mount;
    // wait for that replace so the next navigation is not interrupted.
    await expect(page).toHaveURL(/\/history\?tz=/);
  }
}

async function finishEarly(page: Page) {
  await page.getByRole('button', { name: 'Finish early' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Save partial workout' }).click();
}

async function openAppleHealth(page: Page) {
  const walk = page.locator('section', { has: page.getByRole('heading', { name: 'Daily walk' }) });
  const details = walk.locator('details').first();
  const isOpen = await details.evaluate((el) => (el as HTMLDetailsElement).open);
  if (!isOpen) await walk.locator('summary', { hasText: 'Apple Health' }).click();
  return { walk, input: walk.locator('input[type="file"][accept*=".zip"]') };
}

function appleDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`;
}

interface HealthWorkoutFixture {
  type: 'Walking' | 'Running';
  start: Date;
  durationSec: number;
  distanceM: number | null;
}

interface HealthMassFixture {
  date: Date;
  kg: number;
}

function healthXml(workouts: HealthWorkoutFixture[], masses: HealthMassFixture[] = []): string {
  const workoutXml = workouts
    .map((w) => {
      const end = new Date(w.start.getTime() + w.durationSec * 1000);
      const distance =
        w.distanceM != null
          ? ` totalDistance="${(w.distanceM / 1609.344).toFixed(6)}" totalDistanceUnit="mi"`
          : '';
      return `<Workout workoutActivityType="HKWorkoutActivityType${w.type}" startDate="${appleDate(w.start)}" endDate="${appleDate(end)}" duration="${(w.durationSec / 60).toFixed(2)}" durationUnit="min"${distance}/>`;
    })
    .join('\n');
  const massXml = masses
    .map(
      (m) =>
        `<Record type="HKQuantityTypeIdentifierBodyMass" unit="kg" startDate="${appleDate(m.date)}" endDate="${appleDate(m.date)}" value="${m.kg}"/>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<HealthData locale="en_US">\n${massXml}\n${workoutXml}\n</HealthData>\n`;
}

test('new account: dashboard opens Machines with eight stations, blank weight and no fake data', async ({
  page,
}) => {
  await signup(page);
  await expect(page.getByRole('link', { name: /Start with machines/ })).toBeVisible();
  await openMachines(page);
  await expect(page.getByText('0 of 3 full workouts · 0 of 7 mile goals')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Daily walk' })).toBeVisible();
  await expect(page.getByText('0.00 / 1 mile today')).toBeVisible();
  await expect(page.getByText('No entries')).toHaveCount(2);
  await startWorkout(page);
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('');
  await expect(page.getByLabel('Reps · aim for 10 to 12')).toHaveValue('10');
  await expect(page.getByText('First visit · Choose a comfortable starting weight.')).toBeVisible();
  await expect(page.getByText('Station 1 of 8 · 0 of 16 sets logged')).toBeVisible();
  const stationButtons = page.locator('details button[aria-label^="Go to "]');
  await expect(stationButtons).toHaveCount(8);
  for (const [index, station] of STATIONS.entries()) {
    await expect(stationButtons.nth(index)).toContainText(station.name);
  }
});

test('main path: completes 16 sets, finishes, reloads and shows one history entry with eight ordered exercises', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signup(page);
  await openMachines(page);
  await startWorkout(page);

  for (const [index, station] of STATIONS.entries()) {
    await expect(page.locator('#station-heading')).toHaveText(station.name);
    const lb = 50 + index * 5;
    await logSet(page, lb, 12, index === 0);
    await expect(page.getByText(`Set 1 · ${lb} lb × 12`)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Set 2 of 2' })).toBeVisible();
    // Repeat the load for set two (never silently raised).
    await expect(page.getByLabel('Weight (lb)')).toHaveValue(String(lb));
    await logSet(page, lb, 10);
    if (index < STATIONS.length - 1) {
      await expect(page.locator('#station-heading')).toHaveText(STATIONS[index + 1]!.name);
      // After a save the next station heading receives focus.
      await expect(page.locator('#station-heading')).toBeFocused();
    } else {
      await expect(page.getByRole('heading', { name: 'Review your workout' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Review your workout' })).toBeFocused();
    }
  }

  const review = page.locator('section', {
    has: page.getByRole('heading', { name: 'Review your workout' }),
  });
  await expect(review.locator('ol > li')).toHaveCount(8);
  await expect(review.getByText('Machine complete')).toHaveCount(8);
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
  await expect(page.getByText('Workout saved to history.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Start another full body/ })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: /Start another full body/ })).toBeVisible();
  await expect(page.getByText('1 of 3 full workouts · 0 of 7 mile goals')).toBeVisible();

  await gotoHistory(page, 1);
  const sessionLinks = page.locator('a[href^="/history/"]');
  await sessionLinks.first().click();
  await expect(page.locator('h2').first()).toBeVisible();
  await expect(page.locator('h2')).toHaveText(STATIONS.map((s) => s.name));
  await expect(page.getByText('Logged by an AI agent')).toHaveCount(0);
});

test('occupied: seat, variant and photos stay separate per variant and survive reload', async ({
  page,
}, testInfo) => {
  const imageA = testInfo.outputPath('machine-a.png');
  const imageB = testInfo.outputPath('machine-b.png');
  fs.writeFileSync(imageA, PNG_A);
  fs.writeFileSync(imageB, PNG_B);

  await signup(page);
  await openMachines(page);
  await startWorkout(page);
  await page.getByText('Machine photo and settings').click();
  await page.getByLabel('Seat position').fill('4');
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByText('Setup saved.')).toBeVisible();
  await page.getByLabel('Choose photo').setInputFiles(imageA);
  await expect(page.getByText('Photo saved on this device.')).toBeVisible();
  const originalPhoto = page.getByAltText('Leg press setup photo');
  await expect(originalPhoto).toBeVisible();
  const originalSrc = await originalPhoto.getAttribute('src');
  const bytesOf = (src: string | null) =>
    page.evaluate(async (url) => {
      const response = await fetch(url!);
      return Array.from(new Uint8Array(await response.arrayBuffer()));
    }, src);
  const originalBytes = await bytesOf(originalSrc);

  // Swap to the alternative variant: its own blank seat and no photo.
  await page.getByRole('button', { name: 'Swap to Horizontal leg press' }).click();
  await expect(page.locator('#station-heading')).toHaveText('Horizontal leg press');
  await expect(page.getByLabel('Seat position')).toHaveValue('');
  await expect(page.getByAltText('Horizontal leg press setup photo')).toHaveCount(0);

  await page.getByLabel('Seat position').fill('7');
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByText('Setup saved.')).toBeVisible();
  await page.getByLabel('Choose photo').setInputFiles(imageB);
  await expect(page.getByText('Photo saved on this device.')).toBeVisible();
  const altPhoto = page.getByAltText('Horizontal leg press setup photo');
  await expect(altPhoto).toBeVisible();
  const altSrc = await altPhoto.getAttribute('src');

  // Return to the original variant: seat 4 and its own photo are intact.
  await page.getByRole('button', { name: 'Swap to Leg press' }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText(/Seat 4/)).toBeVisible();
  await expect(page.getByLabel('Seat position')).toHaveValue('4');
  const restored = page.getByAltText('Leg press setup photo');
  await expect(restored).toBeVisible();
  const restoredSrc = await restored.getAttribute('src');
  expect(restoredSrc).not.toBe(altSrc);
  expect(await bytesOf(restoredSrc)).toEqual(originalBytes);
  expect(await bytesOf(restoredSrc)).not.toEqual(await bytesOf(altSrc));

  // Reload from the server snapshot: both variants keep their own values.
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(
    page.locator('section[aria-labelledby="station-heading"]').getByText(/Seat 4/),
  ).toBeVisible();
  await expect(page.getByAltText('Leg press setup photo')).toBeVisible();
  await page.getByText('Machine photo and settings').click();
  await expect(page.getByLabel('Seat position')).toHaveValue('4');
  await page.getByRole('button', { name: 'Swap to Horizontal leg press' }).click();
  await expect(page.locator('#station-heading')).toHaveText('Horizontal leg press');
  await expect(page.getByText(/Seat 7/)).toBeVisible();
  await expect(page.getByAltText('Horizontal leg press setup photo')).toBeVisible();
  await expect(page.getByLabel('Seat position')).toHaveValue('7');

  // A second physical copy (machine #2) starts with its own blank setup and
  // never inherits machine #1's values; switching back restores #1's seat 7.
  await page.getByLabel('Machine number (optional)').fill('2');
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByText(/Machine #2/)).toBeVisible();
  await expect(page.getByLabel('Seat position')).toHaveValue('');
  await page.getByLabel('Seat position').fill('9');
  const setupSaved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/machines/setup') &&
      response.request().method() === 'POST' &&
      response.status() === 200,
  );
  await page.getByRole('button', { name: 'Save setup' }).click();
  await setupSaved;
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Horizontal leg press');
  await expect(page.getByText(/Seat 9/)).toBeVisible();
  await expect(page.getByText(/Machine #2/)).toBeVisible();
  await page.getByText('Machine photo and settings').click();
  await page.getByLabel('Machine number (optional)').fill('');
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByText(/Seat 7/)).toBeVisible();
  await expect(page.getByLabel('Seat position')).toHaveValue('7');
  // Photos are device-local blobs, never data URLs in the DOM or server.
  expect(originalSrc?.startsWith('blob:')).toBe(true);
  await expect(page.getByAltText('Horizontal leg press setup photo')).toHaveAttribute(
    'src',
    /^blob:/,
  );
});

test('photo controls: camera input, rotation, replace, delete and upload errors', async ({
  page,
}, testInfo) => {
  const imageA = testInfo.outputPath('one.png');
  const imageB = testInfo.outputPath('two.png');
  const broken = testInfo.outputPath('broken.png');
  fs.writeFileSync(imageA, PNG_A);
  fs.writeFileSync(imageB, PNG_B);
  fs.writeFileSync(broken, 'not an image');

  await signup(page);
  await openMachines(page);
  await startWorkout(page);
  await page.getByText('Machine photo and settings').click();
  await expect(page.getByLabel('Take photo')).toHaveAttribute('capture', 'environment');
  await page.getByLabel('Choose photo').setInputFiles(imageA);
  await expect(page.getByText('Photo saved on this device.')).toBeVisible();
  const photo = page.getByAltText('Leg press setup photo');
  await expect(photo).toBeVisible();
  const srcA = await photo.getAttribute('src');

  await page.getByRole('button', { name: 'Rotate photo' }).click();
  await expect(page.getByText('Photo rotated.')).toBeVisible();
  await expect(photo).toBeVisible();
  const srcRotated = await photo.getAttribute('src');

  await page.getByLabel('Choose photo').setInputFiles(imageB);
  await expect(photo).toBeVisible();
  await expect.poll(async () => photo.getAttribute('src')).not.toBe(srcRotated);
  const srcB = await photo.getAttribute('src');
  expect(srcB).not.toBe(srcA);

  // An unreadable file is refused with a clear message and keeps the photo.
  await page.getByLabel('Choose photo').setInputFiles(broken);
  await expect(page.getByText('Could not read that image. Try a JPEG or PNG.')).toBeVisible();
  await expect(photo).toBeVisible();
  expect(await photo.getAttribute('src')).toBe(srcB);

  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByText('Photo removed.')).toBeVisible();
  await expect(page.getByAltText('Leg press setup photo')).toHaveCount(0);
  await expect(page.getByText('Photos stay on this device only')).toBeVisible();
});

test('timer: background 30 seconds, extend, reload, skip, undo and restore values', async ({
  page,
}) => {
  await page.clock.install();
  await signup(page);
  await openMachines(page);
  await startWorkout(page);
  await logSet(page, 50, 12, true);
  await expect(page.getByText('Set 1 · 50 lb × 12')).toBeVisible();
  const timer = page.getByRole('timer');
  await expect(timer).toBeVisible();
  const readTimer = async () => {
    const text = (await timer.textContent()) ?? '';
    const match = /(\d+):(\d{2})/.exec(text);
    if (!match) throw new Error(`Timer text not readable: ${text}`);
    return Number(match[1]) * 60 + Number(match[2]);
  };
  expect(await readTimer()).toBeGreaterThanOrEqual(88);

  // Background the tab for 30 seconds: remaining derives from the absolute deadline.
  await page.clock.fastForward(30_000);
  expect(await readTimer()).toBeGreaterThanOrEqual(57);
  expect(await readTimer()).toBeLessThanOrEqual(60);

  await page.getByRole('button', { name: 'Add 30 seconds' }).click();
  await expect.poll(readTimer).toBeGreaterThanOrEqual(87);
  expect(await readTimer()).toBeLessThanOrEqual(90);

  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(timer).toBeVisible();
  expect(await readTimer()).toBeGreaterThanOrEqual(82);
  expect(await readTimer()).toBeLessThanOrEqual(90);

  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(timer).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByRole('timer')).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo last set' }).click();
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('50');
  await expect(page.getByLabel('Reps · aim for 10 to 12')).toHaveValue('12');
  await expect(page.getByLabel('I had at least 2 reps left')).toBeChecked();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('50');
  await expect(page.getByLabel('Reps · aim for 10 to 12')).toHaveValue('12');
  await expect(page.getByText('Station 1 of 8 · 0 of 16 sets logged')).toBeVisible();
});

test('recovery: disconnect after set one, reload offline, finish offline, reconnect and sync', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit',
    'Playwright WebKit throws an internal error on offline navigation; this reload-offline path is verified in Chromium and WebKit runs the no-reload offline case next.',
  );
  test.setTimeout(120_000);
  await signup(page);
  await openMachines(page);
  // Ensure the service worker controls and cached this page for an offline reload.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true,
        });
        setTimeout(resolve, 4000);
      });
    }
  });
  await page.reload();
  await expect(
    page.getByRole('button', { name: /Start full body|Open full body plan/ }),
  ).toBeVisible();
  await startWorkout(page);
  await logSet(page, 50, 10);
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(page.getByRole('timer')).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await finishEarly(page);
  const queuedBanner = page.getByRole('status').filter({ hasText: /item waiting to sync\./ });
  await expect(queuedBanner).toBeVisible();
  await expect(page.getByText('Workout saved to history.')).toHaveCount(0);

  // The queued item survives an offline reload.
  await page.reload();
  await expect(
    page.getByRole('button', { name: /Start full body|Open full body plan/ }),
  ).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: /item waiting to sync\./ }),
  ).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await gotoHistory(page, 1);
});

test('recovery: offline finish without reload queues and syncs on reconnect (all engines)', async ({
  page,
  context,
}) => {
  await signup(page);
  await openMachines(page);
  await startWorkout(page);
  await logSet(page, 50, 10);
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await context.setOffline(true);
  await expect.poll(async () => page.evaluate(() => navigator.onLine)).toBe(false);
  await finishEarly(page);
  await expect(
    page.getByRole('status').filter({ hasText: /item waiting to sync\./ }),
  ).toBeVisible();
  await expect(page.getByText('Workout saved to history.')).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await gotoHistory(page, 1);
});

test.describe('server idempotency without a service worker', () => {
  // Blocking the service worker lets Playwright's page.route see the page's
  // fetch in every engine, so the lost-response simulation runs on WebKit too.
  test.use({ serviceWorkers: 'block' });

  test('recovery: a lost response after server commit still produces one durable session', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await signup(page);
    await openMachines(page);
    await startWorkout(page);
    await logSet(page, 50, 10);
    await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();

    let abortedOnce = false;
    let posts = 0;
    await page.route('**/api/machines', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      posts += 1;
      if (!abortedOnce) {
        abortedOnce = true;
        // The server commits, then the response is lost to the client.
        await route.fetch();
        await route.abort('failed');
        return;
      }
      await route.continue();
    });

    await finishEarly(page);
    await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 20_000 });
    expect(posts).toBeGreaterThanOrEqual(2);

    await page.reload();
    await gotoHistory(page, 1);
  });
});

test('stale draft: review, finish and save a draft older than a day with its original timestamps', async ({
  page,
}) => {
  await signup(page);
  await openMachines(page);
  await startWorkout(page);
  await logSet(page, 50, 10);
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();

  const oldAt = Date.now() - 2 * 24 * 60 * 60 * 1000;
  await page.evaluate(async (timestamp) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('GymCoachDB');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const tx = database.transaction('machineDrafts', 'readwrite');
        const store = tx.objectStore('machineDrafts');
        const all = store.getAll();
        all.onsuccess = () => {
          const record = all.result[0];
          record.draft.startedAt = timestamp;
          record.draft.restEndsAt = null;
          record.draft.sets[0].at = timestamp;
          record.revision += 1;
          record.leaseOwner = null;
          record.leaseUntil = null;
          store.put(record);
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      };
    });
  }, oldAt);

  await page.reload();
  await expect(page.getByRole('heading', { name: /Unfinished workout from/ })).toBeVisible();
  await expect(page.getByText(/started more than a day ago/)).toBeVisible();
  await page.getByRole('button', { name: 'Finish and save' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 15_000 });
  // Let the tracker's post-save router.refresh settle before a hard navigation
  // (WebKit otherwise intermittently reports the refresh as a navigation race).
  await page.waitForLoadState('networkidle');

  const day = new Date(oldAt);
  const monthKey = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`;
  const dayKey = `${monthKey}-${String(day.getDate()).padStart(2, '0')}`;
  await page.goto(`/history?month=${monthKey}&day=${dayKey}`);
  await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible();
  await expect(page.locator('a[href^="/history/"]')).toHaveCount(1);
  await page.locator('a[href^="/history/"]').first().click();
  await expect(page.locator('h2').first()).toBeVisible();
  await expect(page.getByText('Machine day')).toBeVisible();
});

test.describe('outbox action-required state without a service worker', () => {
  test.use({ serviceWorkers: 'block' });

  test('outbox: permanent refusal is distinct, persists, and manual retry saves', async ({
    page,
  }) => {
    await signup(page);
    await openMachines(page);
    await startWorkout(page);
    await logSet(page, 50, 10);
    await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
    let reject = true;
    await page.route('**/api/machines', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      if (reject) {
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Refused synthetic payload' }),
        });
      }
      return route.continue();
    });
    await finishEarly(page);
    await expect(page.getByText('Could not save: Refused synthetic payload')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry save' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'View history' }).first()).toBeVisible();
    await expect(page.getByText('Workout saved to history.')).toHaveCount(0);

    // The action-required state is persisted across a reload.
    await page.reload();
    await expect(page.getByText('Could not save: Refused synthetic payload')).toBeVisible();
    reject = false;
    await page.getByRole('button', { name: 'Retry save' }).click();
    await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 15_000 });
    await page.reload();
    await gotoHistory(page, 1);
  });
});

test('isolation: account B sees nothing of A while A has a pending workout; A recovers on return', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const emailA = uniqueEmail('iso-a');
  const emailB = uniqueEmail('iso-b');
  await signup(page, 'Account A', emailA);
  await openMachines(page);
  await startWorkout(page);
  await page.getByText('Machine photo and settings').click();
  await page.getByLabel('Seat position').fill('4');
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByText('Setup saved.')).toBeVisible();
  await page.getByLabel('Choose photo').setInputFiles({
    name: 'a.png',
    mimeType: 'image/png',
    buffer: PNG_A,
  });
  await expect(page.getByText('Photo saved on this device.')).toBeVisible();
  await logSet(page, 50, 10);
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(page.getByAltText('Leg press setup photo')).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);

  await signup(page, 'Account B', emailB);
  await openMachines(page);
  await expect(
    page.getByRole('button', { name: /Start full body|Open full body plan/ }),
  ).toBeVisible();
  await expect(page.getByText('0 of 3 full workouts · 0 of 7 mile goals')).toBeVisible();
  await expect(page.getByText('0.00 / 1 mile today')).toBeVisible();
  await expect(page.getByAltText('Leg press setup photo')).toHaveCount(0);
  await expect(page.locator('main img')).toHaveCount(0);
  await startWorkout(page);
  await expect(page.getByLabel('Weight (lb)')).toHaveValue('');
  await expect(page.getByText('First visit · Choose a comfortable starting weight.')).toBeVisible();
  await expect(page.getByText('Set 1 · 50 lb × 10')).toHaveCount(0);
  await gotoHistory(page, 0);

  // Return to account A: the pending workout, setup and device-local photo recover.
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email').fill(emailA);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/');
  await openMachines(page);
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(
    page.locator('section[aria-labelledby="station-heading"]').getByText(/Seat 4/),
  ).toBeVisible();
  await expect(page.getByAltText('Leg press setup photo')).toBeVisible();
  await finishEarly(page);
  await expect(page.getByText('Workout saved to history.')).toBeVisible();
  await page.reload();
  await gotoHistory(page, 1);
});

test('concurrency: two tabs cannot silently overwrite one another', async ({ page, context }) => {
  await signup(page);
  await openMachines(page);
  const second = await context.newPage();
  await second.goto('/machines');
  await expect(
    second.getByRole('button', { name: /Start full body|Open full body plan/ }),
  ).toBeVisible();

  await startWorkout(page);
  // The second tab finds the unfinished draft instead of overwriting it.
  await second.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
  await expect(second.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Station 1 of 8 · 0 of 16 sets logged')).toBeVisible();
  await expect(second.getByText('Station 1 of 8 · 0 of 16 sets logged')).toBeVisible();

  await logSet(page, 50, 10);
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();

  await second.getByLabel('Weight (lb)').fill('99');
  await second.getByRole('button', { name: /Log set 1 of 2/ }).click();
  await expect(
    second.getByText('Another tab changed this workout. Reload the latest before logging more.'),
  ).toBeVisible();
  await expect(second.getByText('Set 1 · 99 lb')).toHaveCount(0);

  await page.reload();
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(page.getByText('Set 1 · 99 lb')).toHaveCount(0);
  await expect(page.getByText('1 of 16 sets logged')).toBeVisible();

  await second.getByRole('button', { name: 'Reload latest' }).click();
  await expect(second.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(second.getByText('Set 1 · 99 lb')).toHaveCount(0);
  await second.close();
});

test('walking: two half-mile walks total one mile and do not inflate strength totals', async ({
  page,
}) => {
  await signup(page);
  await openMachines(page);
  const walk = page.locator('section', { has: page.getByRole('heading', { name: 'Daily walk' }) });
  for (const leg of [1, 2]) {
    await walk.getByLabel('Miles').fill('0.5');
    await walk.getByLabel('Minutes').fill('10');
    await walk.getByRole('button', { name: 'Add walk' }).click();
    await expect(page.getByText(`${leg === 1 ? '0.50' : '1.00'} / 1 mile today`)).toBeVisible({
      timeout: 15_000,
    });
  }
  await expect(page.getByText('0 of 3 full workouts · 1 of 7 mile goals')).toBeVisible();
  await expect(
    page.getByText('This week: 0 strength sets · 0 lb lifted · 1.00 miles walked'),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible();
  await expect(page.getByText('0 of 3 full workouts · 1 of 7 mile goals')).toBeVisible();
});

test('measurements: 200 lb and 40 in store exact metric values and charts appear after a second entry', async ({
  page,
}) => {
  await signup(page);
  await openMachines(page);
  const trends = page.locator('section', {
    has: page.getByRole('heading', { name: 'Measurements' }),
  });
  const reading = trends.getByLabel('Reading');
  const metric = trends.getByLabel('Measurement');
  const save = trends.getByRole('button', { name: 'Save reading' });

  await metric.selectOption('weight');
  await reading.fill('200');
  await save.click();
  await expect(trends.getByText('Measurement saved.')).toBeVisible();
  await expect(trends.getByText('200.0 lb')).toBeVisible();
  await expect(trends.getByText('Add one more reading to see a trend.')).toBeVisible();
  const weightsAfterOne = (await (await page.request.get('/api/bodyweight')).json()) as Array<{
    weightKg: number;
  }>;
  expect(weightsAfterOne).toHaveLength(1);
  expect(weightsAfterOne[0]!.weightKg).toBeCloseTo(90.718474, 6);

  await reading.fill('198');
  await save.click();
  await expect(trends.getByText('198.0 lb')).toBeVisible();
  const weightChart = trends.locator('#weight-chart');
  await expect(weightChart).toBeVisible();
  await expect(trends.getByRole('img', { name: /Weight over time/ })).toBeVisible();
  await expect(trends.getByText(/since /)).toBeVisible();
  const weightsAfterTwo = (await (await page.request.get('/api/bodyweight')).json()) as unknown[];
  expect(weightsAfterTwo).toHaveLength(2);

  await metric.selectOption('waist');
  await reading.fill('40');
  await save.click();
  await expect(trends.getByText('40.0 in')).toBeVisible();
  const waistAfterOne = (await (
    await page.request.get('/api/measurements?site=WAIST')
  ).json()) as Array<{ valueCm: number }>;
  expect(waistAfterOne).toHaveLength(1);
  expect(waistAfterOne[0]!.valueCm).toBeCloseTo(101.6, 6);
  await expect(trends.locator('#waist-chart')).toHaveCount(0);

  await reading.fill('39');
  await save.click();
  await expect(trends.getByText('39.0 in')).toBeVisible();
  await expect(trends.locator('#waist-chart')).toBeVisible();
  await expect(trends.getByRole('img', { name: /Waist over time/ })).toBeVisible();
});

test('apple health: imports a ZIP walk and weight, refreshes the tracker, and reimports without duplicates', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await signup(page);
  await openMachines(page);
  const now = new Date();
  const noon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  const massTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0);
  const xml = healthXml(
    [{ type: 'Walking', start: noon, durationSec: 1200, distanceM: 1609.344 }],
    [{ date: massTime, kg: 81.6466266 }],
  );
  const zip = zipSync({ 'apple_health_export/export.xml': strToU8(xml) });
  const file = testInfo.outputPath('export.zip');
  fs.writeFileSync(file, zip);

  const { walk, input } = await openAppleHealth(page);
  await input.setInputFiles(file);
  await expect(walk.getByText('1 cardio workout to import')).toBeVisible({ timeout: 15_000 });
  await expect(walk.getByText('Also import 1 bodyweight entry')).toBeVisible();
  await walk.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByText(/Imported 1 workout, 1 bodyweight entry\./)).toBeVisible({
    timeout: 20_000,
  });
  // Tracker refreshed automatically after the import.
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('0 of 3 full workouts · 1 of 7 mile goals')).toBeVisible();
  const trends = page.locator('section', {
    has: page.getByRole('heading', { name: 'Measurements' }),
  });
  await expect(trends.getByText('180.0 lb')).toBeVisible();
  await expect(trends.getByText('Includes imported Apple Health weight.')).toBeVisible();

  // Reimporting the same file imports nothing and leaves totals unchanged.
  const reopened = await openAppleHealth(page);
  await reopened.input.setInputFiles(file);
  await expect(
    reopened.walk.getByText(/1 workout already in your history will be skipped/),
  ).toBeVisible({ timeout: 15_000 });
  await expect(reopened.walk.getByText('0 cardio workouts to import')).toBeVisible();
  await expect(reopened.walk.getByRole('button', { name: 'Confirm import' })).toBeDisabled();
  await reopened.walk.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible();
  await expect(trends.getByText('180.0 lb')).toBeVisible();
});

test('apple health: review skips walks overlapping a manual walk, shows missing distance, and refuses invalid files', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await signup(page);
  await openMachines(page);
  const walkSection = page.locator('section', {
    has: page.getByRole('heading', { name: 'Daily walk' }),
  });
  await walkSection.getByLabel('Miles').fill('1');
  await walkSection.getByLabel('Minutes').fill('1');
  await walkSection.getByRole('button', { name: 'Add walk' }).click();
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible({ timeout: 15_000 });

  const now = new Date();
  const overlapStart = new Date(now.getTime() - 240_000);
  const missingStart = new Date(now);
  missingStart.setHours((now.getHours() + 6) % 24, 0, 0, 0);
  const xml = healthXml([
    // Overlaps the manual walk just logged (different start by 3 minutes, so
    // it is not a start-window duplicate but an interval overlap).
    { type: 'Walking', start: overlapStart, durationSec: 240, distanceM: 1609.344 },
    // Walking workout with no distance: shown honestly, not counted.
    { type: 'Walking', start: missingStart, durationSec: 600, distanceM: null },
  ]);
  const xmlFile = testInfo.outputPath('export.xml');
  fs.writeFileSync(xmlFile, xml);

  const { walk, input } = await openAppleHealth(page);
  await input.setInputFiles(xmlFile);
  await expect(walk.getByText('1 imported walk looks like a walk you logged manually')).toBeVisible(
    { timeout: 15_000 },
  );
  const skipBox = walk.getByLabel('Keep existing and skip those overlapping walks');
  await expect(skipBox).toBeChecked();
  await expect(walk.getByText('2 cardio workouts to import')).toBeVisible();
  await walk.getByRole('button', { name: 'Confirm import' }).click();
  await expect(page.getByText(/Imported 1 workout/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('0 of 3 full workouts · 1 of 7 mile goals')).toBeVisible();
  await expect(page.getByText('1 walk without a distance is not counted')).toBeVisible();

  // Manual walk + imported missing-distance walk: two sessions, not three.
  await page.reload();
  await gotoHistory(page, 2);

  // Invalid archive (no export.xml) is refused without changing totals.
  await page.goto('/machines');
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible();
  const badZip = zipSync({ 'apple_health_export/other.txt': strToU8('not health data') });
  const badFile = testInfo.outputPath('bad.zip');
  fs.writeFileSync(badFile, badZip);
  const again = await openAppleHealth(page);
  await again.input.setInputFiles(badFile);
  await expect(page.getByText(/This archive has no export\.xml/)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible();
});

test('phone: 320/390/430, landscape and tablet, dark/light themes, keyboard and enlarged text', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await signup(page);
  await openMachines(page);
  await startWorkout(page);
  await logSet(page, 50, 10);
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  // Open the densest state: setup details, occupied actions and workout list.
  await page.getByText('Machine photo and settings').click();
  await page.getByRole('button', { name: 'Machine occupied?' }).click();

  const viewports = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 844, height: 390 },
    { width: 768, height: 1024 },
  ];

  async function auditLayout(label: string) {
    const result = await page.evaluate(() => {
      const inner = window.innerWidth;
      const docScroll = document.documentElement.scrollWidth;
      const bodyScroll = document.body.scrollWidth;
      const main = document.querySelector('main');
      if (!main) return { inner, docScroll, bodyScroll, bad: [{ name: 'main missing' }] };
      const bad: string[] = [];
      const controls = main.querySelectorAll<HTMLElement>(
        'button, input:not([type="file"]), select, a[href]',
      );
      for (const el of Array.from(controls)) {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const label =
          el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.tagName;
        if (rect.left < -1 || rect.right > inner + 1) {
          bad.push(`${label}: horizontal overflow ${rect.left}-${rect.right}/${inner}`);
        }
        if ((el as HTMLInputElement).type === 'checkbox') {
          const labelEl = el.closest('label');
          const labelRect = labelEl?.getBoundingClientRect();
          if (!labelRect || labelRect.height < 44) {
            bad.push(`${label}: checkbox row under 44px`);
          }
        } else if (rect.height < 44) {
          bad.push(`${label}: target ${Math.round(rect.height)}px under 44px`);
        }
      }
      return { inner, docScroll, bodyScroll, bad };
    });
    expect(result.docScroll, `${label}: document scroll width`).toBeLessThanOrEqual(
      result.inner + 1,
    );
    expect(result.bodyScroll, `${label}: body scroll width`).toBeLessThanOrEqual(result.inner + 1);
    expect(result.bad, `${label}: control issues`).toEqual([]);
  }

  async function auditPrimaryReachable(label: string) {
    const button = page.getByRole('button', { name: /Log set 2 of 2/ });
    await button.scrollIntoViewIfNeeded();
    const covered = await button.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const x = Math.min(window.innerWidth - 2, Math.max(2, rect.left + rect.width / 2));
      const y = Math.min(window.innerHeight - 2, Math.max(2, rect.top + rect.height / 2));
      const top = document.elementFromPoint(x, y);
      return !(top === el || el.contains(top));
    });
    expect(covered, `${label}: primary button occluded`).toBe(false);
  }

  for (const size of viewports) {
    await page.setViewportSize(size);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
    const label = `${size.width}x${size.height}`;
    await auditLayout(label);
    await auditPrimaryReachable(label);
  }

  // Enlarged text (200%) at the narrowest and a common phone width.
  await page.setViewportSize({ width: 320, height: 568 });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => {
      document.getElementById('test-font-scale')?.remove();
      const style = document.createElement('style');
      style.id = 'test-font-scale';
      style.textContent = 'html { font-size: 200% !important; }';
      document.head.appendChild(style);
    });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
    await auditLayout(`enlarged-${width}`);
    await page.evaluate(() => document.getElementById('test-font-scale')?.remove());
  }
  await page.setViewportSize({ width: 390, height: 844 });

  // Keyboard: tab to the primary action, visible focus ring, Enter logs the set.
  // Safari/WebKit on macOS skips buttons and links with plain Tab, so fall
  // back to Option+Tab (Alt+Tab) there, which is Safari's full keyboard
  // navigation shortcut.
  await page.getByLabel('Weight (lb)').fill('55');
  let focusedLog = false;
  for (const key of ['Tab', 'Alt+Tab']) {
    for (let i = 0; i < 80 && !focusedLog; i++) {
      await page.keyboard.press(key);
      const active = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return {
          text: el?.textContent?.trim() ?? '',
          tag: el?.tagName ?? '',
          outlineStyle: el ? getComputedStyle(el).outlineStyle : '',
          outlineWidth: el ? getComputedStyle(el).outlineWidth : '',
          boxShadow: el ? getComputedStyle(el).boxShadow : '',
        };
      });
      if (active.tag === 'BUTTON' && /Log set 2 of 2/.test(active.text)) {
        expect(active.outlineStyle !== 'none' || active.boxShadow !== 'none').toBe(true);
        expect(active.outlineWidth !== '0px' || active.boxShadow !== 'none').toBe(true);
        focusedLog = true;
      }
    }
    if (focusedLog) break;
  }
  expect(focusedLog).toBe(true);
  await page.keyboard.press('Enter');
  // Logging the second set advances to the next station and keeps the work.
  await expect(page.locator('#station-heading')).toHaveText('Chest press');
  await expect(page.getByText('2 of 16 sets logged')).toBeVisible();

  // Light and dark themes keep text contrast at or above 4.5:1 on key surfaces.
  const auditContrast = async (theme: 'light' | 'dark') => {
    await page.evaluate((value) => window.localStorage.setItem('theme', value), theme);
    await page.reload();
    await expect(page.locator('#station-heading')).toHaveText('Chest press');
    const ratios = await page.evaluate(() => {
      function parse(color: string): [number, number, number, number] {
        const m = color.match(/rgba?\(([^)]+)\)/);
        if (!m) return [0, 0, 0, 0];
        const parts = m[1]!
          .split(/[,\s/]+/)
          .filter(Boolean)
          .map(Number);
        return [parts[0]!, parts[1]!, parts[2]!, parts[3] ?? 1];
      }
      function blend(top: number[], bottom: number[]): number[] {
        const a = top[3] ?? 1;
        return [
          top[0]! * a + bottom[0]! * (1 - a),
          top[1]! * a + bottom[1]! * (1 - a),
          top[2]! * a + bottom[2]! * (1 - a),
          1,
        ];
      }
      function backgroundOf(el: Element): number[] {
        const chain: number[][] = [];
        let node: Element | null = el;
        while (node) {
          const c = parse(getComputedStyle(node).backgroundColor);
          if (c[3] > 0) chain.push(c);
          node = node.parentElement;
        }
        let base = [255, 255, 255, 1];
        for (let i = chain.length - 1; i >= 0; i--) base = blend(chain[i]!, base);
        return base;
      }
      function luminance(c: number[]): number {
        const [r, g, b] = c.map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        }) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }
      function ratio(fg: number[], bg: number[]): number {
        const l1 = luminance(fg);
        const l2 = luminance(bg);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      }
      const targets: Array<{ name: string; el: Element }> = [];
      const h1 = document.querySelector('main h1');
      const dropdown = document.querySelectorAll('main section p, main section span');
      if (h1) targets.push({ name: 'h1', el: h1 });
      const primary = document.querySelector('main button[type="submit"]');
      if (primary) targets.push({ name: 'primary', el: primary });
      const fields = document.querySelectorAll('main label > span');
      fields.forEach((el, i) => targets.push({ name: `label-${i}`, el }));
      const hints = document.querySelectorAll('main p');
      hints.forEach((el, i) => {
        if (el.textContent && el.textContent.trim().length > 0) {
          targets.push({ name: `p-${i}`, el });
        }
      });
      void dropdown;
      return targets.map(({ name, el }) => {
        const style = getComputedStyle(el);
        const fgRaw = parse(style.color);
        const bg = backgroundOf(el);
        const fg = blend(fgRaw, bg);
        return { name, ratio: ratio(fg, bg), text: (el.textContent ?? '').slice(0, 20) };
      });
    });
    for (const r of ratios) {
      expect(r.ratio, `${theme} ${r.name} (${r.text})`).toBeGreaterThanOrEqual(4.5);
    }
  };
  await auditContrast('light');
  await auditContrast('dark');
  expect(errors).toEqual([]);
});
