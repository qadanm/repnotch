import { deflateSync } from 'node:zlib';
import { test, expect, type Page } from '@playwright/test';

// Repnotch acceptance flows on the production build against a disposable
// PostgreSQL database. Every test creates its own synthetic account; no
// production data, tokens or real photos are used.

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

// Deterministic Monday (a default lifting day) in the recent past so tests that
// exercise Today's direct Start action do not depend on the real weekday.
const LIFT_DAY = new Date(2026, 11, 21, 10, 0, 0);

async function signup(page: Page) {
  const email = uniqueEmail();
  await page.goto('/signup');
  await page.getByLabel('Name').fill('Repnotch E2E');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem('gymcoach-signed-in-account')))
    .toBeTruthy();
  return email;
}

async function startWorkout(page: Page) {
  const heading = page.locator('#station-heading');
  const trainStart = page.getByRole('button', {
    name: /Start full body|Start another full body|Open full body plan/,
  });
  const surface = async () => {
    await expect
      .poll(
        async () => {
          if ((await heading.count()) > 0) return 'draft';
          if ((await trainStart.count()) > 0) return 'start';
          return null;
        },
        { timeout: 5_000 },
      )
      .not.toBeNull();
  };
  if ((await heading.count()) === 0) {
    // A click on Today's Start navigates to /machines and renders the resumed
    // draft; give that client transition a moment before deciding it is idle.
    await expect
      .poll(
        async () => {
          if ((await heading.count()) > 0) return 'draft';
          if ((await trainStart.count()) > 0) return 'start';
          return null;
        },
        { timeout: 1_500 },
      )
      .not.toBeNull()
      .catch(() => {});
    if ((await heading.count()) === 0) {
      if ((await trainStart.count()) === 0) await page.goto('/machines');
      await surface();
      if ((await heading.count()) === 0) await trainStart.first().click();
    }
  }
  await expect(heading).toHaveText('Leg press');
}

async function openDetails(page: Page) {
  await page
    .getByRole('button', { name: /^(Choose machine|Details)$/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

async function closeDetails(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function saveSetup(
  page: Page,
  values: { machineNumber?: string; seat?: string; pins?: string },
  options: { expectResponse?: boolean } = {},
) {
  const dialog = await openDetails(page);
  if (values.machineNumber !== undefined) {
    await dialog.getByLabel('Machine label (optional)').fill(values.machineNumber);
  }
  if (values.seat !== undefined) await dialog.getByLabel('Seat position').fill(values.seat);
  if (values.pins !== undefined) {
    const pinsRadio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
    if (!(await pinsRadio.isChecked())) await pinsRadio.check();
    await dialog.getByLabel(/Available pin weights/).fill(values.pins);
  }
  const persisted =
    options.expectResponse === false
      ? null
      : page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/machines/setup') &&
            response.request().method() === 'POST' &&
            response.status() === 200,
          { timeout: 15_000 },
        );
  await dialog.getByRole('button', { name: 'Save details' }).click();
  if (persisted) await persisted;
  await expect(dialog).toBeHidden();
}

async function uploadPhoto(page: Page, buffer: Buffer = PHOTO_PNG) {
  const dialog = await openDetails(page);
  const details = dialog.locator('details');
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await details.locator('summary').click();
  }
  await dialog.getByLabel('Choose photo').setInputFiles({
    name: 'synthetic-gym.png',
    mimeType: 'image/png',
    buffer,
  });
  await expect(dialog.getByText('Photo saved on this device.')).toBeVisible({ timeout: 15_000 });
  await closeDetails(page);
}

async function skipRest(page: Page) {
  if ((await page.getByTestId('rest-panel').count()) === 0) return;
  const early = page.getByRole('button', { name: /End rest early/ });
  if ((await early.count()) > 0) await early.click();
  else await page.getByRole('button', { name: /Return to set/ }).click();
  await expect(page.getByTestId('rest-panel')).toHaveCount(0);
  await expect(page.locator('#station-heading')).toBeVisible();
}

async function logSet(page: Page, lb: number, reps: number, easy: boolean) {
  await page.getByLabel('Load (lb)', { exact: true }).fill(String(lb));
  await page.getByLabel('Reps', { exact: true }).fill(String(reps));
  await page.getByLabel('Effort (optional)').selectOption(easy ? 'easy' : 'unknown');
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
  await expect
    .poll(async () => {
      const rest = await page.getByTestId('rest-panel').count();
      const review = await page.locator('#review-heading').count();
      return rest + review;
    })
    .toBeGreaterThan(0);
}

async function finishEarly(page: Page) {
  const direct = page.getByRole('button', { name: 'Finish early', exact: true });
  if (await direct.isVisible().catch(() => false)) {
    await direct.click();
  } else {
    // On focused rest the secondary finish/undo actions live in the Plan sheet.
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Finish early' }).click();
  }
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  // Let the finish navigation/router refresh settle before callers navigate or reload.
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
}

async function logCardioFromToday(
  page: Page,
  values: {
    activity?: 'Walk' | 'Treadmill' | 'Stationary bike' | 'Elliptical';
    minutes: string;
    distance?: string;
    unit?: 'mi' | 'km';
    date?: string;
  },
) {
  const activity = values.activity ?? 'Walk';
  await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: new RegExp(`^${activity}`) }).click();
  if (values.unit) await dialog.getByLabel('Unit').selectOption(values.unit);
  if (values.distance !== undefined) {
    await dialog.getByLabel('Distance (optional)').fill(values.distance);
  }
  if (values.date) await dialog.getByLabel('Date', { exact: true }).fill(values.date);
  await dialog.getByLabel('Duration (minutes)').fill(values.minutes);
  await dialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
  await expect(dialog).toBeHidden();
}

async function logWalkFromToday(
  page: Page,
  values: { miles: string; minutes: string; date?: string },
) {
  await logCardioFromToday(page, {
    activity: 'Walk',
    unit: 'mi',
    distance: values.miles,
    minutes: values.minutes,
    date: values.date,
  });
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

test('today: first use starts one direct workout, keeps every section and drops zoom clamp', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install({ time: LIFT_DAY });
  await signup(page);

  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^(Full body|Walk)$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start workout', exact: true })).toBeVisible();
  await expect(page.locator('main img[src="/brand/selector.jpg"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add cardio', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log walk', exact: true })).toHaveCount(0);
  // Phase 4 keeps Today a compact day agenda: account/tools live in More.
  await expect(page.locator('#other-training')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText('@capture.invalid');
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 3 workouts');

  const bottomNav = page.getByRole('navigation', { name: 'Sections' });
  for (const name of ['Today', 'Train', 'History', 'More']) {
    await expect(bottomNav.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await bottomNav.getByRole('link', { name: 'More', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'More', level: 1 })).toBeVisible();
  for (const href of [
    '/progress',
    '/programs',
    '/coach',
    '/chat',
    '/exercises',
    '/settings',
    '/more/preferences',
  ]) {
    await expect(page.locator(`main a[href="${href}"]`)).toBeVisible();
  }
  await expect(bottomNav.getByRole('link', { name: 'More', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByRole('link', { name: 'Repnotch' }).first().click();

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

test('today: an off-plan day offers the machine start first and a real optional cardio dialog', async ({
  page,
}) => {
  // Tuesday 15 Dec 2026 is off-plan under default Mon/Wed/Fri preferences.
  await page.clock.install({ time: new Date(2026, 11, 15, 9, 0, 0) });
  await signup(page);
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(page.getByText('No machine workout planned')).toBeVisible();
  const startMachine = page.getByRole('button', { name: 'Start machine workout', exact: true });
  await expect(startMachine).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log walk', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start optional workout' })).toHaveCount(0);

  const cardio = page.getByRole('region', { name: 'Optional cardio' });
  await expect(cardio.getByRole('button', { name: 'Add cardio', exact: true })).toBeVisible();
  await expect(cardio.getByText('No cardio recorded')).toBeVisible();

  await cardio.getByRole('button', { name: 'Add cardio', exact: true }).click();
  const chooser = page.getByRole('dialog');
  await expect(chooser).toBeVisible();
  for (const name of ['Walk', 'Treadmill', 'Stationary bike', 'Elliptical']) {
    await expect(chooser.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();
  }
  await chooser.getByRole('button', { name: /^Walk/ }).click();
  const minutes = chooser.getByLabel('Duration (minutes)');
  const distance = chooser.getByLabel('Distance (optional)');
  await expect(minutes).toHaveValue('');
  await expect(distance).toHaveValue('');
  await expect(chooser.getByRole('button', { name: 'Save cardio', exact: true })).toBeDisabled();
  await chooser.getByLabel('Unit').selectOption('mi');
  await minutes.fill('20');
  await distance.fill('1');
  await expect(chooser.getByRole('button', { name: 'Save cardio', exact: true })).toBeEnabled();
  await chooser.getByRole('button', { name: 'Save cardio', exact: true }).click();
  await expect(chooser).toBeHidden();
  await expect(cardio.getByRole('listitem').first()).toContainText('Walk', { timeout: 15_000 });
  await expect(cardio.getByRole('listitem').first()).toContainText('20:00');
  await expect(cardio.getByRole('listitem').first()).toContainText('1 mi');
  // Cardio never replaces the primary machine action or creates a walk goal.
  await expect(startMachine).toBeVisible();
  await expect(page.getByText(/\/ 1 mi today/)).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole('region', { name: 'Optional cardio' }).getByRole('listitem').first(),
  ).toContainText('Walk');
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 3 workouts');
});

test('today: an unfinished circuit is resumed before any new start', async ({ page }) => {
  await page.clock.install({ time: LIFT_DAY });
  await signup(page);
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await expect(page).toHaveURL(/\/machines$/);
  await startWorkout(page);
  await logSet(page, 45, 11, false);
  await skipRest(page);
  await expect(page.getByText('Set 1 · 45 lb × 11')).toBeVisible();

  // Exit preserves the draft; Today then offers Resume before any new start.
  await page.getByRole('link', { name: 'Exit', exact: true }).click();
  await expect(page).toHaveURL('/');
  const resume = page.getByRole('link', { name: 'Resume workout', exact: true });
  await expect(resume).toBeVisible();
  await expect(page.getByText('1 of 16 sets logged')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start workout', exact: true })).toHaveCount(0);

  await resume.click();
  await expect(page).toHaveURL(/\/machines$/);
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Set 1 · 45 lb × 11')).toBeVisible();
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('45');
});

test('pins: a real next pin is offered, a second unit starts clean and survives reload; gaps hold', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: LIFT_DAY });
  await signup(page);
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await saveSetup(page, { seat: '4', pins: '50, 55, 60' });

  await logSet(page, 50, 12, true);
  await skipRest(page);
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('50');
  await logSet(page, 50, 12, true);
  await skipRest(page);
  await expect(page.locator('#station-heading')).toHaveText('Chest press');
  await finishEarly(page);
  // Finishing returns to Today; open Train explicitly for the next workout.
  await expect(page).toHaveURL('/');
  await page.goto('/machines');
  await page
    .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
    .waitFor();

  // Returning to the same physical machine offers the next real pin (55).
  await startWorkout(page);
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('55');
  await expect(
    page.getByText('Try 55 lb. Both sets had 12+ reps with 2+ left, and this is the next pin.'),
  ).toBeVisible();
  await expect(page.getByText(/Seat 4/).first()).toBeVisible();

  // Switching to a second physical unit reloads only its own (empty) history,
  // and setup entered in the same Details sheet is kept, not silently dropped.
  await saveSetup(page, { machineNumber: '2', seat: '7', pins: '60, 70' });
  await expect(page.getByText(/Machine #2/).first()).toBeVisible();
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('');
  await expect(page.getByText('First visit on this machine')).toBeVisible();
  await expect(page.getByText(/Try 55 lb/)).toHaveCount(0);
  await expect(page.getByText(/Seat 7/).first()).toBeVisible();

  // The stale load from machine 1 must never come back after a reload.
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText(/Machine #2/).first()).toBeVisible();
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('');
  await expect(page.getByText('First visit on this machine')).toBeVisible();
  await expect(page.getByText(/Try 55 lb/)).toHaveCount(0);

  // Machine 2 keeps its own settings; switching back restores machine 1.
  await saveSetup(page, { seat: '9', pins: '60, 70' });
  await saveSetup(page, { machineNumber: '' }, { expectResponse: false });
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('55');
  await expect(page.getByText(/Try 55 lb/)).toBeVisible();

  // Changing the real stack to 50, 60 makes the next pin too large a jump.
  await saveSetup(page, { pins: '50, 60' });
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('50');
  await expect(
    page.getByText('Repeat 50 lb. The next pin is more than 10% heavier.'),
  ).toBeVisible();
});

test('circuit: rest announces readiness once, never auto-logs, and defer can be undone', async ({
  page,
}) => {
  await page.clock.install({ time: LIFT_DAY });
  await signup(page);
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await logSet(page, 50, 10, false);
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(page.getByText('Seat 4')).toHaveCount(0);
  // Rest replaces the station form: no second logging surface underneath.
  await expect(page.locator('#station-heading')).toHaveCount(0);

  // Rest expires while the tab is open: readiness once, no automatic set.
  await page.clock.fastForward(91_000);
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await expect(page.getByText('Rest done. Ready for set 2.')).toBeVisible();
  await expect(page.getByText('1 / 16 sets')).toBeVisible();
  await page.getByRole('button', { name: 'Return to set 2' }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.locator('#station-heading')).toBeFocused();
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('50');

  // Do later keeps the logged set and preserves typed values on return.
  await page.getByRole('button', { name: 'Do later' }).click();
  await expect(page.getByText(/Leg press moved to the end/)).toBeVisible();
  await expect(page.locator('#station-heading')).toHaveText('Chest press');
  await expect(page.getByText('1 / 16 sets')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('50');

  // Defer again: the Plan sheet shows it at the end with its partial work.
  await page.getByRole('button', { name: 'Do later' }).click();
  await expect(page.locator('#station-heading')).toHaveText('Chest press');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const plan = page.getByRole('dialog');
  await expect(plan.getByRole('button', { name: /Go to Leg press, 1 \/ 2, To do/ })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('walking: editable event dates, partial accumulation and weekly machine loads table', async ({
  page,
}) => {
  await signup(page);
  // Start from Train so this test never depends on whether the real current
  // day is a default lifting day; its date assertions below use the real day.
  await page.goto('/machines');
  await page
    .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
    .click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await logSet(page, 40, 10, false);
  await skipRest(page);
  await finishEarly(page);
  await expect(page).toHaveURL('/');

  // The detailed weekly machine-loads table lives on the Train screen; Today
  // keeps the compact week summary and the single walk entry. Retry the full
  // navigation in case a delayed client transition is still settling (WebKit).
  const table = page.getByRole('table', { name: 'This week by machine' });
  await expect(async () => {
    await page.goto('/machines');
    await expect(table).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 20_000 });
  const legRow = table.getByRole('row', { name: /Leg press/ });
  await expect(legRow).toContainText('40 lb × 10');
  await page.goto('/');

  const today = new Date();
  const todayKey = localDateKey(today);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  // Yesterday only belongs to the current Monday-Sunday week when today is not
  // Monday; otherwise it counts toward last week's total instead.
  const pastWalkInThisWeek = today.getDay() !== 1;
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);

  // Add cardio starts blank (no preset minutes/distance) and saves durably.
  await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Walk/ }).click();
  await expect(dialog.getByLabel('Duration (minutes)')).toHaveValue('');
  await expect(dialog.getByLabel('Distance (optional)')).toHaveValue('');
  await expect(dialog.getByRole('button', { name: 'Save cardio', exact: true })).toBeDisabled();
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveAttribute('max', todayKey);
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(todayKey);
  await dialog.getByLabel('Unit').selectOption('mi');
  await dialog.getByLabel('Distance (optional)').fill('0.5');
  await dialog.getByLabel('Duration (minutes)').fill('10');
  await dialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
  await expect(dialog).toBeHidden();
  const cardio = page.getByRole('region', { name: 'Optional cardio' });
  await expect(cardio.getByRole('listitem')).toHaveCount(1, { timeout: 15_000 });
  await expect(cardio.getByRole('listitem').first()).toContainText('0.5 mi');

  // A second explicit manual short walk on the same day remains allowed.
  await logWalkFromToday(page, { miles: '0.5', minutes: '10' });
  await expect(cardio.getByRole('listitem')).toHaveCount(2, { timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
  await page.reload();
  await expect(cardio.getByRole('listitem')).toHaveCount(2);
  await expect(cardio.getByRole('listitem').filter({ hasText: '0.5 mi' })).toHaveCount(2);
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 3 workouts');

  // A past day's walk counts on that day, not today.
  const yesterdayKey = localDateKey(yesterday);
  await logWalkFromToday(page, { miles: '1', minutes: '20', date: yesterdayKey });
  await expect(cardio.getByRole('listitem')).toHaveCount(3, { timeout: 15_000 });
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
  await page.reload();
  await expect(cardio.getByRole('listitem')).toHaveCount(3);
  await expect(cardio.locator(`time[datetime="${yesterdayKey}"]`)).toBeVisible();
  await expect(cardio.getByRole('listitem').filter({ hasText: '20:00' })).toContainText('1 mi');

  // Future dates are refused without changing saved records.
  await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /^Walk/ }).click();
  await dialog.getByLabel('Unit').selectOption('mi');
  await dialog.getByLabel('Distance (optional)').fill('1');
  await dialog.getByLabel('Duration (minutes)').fill('20');
  await dialog.getByLabel('Date', { exact: true }).fill(localDateKey(tomorrow));
  await expect(dialog.getByText('Choose today or an earlier date.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save cardio', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Discard this entry', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(cardio.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 3 workouts');
});

test.describe('ambiguous finish without a service worker', () => {
  test.use({ serviceWorkers: 'block' });

  test('receipt: an ambiguous finish is reconciled and corrected through history without duplicates', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.clock.install({ time: LIFT_DAY });
    await signup(page);
    await page.getByRole('button', { name: 'Start workout', exact: true }).click();
    await expect(page.locator('#station-heading')).toHaveText('Leg press');
    await logSet(page, 50, 10, true);
    await skipRest(page);
    await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();

    let commits = 0;
    let abortedOnce = false;
    await page.route('**/api/machines', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      if (!abortedOnce) {
        abortedOnce = true;
        commits += 1;
        // The server commits, then the response is lost to the client.
        const committed = await route.fetch();
        if (!committed.ok()) {
          console.log(
            'LOST_RESPONSE_FETCH',
            committed.status(),
            (await committed.text()).slice(0, 200),
          );
        }
        await route.abort('failed');
        return;
      }
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Synthetic temporary outage' }),
      });
    });

    await page.getByRole('button', { name: 'Finish early' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.getByRole('button', { name: 'Save partial workout' }).click();
    const status = page.getByTestId('sync-status');
    await expect(status).toBeVisible({ timeout: 15_000 });
    // The local pending indicator renders as soon as enqueue commits; wait for
    // the single real POST attempt to reach the intercepted route.
    await expect.poll(() => commits, { timeout: 15_000 }).toBe(1);
    await expect(status).toContainText(/waiting to sync/);
    await expect(page.getByText('Workout saved to history.')).toHaveCount(0);
    // Finishing navigates to Today; wait for that navigation before using
    // Today's status sheet so the click cannot land on the outgoing tracker.
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();

    await page.getByRole('button', { name: 'Open sync details' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Check save status' })).toBeVisible();
    // The immutable operation body is visible nowhere as an editable payload;
    // the only route to correction is the owned receipt -> history editor.
    await expect(
      sheet.getByRole('button', { name: 'Review or correct saved session' }),
    ).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Check save status' }).click();
    // Receipt confirmation settles the immutable outbox row immediately.
    await expect(sheet.getByText('Everything is saved on the server.')).toBeVisible({
      timeout: 15_000,
    });
    await expect(sheet.getByRole('button', { name: 'Retry save' })).toHaveCount(0);
    await sheet
      .locator('details', { hasText: 'Saved to history' })
      .locator('summary')
      .first()
      .click();
    const editLink = sheet.getByRole('link', { name: 'Review or correct saved session' });
    await expect(editLink).toHaveAttribute('href', /^\/history\/[^/]+\/edit$/);
    await page.getByRole('button', { name: 'Close' }).click();

    // Exactly one durable session exists; the receipt did not create another.
    const backup = (await (await page.request.get('/api/backup')).json()) as {
      sessions: Array<{ sets: Array<{ exerciseName: string | null }> }>;
    };
    const lifts = backup.sessions.filter((session) =>
      session.sets.some((set) => set.exerciseName !== 'Walking'),
    );
    expect(lifts).toHaveLength(1);
    await page.reload();
    await page.goto('/history');
    await expect(page.locator('a[href^="/history/"]')).toHaveCount(1);
  });
});

test('preferences: Apply seeds a new draft snapshot; an active draft keeps its order, variant, machine and unit', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.clock.install({ time: LIFT_DAY });
  await signup(page);
  await page.goto('/more');
  await page.getByRole('link', { name: 'Training preferences' }).click();
  await expect(page.getByRole('heading', { name: 'Training preferences', level: 1 })).toBeVisible();

  // Weekdays Mon/Tue/Fri, 2 mile walk goal, kg display.
  await page.getByRole('checkbox', { name: /Wed/ }).click();
  await page.getByRole('checkbox', { name: /Thu/ }).click();
  await page.getByLabel('Show a personal daily walk goal (optional)').check();
  await page.getByLabel('Daily walk goal (miles)').fill('2');
  await page.getByRole('radio', { name: 'Kilograms (kg)' }).check();

  // Move Chest press to the front, choose the alternative variant and unit #2.
  const chestRow = page.getByTestId('pref-station-chest-press');
  await chestRow.getByRole('button', { name: /Move .* up/ }).click();
  await chestRow.locator('select').selectOption('alternative');
  await chestRow.locator('input[type="text"]').fill('2');
  await page.getByRole('button', { name: 'Apply preferences' }).click();
  await expect(page.getByText('Preferences saved. New sessions will use them.')).toBeVisible({
    timeout: 15_000,
  });

  // Persisted across a fresh server render.
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /Thu/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Wed/ })).not.toBeChecked();
  await expect(page.getByLabel('Daily walk goal (miles)')).toHaveValue('2');
  await expect(page.getByLabel('Show a personal daily walk goal (optional)')).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Kilograms (kg)' })).toBeChecked();
  await expect(page.locator('[data-testid="pref-station"]').first()).toHaveCount(0);
  await expect(page.locator('[data-testid^="pref-station-"]').first()).toHaveAttribute(
    'data-testid',
    'pref-station-chest-press',
  );

  // Today's direct start uses the preferences snapshot.
  await page.goto('/');
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await expect(page.locator('#station-heading')).toHaveText('Converging chest press');
  await expect(
    page.locator('img[src="/repnotch/machines/phase7/chest-press-alternative.webp"]'),
  ).toBeVisible();
  await expect(page.getByText(/Machine #2/).first()).toBeVisible();
  // First visit must identify/confirm the physical machine before logging.
  await saveSetup(page, { seat: '2' });
  const kgInput = page.getByLabel('Load (kg)', { exact: true });
  await expect(kgInput).toBeVisible();
  await kgInput.fill('25');
  await page.getByLabel('Reps', { exact: true }).fill('12');
  await page.getByLabel('Effort (optional)').selectOption('easy');
  await page.getByRole('button', { name: /Log set 1 of 2/ }).click();
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await skipRest(page);
  await expect(page.getByText('Set 1 · 25 kg × 12')).toBeVisible();

  // Change preferences while the draft is active: they must not rewrite it.
  await page.getByRole('link', { name: 'Exit', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Resume workout', exact: true })).toBeVisible();
  await page.goto('/more/preferences');
  await page.getByRole('radio', { name: 'Pounds (lb)' }).check();
  await page
    .locator('[data-testid="pref-station-chest-press"]')
    .getByRole('button', { name: /Move .* down/ })
    .click();
  await page.getByRole('button', { name: 'Apply preferences' }).click();
  await expect(page.getByText('Preferences saved. New sessions will use them.')).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
  await page.waitForTimeout(200);

  await page.goto('/');
  await page.getByRole('link', { name: 'Resume workout', exact: true }).click();
  await expect(page.locator('#station-heading')).toHaveText('Converging chest press');
  await expect(page.getByLabel('Load (kg)', { exact: true })).toBeVisible();
  await expect(page.getByText(/Machine #2/).first()).toBeVisible();
  await expect(page.getByText('Set 1 · 25 kg × 12')).toBeVisible();
  await finishEarly(page);

  // New idle defaults follow the updated preferences; legacy walk goal stays
  // optional and never becomes Today's primary action.
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Partial workout recorded' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Optional cardio' })).toBeVisible();

  // Server backup v20 stores the canonical kg load, machine identity and prefs.
  const backup = (await (await page.request.get('/api/backup')).json()) as {
    version: number;
    machinePreferences: Record<string, unknown>;
    exercises: Array<{ name: string; machineKey: string | null }>;
    gyms: Array<{ equipment?: Array<{ machineKey: string | null }> }>;
    sessions: Array<{
      sets: Array<{ exerciseName: string | null; weight: number }>;
    }>;
  };
  expect(backup.version).toBe(22);
  expect(backup.machinePreferences).toMatchObject({
    schemaVersion: 1,
    trainingDays: [1, 4, 5],
    walkGoalEnabled: true,
    weightUnit: 'LB',
    preferredVariants: { 'chest-press': 'alternative' },
    preferredMachines: { 'chest-press:alternative': '2' },
  });
  expect((backup.machinePreferences.stationOrder as string[]).slice(0, 2)).toEqual([
    'leg-press',
    'chest-press',
  ]);
  expect(Math.round(Number(backup.machinePreferences.walkGoalMeters))).toBe(3219);
  expect(
    backup.exercises.some((exercise) => exercise.machineKey === 'chest-press:alternative'),
  ).toBe(true);
  expect(
    backup.gyms
      .flatMap((gym) => gym.equipment ?? [])
      .some((item) => item.machineKey === 'chest-press:alternative:2'),
  ).toBe(true);
  const lift = backup.sessions.find((session) =>
    session.sets.some((set) => set.exerciseName === 'Converging chest press'),
  );
  const set = lift?.sets.find((item) => item.exerciseName === 'Converging chest press');
  // Canonical kilograms: 25 kg entered in the UI, stored as ~25 kg.
  expect(set?.weight).toBeCloseTo(25, 1);
});

test('native pairing UI: create one-time code, exchange with synthetic device, list and revoke access', async ({
  page,
}) => {
  await signup(page);
  await page.goto('/settings');
  await expect(
    page.getByRole('heading', { name: 'Apple Health companion (optional)' }),
  ).toBeVisible();
  await expect(page.getByText(/browser cannot read HealthKit directly/i)).toBeVisible();
  await page.getByRole('button', { name: 'Pair iPhone companion' }).click();
  const codeEl = page.getByTestId('native-pairing-code');
  await expect(codeEl).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByAltText('QR code containing the pairing host and one-time challenge'),
  ).toBeVisible();
  const code = (await codeEl.textContent())!.replace(/-/g, '').trim();
  expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);

  const sourceId = crypto.randomUUID();
  const ip = `10.${200 + Math.floor(Math.random() * 30)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`;
  const exchange = await page.request.post('/api/native/pair', {
    headers: { 'x-forwarded-for': ip },
    data: { code, sourceId, deviceName: 'Synthetic E2E iPhone', bodyMassOptIn: false },
  });
  expect(exchange.status()).toBe(200);
  const grant = (await exchange.json()) as {
    token: string;
    device: { id: string; tokenLast4: string };
  };
  expect(grant.token.length).toBeGreaterThanOrEqual(32);

  await page.getByRole('button', { name: 'Refresh devices' }).click();
  const deviceRow = page.getByTestId('native-device-row');
  await expect(deviceRow).toHaveCount(1);
  await expect(deviceRow).toContainText('Synthetic E2E iPhone');
  await expect(deviceRow).toContainText(`token …${grant.device.tokenLast4}`);
  await expect(deviceRow).toContainText('Body-mass import off');
  await expect(page.getByText('Scopes: health:import · health:receipt:read only')).toBeVisible();

  await deviceRow.getByRole('button', { name: 'Revoke' }).click();
  await expect(page.getByTestId('native-device-row')).toHaveCount(0);
  await expect(page.getByText('No paired companion yet.')).toBeVisible();

  const revokedEvent = await page.request.post('/api/native/health-events', {
    headers: { authorization: `Bearer ${grant.token}` },
    data: { event: {} },
  });
  expect(revokedEvent.status()).toBe(401);
});

test('progress: exact-machine chart and table across local dates, edit/delete re-derive, walking by date', async ({
  page,
}) => {
  test.setTimeout(150_000);
  // Two past local dates (server real time is later; timestamps stay valid).
  await page.clock.install({ time: new Date(2026, 11, 15, 10, 0, 0) });
  await signup(page);
  // Dec 15 2026 is a Tuesday (walk-first under default preferences); start the
  // explicit workout from the Train screen.
  await page.goto('/machines');
  await page
    .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
    .click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await saveSetup(page, { seat: '3' });
  await logSet(page, 50, 10, false);
  await skipRest(page);
  await finishEarly(page);

  await page.clock.setSystemTime(new Date(2026, 11, 17, 10, 0, 0));
  await startWorkout(page);
  await logSet(page, 55, 8, false);
  await skipRest(page);
  // Jump to Chest press through the Plan sheet; Leg press keeps its one set.
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Go to Chest press, 0 \/ 2, To do/ })
    .click();
  await expect(page.locator('#station-heading')).toHaveText('Chest press');
  await saveSetup(page, { seat: '2' });
  await logSet(page, 40, 12, false);
  await skipRest(page);
  await finishEarly(page);

  // A Thursday walk (walk-first under default Mon/Wed/Fri preferences),
  // entered through Today's single dialog with an explicit past local date.
  await expect(page).toHaveURL('/');
  await logWalkFromToday(page, { miles: '1', minutes: '20', date: '2026-12-17' });
  await expect(
    page.getByRole('region', { name: 'Optional cardio' }).getByText(/1 mi/).first(),
  ).toBeVisible({ timeout: 15_000 });
  // Let the walk's router.refresh settle before a full document navigation.
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
  await expect(async () => {
    await page.goto('/progress');
    await expect(page.getByRole('heading', { name: 'Progress', level: 1 })).toBeVisible({
      timeout: 5_000,
    });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Progress by machine' })).toBeVisible();
  const selector = page.getByRole('combobox', { name: 'Machine', exact: true });
  await expect(selector.locator('option')).toHaveText([
    'Leg press · My gym · 2 sets',
    'Chest press · My gym · 1 set',
  ]);

  // Exact-machine Leg press: two dates -> chart + exact table.
  await expect(
    page.getByRole('img', { name: /Recorded load on Leg press over time/ }),
  ).toBeVisible();
  const detail = page.getByTestId('machine-progress-detail');
  await expect(detail).toHaveAttribute('data-machine-key', /^equipment:/);
  const legTable = detail.getByRole('table', { name: 'Recorded sets on Leg press' });
  await expect(legTable.locator('tbody tr')).toHaveCount(2);
  await expect(legTable.locator('tbody tr').first()).toContainText('55 lb');
  await expect(legTable).toContainText('50 lb');
  await expect(legTable).toContainText('55 lb');

  // Chest press is its own exact-machine history with only one date (no fake trend).
  await selector.selectOption({ label: 'Chest press · My gym · 1 set' });
  await expect(detail).toHaveAttribute('data-machine-key', /^equipment:/);
  await expect(
    page.getByRole('img', { name: /Recorded load on Chest press over time/ }),
  ).toHaveCount(0);
  await expect(
    page.getByText('Log sets on at least two different dates to see a trend line.'),
  ).toBeVisible();
  const chestTable = detail.getByRole('table', { name: 'Recorded sets on Chest press' });
  await expect(chestTable.locator('tbody tr')).toHaveCount(1);
  await expect(chestTable).toContainText('40 lb');

  // Time-range filter keeps exact machine data and shows the optional cardio
  // summary by activity/local date with measured distance only.
  await page.getByRole('button', { name: '4 weeks' }).click();
  const cardioSummary = page.getByTestId('cardio-progress-summary');
  await expect(cardioSummary).toContainText('Walk');
  await expect(cardioSummary).toContainText('Measured distance 1.61 km');
  await expect(cardioSummary).toContainText('Manual');
  await expect(cardioSummary).toContainText('Dec 17, 2026');
  await expect(cardioSummary).toContainText('20:00');
  const walkGroup = page.getByTestId('cardio-group-activity:walk');
  await expect(walkGroup.getByRole('table')).toContainText('1 mi (≈ 1.61 km)');
  await page.getByRole('button', { name: 'All time' }).click();
  await expect(cardioSummary).toContainText('Walk');
  // No walking goal pressure or planned-walk-day count leaks into progress.
  await expect(page.getByText(/planned walk days/i)).toHaveCount(0);
});

test.describe('pending finish projection without a service worker', () => {
  test.use({ serviceWorkers: 'block' });

  test('pending finish survives reload, blocks a second draft in another tab, and clears after the exact receipt', async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    await page.clock.install({ time: LIFT_DAY });
    await signup(page);
    // A second tab opened while idle still shows Start after the first tab
    // finishes; the store transaction guard (not React state) must block it.
    const staleTab = await context.newPage();
    await staleTab.goto('/machines');
    await expect(staleTab.locator('#plan-heading')).toBeVisible();

    await page.getByRole('button', { name: 'Start workout', exact: true }).click();
    await expect(page.locator('#station-heading')).toHaveText('Leg press');
    await logSet(page, 50, 10, true);
    await skipRest(page);
    await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();

    let first = true;
    await page.route('**/api/machines', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      if (first) {
        first = false;
        // The server commits, then the response is lost to this tab.
        await route.fetch();
        await route.abort('failed');
        return;
      }
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Synthetic temporary outage' }),
      });
    });

    await page.getByRole('button', { name: 'Finish early', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.getByRole('button', { name: 'Save partial workout' }).click();
    await expect(page.getByTestId('sync-status')).toContainText(/waiting to sync/);
    await expect(page.getByText('Workout saved to history.')).toHaveCount(0);

    // The stale idle tab still shows its old Start button; clicking it must
    // fail closed inside the same IndexedDB transaction and create no draft.
    await staleTab.getByRole('button', { name: 'Start full body · 8 machines' }).click();
    await expect(staleTab.getByText(/waiting for a saved receipt/)).toBeVisible();
    await expect(staleTab.locator('#station-heading')).toHaveCount(0);
    const staleDrafts = await staleTab.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('GymCoachDB');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const rows = await new Promise<unknown[]>((resolve, reject) => {
        const tx = db.transaction('machineDrafts', 'readonly');
        const request = tx.objectStore('machineDrafts').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return rows.length;
    });
    expect(staleDrafts).toBe(0);
    await staleTab.close();

    // Today shows pending, not saved, and never invites a second draft.
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Workout saved on this device' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start workout', exact: true })).toHaveCount(0);
    await expect(page.getByTestId('sync-status')).toContainText(/waiting to sync/);
    await expect(page.getByRole('button', { name: 'Add cardio', exact: true })).toBeVisible();

    // The pending state survives reload; the immutable operation stays queued.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Workout saved on this device' })).toBeVisible();

    // Owner-scoped receipt check confirms the exact committed session.
    await page.getByRole('button', { name: 'Review sync', exact: true }).first().click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('button', { name: 'Check save status' })).toBeVisible();
    await sheet.getByRole('button', { name: 'Check save status' }).click();
    await expect(sheet.getByText('Everything is saved on the server.')).toBeVisible({
      timeout: 15_000,
    });
    await sheet
      .locator('details', { hasText: 'Saved to history' })
      .locator('summary')
      .first()
      .click();
    await expect(
      sheet.getByRole('link', { name: 'Review or correct saved session' }),
    ).toHaveAttribute('href', /\/history\/[^/]+\/edit$/);
    await page.getByRole('button', { name: 'Close' }).click();

    // Today now shows the confirmed partial session and offers an explicit
    // second start only after confirmation.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Partial workout recorded' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'View session' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start another in Train' })).toBeVisible();
    const backup = (await (await page.request.get('/api/backup')).json()) as {
      sessions: Array<{ sets: Array<{ exerciseName: string | null }> }>;
    };
    expect(
      backup.sessions.filter((session) =>
        session.sets.some((set) => set.exerciseName !== 'Walking'),
      ),
    ).toHaveLength(1);
  });
});

test('today: optional walks are independently loggable on a lift day and stay separate records', async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Pick this week's Monday (a default lifting day) at a past/current timestamp.
  const real = new Date();
  const offset = (real.getDay() + 6) % 7;
  const clockTime = new Date(real);
  if (offset > 0) {
    clockTime.setDate(real.getDate() - offset);
    clockTime.setHours(9, 0, 0, 0);
  }
  await page.clock.install({ time: clockTime });
  await signup(page);

  await expect(page.getByRole('button', { name: 'Start workout', exact: true })).toBeVisible();
  const cardio = page.getByRole('region', { name: 'Optional cardio' });
  await expect(cardio.getByRole('button', { name: 'Add cardio', exact: true })).toBeVisible();
  for (const [miles, minutes] of [
    ['0.5', '10'],
    ['0.5', '15'],
  ] as const) {
    await logWalkFromToday(page, { miles, minutes });
    // Verify the refresh rendered the right activity before clicking the
    // trigger again. The sync bar above it can move the click target.
    await expect(cardio.getByRole('listitem').filter({ hasText: `${minutes}:00` })).toHaveCount(1);
  }
  await expect
    .poll(async () => {
      const dump = (await (await page.request.get('/api/backup')).json()) as {
        sessions: Array<{ sets: Array<{ exerciseName: string | null }> }>;
      };
      return dump.sessions.filter((session) =>
        session.sets.some((set) => set.exerciseName === 'Walking'),
      ).length;
    })
    .toBe(2);
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
  await page.reload();
  await expect(cardio.getByRole('listitem')).toHaveCount(2);
  await expect(cardio.getByRole('listitem').filter({ hasText: '0.5 mi' })).toHaveCount(2);
  await expect(cardio.getByRole('listitem').filter({ hasText: '10:00' })).toHaveCount(1);
  await expect(cardio.getByRole('listitem').filter({ hasText: '15:00' })).toHaveCount(1);
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 3 workouts');

  // Two separate walk operations, each stored once, never merged into one row.
  const backup = (await (await page.request.get('/api/backup')).json()) as {
    sessions: Array<{ sets: Array<{ exerciseName: string | null; distanceM: number | null }> }>;
  };
  const walks = backup.sessions.filter((session) =>
    session.sets.some((set) => set.exerciseName === 'Walking'),
  );
  expect(walks).toHaveLength(2);
  const totalMeters = walks.reduce((sum, session) => sum + (session.sets[0]?.distanceM ?? 0), 0);
  expect(totalMeters).toBeGreaterThan(1609);
  expect(totalMeters).toBeLessThan(1610);
});

test('preferences: custom training days and a disabled walk goal drive Today and Train', async ({
  page,
}) => {
  test.setTimeout(90_000);
  // Tuesday 15 Dec 2026 (past, local calendar).
  await page.clock.install({ time: new Date(2026, 11, 15, 9, 0, 0) });
  await signup(page);
  await page.goto('/more/preferences');
  await expect(page.getByTestId('preferences-dirty-status')).toHaveText('No unsaved changes');

  // Default Mon/Wed/Fri -> only Tuesday; disable the walk goal.
  for (const day of ['Mon', 'Wed', 'Fri']) {
    await page.getByRole('checkbox', { name: new RegExp(day) }).click();
  }
  await page.getByRole('checkbox', { name: /Tue/ }).click();
  await page.getByLabel('Show a personal daily walk goal (optional)').uncheck();
  await expect(page.getByTestId('preferences-dirty-status')).toHaveText('Unsaved changes');
  await page.getByRole('button', { name: 'Apply preferences' }).click();
  await expect(page.getByText('Preferences saved. New sessions will use them.')).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByTestId('preferences-dirty-status')).toHaveText('No unsaved changes');

  await page.reload();
  await expect(page.getByRole('checkbox', { name: /Tue/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Mon/ })).not.toBeChecked();
  await expect(page.getByLabel('Show a personal daily walk goal (optional)')).not.toBeChecked();

  // Tuesday is now a chosen lifting day: Start workout primary and optional
  // cardio remains independently available without any walk goal pressure.
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Start workout', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add cardio', exact: true })).toBeVisible();
  await expect(page.getByText(/\/ 1 mi today/)).toHaveCount(0);
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 1 workouts');

  // Wednesday is not scheduled and no walk goal exists: the machine start is
  // still the primary action with optional cardio available, never walk-first.
  await page.clock.setSystemTime(new Date(2026, 11, 16, 9, 0, 0));
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Start machine workout', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add cardio', exact: true })).toBeVisible();
  await page.goto('/machines');
  await expect(page.getByRole('heading', { name: 'Optional day', level: 1 })).toBeVisible();
});

test('account switch in another tab hides the previous account workout until sign-in', async ({
  page,
  context,
}) => {
  await page.clock.install({ time: LIFT_DAY });
  await signup(page);
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await logSet(page, 45, 11, false);
  await skipRest(page);
  await expect(page.getByText('Set 1 · 45 lb × 11')).toBeVisible();

  const otherTab = await context.newPage();
  await otherTab.goto('/more');
  // Let the second document hydrate before clicking its client logout control.
  await otherTab.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
  await otherTab.locator('main').getByRole('button', { name: 'Log out' }).click();
  await expect(otherTab).toHaveURL(/\/login$/);
  await otherTab.close();

  // The still-open tab sees the shared logout/account change, fails closed by
  // doing a full navigation, and never reasserts the previous owner's workout.
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#station-heading')).toHaveCount(0);
  await expect(page.getByText('Set 1 · 45 lb × 11')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('watch mirror: opt-in from active session sends sparse read-only projection and stopping clears it', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signup(page);
  const userId = await page.evaluate(() =>
    window.localStorage.getItem('gymcoach-signed-in-account'),
  );
  expect(userId).toBeTruthy();
  // Use real time for this flow so the rest timer's absolute deadline stays in
  // the server's bounded clock-skew window; make today a lifting day explicitly.
  const prefsRes = await page.request.get('/api/machines/preferences', {
    headers: { 'x-account': userId! },
  });
  expect(prefsRes.ok()).toBeTruthy();
  const prefsPayload = (await prefsRes.json()) as { preferences: Record<string, unknown> };
  const prefsPut = await page.request.put('/api/machines/preferences', {
    headers: { 'x-account': userId! },
    data: { preferences: { ...prefsPayload.preferences, trainingDays: [0, 1, 2, 3, 4, 5, 6] } },
  });
  expect(prefsPut.ok()).toBeTruthy();
  await page.reload();
  const challengeRes = await page.request.post('/api/native/pairing/challenge', {
    headers: { 'x-account': userId! },
  });
  expect(challengeRes.ok()).toBeTruthy();
  const challenge = (await challengeRes.json()) as { challenge: string };
  const sourceId = crypto.randomUUID();
  const pairRes = await page.request.post('/api/native/pair', {
    headers: {
      'x-forwarded-for': `10.${220 + Math.floor(Math.random() * 20)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`,
    },
    data: {
      protocolVersion: 2,
      challenge: challenge.challenge,
      sourceId,
      deviceName: 'Synthetic Watch Test',
      bodyMassOptIn: false,
    },
  });
  expect(pairRes.ok()).toBeTruthy();
  const grant = (await pairRes.json()) as { token: string; device: { id: string } };
  const projection = async () => {
    const res = await page.request.get('/api/native/watch/projection', {
      headers: { authorization: `Bearer ${grant.token}` },
    });
    expect(res.ok()).toBeTruthy();
    return (await res.json()) as { snapshot: Record<string, unknown> | null };
  };

  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const plan = page.getByRole('dialog');
  const toggle = plan.getByTestId('watch-mirror-toggle');
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  await toggle.click();
  await expect(plan.getByTestId('watch-mirror-status')).toContainText('Mirroring');
  await expect.poll(async () => (await projection()).snapshot?.station).toBe('Leg press');
  const stationSnapshot = (await projection()).snapshot!;
  // A random mirror identifier can contain the letters "lb" or "kg".
  // Check the entire payload, including opaque IDs, by shape and type.
  const mirrorFields = {
    v: 1,
    generation: expect.any(Number),
    mirrorId: expect.stringMatching(/^wm_[A-Za-z0-9_-]{24}$/),
    sessionId: expect.stringMatching(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i),
    epoch: expect.any(Number),
    seq: expect.any(Number),
    sentAt: expect.any(Number),
    expiresAt: expect.any(Number),
    total: 16,
  };
  expect(stationSnapshot).toStrictEqual({
    ...mirrorFields,
    mode: 'station',
    done: 0,
    station: 'Leg press',
    restEndsAt: null,
  });
  await page.keyboard.press('Escape');
  await expect(plan).toBeHidden();

  // Logging a set updates the projection to rest with an absolute deadline.
  await logSet(page, 50, 10, false);
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await expect.poll(async () => (await projection()).snapshot?.mode).toBe('rest');
  const restSnapshot = (await projection()).snapshot!;
  expect(restSnapshot).toStrictEqual({
    ...mirrorFields,
    generation: stationSnapshot.generation,
    mirrorId: stationSnapshot.mirrorId,
    sessionId: stationSnapshot.sessionId,
    mode: 'rest',
    station: 'Leg press',
    done: 1,
    restEndsAt: expect.any(Number),
  });

  // Foreground opt-in lives in the Plan sheet; stopping clears immediately.
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const stopToggle = page.getByRole('dialog').getByTestId('watch-mirror-toggle');
  await expect(stopToggle).toContainText('Stop mirroring');
  await stopToggle.click();
  await expect.poll(async () => (await projection()).snapshot).toBeNull();
});

test('native reviews: overlap review appears in More and resolves from Settings without a duplicate walk', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signup(page);
  const userId = await page.evaluate(() =>
    window.localStorage.getItem('gymcoach-signed-in-account'),
  );
  expect(userId).toBeTruthy();
  const now = Date.now();
  const manualWalk = await page.request.post('/api/machines', {
    headers: { 'x-account': userId! },
    data: { kind: 'walk', id: crypto.randomUUID(), miles: 0.6, minutes: 12, at: now },
  });
  expect(manualWalk.ok()).toBeTruthy();

  const challengeRes = await page.request.post('/api/native/pairing/challenge', {
    headers: { 'x-account': userId! },
  });
  const challenge = (await challengeRes.json()) as { challenge: string };
  const pairRes = await page.request.post('/api/native/pair', {
    headers: {
      'x-forwarded-for': `10.${230 + Math.floor(Math.random() * 20)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`,
    },
    data: {
      protocolVersion: 2,
      challenge: challenge.challenge,
      sourceId: crypto.randomUUID(),
      deviceName: 'Synthetic Review Test',
      bodyMassOptIn: false,
    },
  });
  expect(pairRes.ok()).toBeTruthy();
  const grant = (await pairRes.json()) as {
    token: string;
    sourceId: string;
    binding: { accountBinding: string };
  };
  const sourceId = (
    await page.request
      .get('/api/native/devices')
      .then(async (r) => (await r.json()) as { devices: Array<{ id: string; sourceId: string }> })
  ).devices[0]!.sourceId;
  const sampleKey = await page.evaluate(async (seed) => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
    return Array.from(new Uint8Array(bytes))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }, `sample:${sourceId}:e2e`);
  const nativeEvent = {
    version: 2,
    operationId: crypto.randomUUID(),
    source: 'apple-health',
    sourceId,
    kind: 'walk',
    eventAt: new Date(now - 3 * 60_000).toISOString(),
    sampleKey,
    payload: { endAt: new Date(now + 5 * 60_000).toISOString(), distanceM: 1000 },
  };
  const ingest = await page.request.post('/api/native/health-events', {
    headers: { authorization: `Bearer ${grant.token}` },
    data: { event: nativeEvent, protocolVersion: 2 },
  });
  expect(ingest.ok()).toBeTruthy();
  const ingestJson = (await ingest.json()) as {
    receipt: { status: string; reason?: string; reviewId?: string };
    reviewDurablyStored?: boolean;
  };
  expect(ingestJson.receipt).toMatchObject({ status: 'review-required', reason: 'overlap-review' });
  expect(ingestJson.reviewDurablyStored).toBe(true);

  await page.goto('/more');
  const countLink = page.getByTestId('more-review-count');
  await expect(countLink).toHaveText('1');
  await page.getByRole('link', { name: /Imports to review/ }).click();
  await expect(page).toHaveURL(/\/settings#health-reviews$/);
  const item = page.getByTestId('native-review-item');
  await expect(item).toHaveCount(1);
  await expect(item).toHaveAttribute('data-reason', 'overlap-review');
  await expect(item).toContainText('From Apple Health');
  await expect(item).toContainText('Already in your log');
  await item.getByRole('button', { name: 'Keep existing' }).click();
  await expect(page.getByTestId('native-review-item')).toHaveCount(0);
  await expect(page.getByText('Review resolved.')).toBeVisible();

  // No duplicate imported walk; still just the original manual walk.
  const backup = (await (await page.request.get('/api/backup')).json()) as {
    sessions: Array<{ sets: Array<{ exerciseName: string | null }> }>;
  };
  expect(
    backup.sessions.filter((session) => session.sets.some((set) => set.exerciseName === 'Walking')),
  ).toHaveLength(1);
});

test.describe('upgrade with a synthetic outage', () => {
  // No service worker in this flow so Playwright can intercept the walk POST
  // consistently in Chromium and WebKit; offline/PWA recovery itself is
  // covered by tests/e2e/machines.spec.ts.
  test.use({ serviceWorkers: 'block' });

  test('upgrade: same-origin draft, photo, setup and queued walk reopen, sync once and export', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await signup(page);
    await page.goto('/machines');
    await expect(page.locator('#plan-heading')).toBeVisible();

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
      if (body?.kind === 'cardio' && (body as { activity?: string }).activity === 'walk') {
        walkPosts += 1;
      }
      if (
        body?.kind === 'cardio' &&
        (body as { activity?: string }).activity === 'walk' &&
        failWalk
      ) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Synthetic temporary outage' }),
        });
      }
      return route.continue();
    });
    await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
    const cardioDialog = page.getByRole('dialog');
    await cardioDialog.getByRole('button', { name: /^Walk/ }).click();
    await cardioDialog.getByLabel('Unit').selectOption('mi');
    await cardioDialog.getByLabel('Distance (optional)').fill('0.5');
    await cardioDialog.getByLabel('Duration (minutes)').fill('10');
    await cardioDialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
    await expect(cardioDialog).toBeHidden();
    await expect(page.getByTestId('sync-status')).toContainText(/waiting to sync/, {
      timeout: 15_000,
    });
    await expect.poll(() => walkPosts).toBeGreaterThanOrEqual(1);
    await expect
      .poll(async () => (await page.getByTestId('sync-status').textContent()) ?? '')
      .toContain('waiting to sync');

    // Start the circuit from the idle Train screen, then set up the machine,
    // add a synthetic private photo and log one set on this device.
    await page.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
    await expect(page.locator('#station-heading')).toHaveText('Leg press');
    await saveSetup(page, { seat: '4', pins: '50, 55, 60' });
    await uploadPhoto(page);
    await logSet(page, 50, 10, false);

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
    expect(stored.queuedKinds).toContain('cardio');
    expect(stored.photoBytes).toBeGreaterThan(0);

    // Reopen after the "upgrade": the draft and queued walk survive and the
    // walk syncs exactly once.
    failWalk = false;
    walkPosts = 0;
    await page.reload();
    await expect(page.getByTestId('rest-panel')).toBeVisible();
    await expect.poll(() => walkPosts, { timeout: 20_000 }).toBe(1);
    await skipRest(page);
    await expect(page.locator('#station-heading')).toHaveText('Leg press');
    await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
    await expect(page.getByAltText('Leg press setup photo')).toBeVisible();
    await expect(page.getByText(/Seat 4/).first()).toBeVisible();
    await expect
      .poll(async () => (await page.getByTestId('sync-status').textContent()) ?? '')
      .not.toContain('waiting to sync');
    expect(walkPosts).toBe(1);

    // Finish the draft; Today shows the saved optional walk in recent
    // activity without a weekly walking goal, and remains the landing.
    await finishEarly(page);
    await expect(page).toHaveURL('/');
    const cardioRegion = page.getByRole('region', { name: 'Optional cardio' });
    await expect(
      cardioRegion.getByRole('listitem').filter({ hasText: '10:00' }).first(),
    ).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await expect(
      cardioRegion.getByRole('listitem').filter({ hasText: '10:00' }).first(),
    ).toBeVisible();

    // Verify the server export has one walk, one lift and the physical machine
    // setup, but never the device-local photo.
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

test('correction: edit an unsubmitted set offline without changing current inputs, order or rest; reload keeps it', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: LIFT_DAY });
  await signup(page);
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await logSet(page, 50, 10, true);
  await skipRest(page);
  await logSet(page, 50, 10, false);
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await expect(page.getByText('Chest press · Set 1 of 2')).toBeVisible();

  const original = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('GymCoachDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const record = await new Promise<{
      draft: {
        sets: Array<{ localId: string; at: number; station: string }>;
        order: string[];
        current: string;
        restEndsAt: number | null;
      };
    }>((resolve, reject) => {
      const tx = db.transaction('machineDrafts', 'readonly');
      const request = tx.objectStore('machineDrafts').getAll();
      request.onsuccess = () => resolve(request.result[0]);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return record.draft;
  });

  // Offline edit of the first (non-latest) set while rest is pending.
  await context.setOffline(true);
  await page.getByRole('button', { name: /Recorded sets \(2\)/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  const editButtons = sheet.getByRole('button', { name: /^Edit / });
  await expect(editButtons).toHaveCount(2);
  await editButtons.first().click();
  await expect(sheet.getByRole('heading', { name: 'Edit set 1' })).toBeVisible();
  await sheet.getByLabel('Load (lb)').fill('45');
  await sheet.getByLabel('Reps', { exact: true }).fill('11');
  await sheet.getByLabel('Effort (optional)').selectOption('hard');
  await sheet.getByRole('button', { name: 'Save set' }).click();
  await expect(sheet.getByText('Set corrected on this device.')).toBeVisible();
  await expect(sheet.getByText('45 lb × 11')).toBeVisible();
  await expect(sheet.getByText(/Fewer than 2 reps left/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await expect(page.getByRole('timer')).toBeVisible();
  // The edit did not move the absolute rest deadline or the current station.
  const duringRest = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('GymCoachDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const record = await new Promise<{ draft: { restEndsAt: number | null; current: string } }>(
      (resolve, reject) => {
        const tx = db.transaction('machineDrafts', 'readonly');
        const request = tx.objectStore('machineDrafts').getAll();
        request.onsuccess = () => resolve(request.result[0]);
        request.onerror = () => reject(request.error);
      },
    );
    db.close();
    return record.draft;
  });
  expect(duringRest.restEndsAt).toBe(original.restEndsAt);
  expect(duringRest.current).toBe('chest-press');
  await skipRest(page);
  await expect(page.locator('#station-heading')).toHaveText('Chest press');

  // Type current inputs without logging, then edit the other Leg press set.
  const loadInput = page.getByLabel('Load (lb)', { exact: true });
  const repsInput = page.getByLabel('Reps', { exact: true });
  await loadInput.fill('40');
  await repsInput.fill('11');
  await page.getByRole('button', { name: /Recorded sets \(2\)/ }).click();
  await sheet
    .getByRole('button', { name: /^Edit / })
    .nth(1)
    .click();
  await sheet.getByLabel('Load (lb)').fill('55');
  await sheet.getByLabel('Reps', { exact: true }).fill('8');
  await sheet.getByLabel('Effort (optional)').selectOption('unknown');
  await sheet.getByRole('button', { name: 'Save set' }).click();
  await expect(sheet.getByText('Set corrected on this device.')).toBeVisible();
  await expect(sheet.getByText('55 lb × 8')).toBeVisible();
  await page.keyboard.press('Escape');
  // Current manually typed entry and current station were not overwritten.
  await expect(loadInput).toHaveValue('40');
  await expect(repsInput).toHaveValue('11');
  await expect(page.locator('#station-heading')).toHaveText('Chest press');

  const corrected = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('GymCoachDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const record = await new Promise<{
      revision: number;
      draft: {
        sets: Array<{
          localId: string;
          at: number;
          station: string;
          lb: number;
          reps: number;
          easy: boolean | null;
          effort?: boolean | null;
        }>;
        order: string[];
        current: string;
        restEndsAt: number | null;
      };
    }>((resolve, reject) => {
      const tx = db.transaction('machineDrafts', 'readonly');
      const request = tx.objectStore('machineDrafts').getAll();
      request.onsuccess = () => resolve(request.result[0]);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return record;
  });
  expect(corrected.draft.sets[0]).toMatchObject({
    lb: 45,
    reps: 11,
    easy: false,
    effort: false,
  });
  expect(corrected.draft.sets[1]).toMatchObject({
    lb: 55,
    reps: 8,
    easy: false,
    effort: null,
  });
  // Stable local IDs, timestamps, order, current station and rest deadline.
  expect(corrected.draft.sets.map((set) => set.localId)).toEqual(
    original.sets.map((set) => set.localId),
  );
  expect(corrected.draft.sets.map((set) => set.at)).toEqual(original.sets.map((set) => set.at));
  expect(corrected.draft.order).toEqual(original.order);
  expect(corrected.draft.current).toBe('chest-press');
  expect(corrected.draft.restEndsAt).toBeNull();

  // Reconnect: the PWA update/reconnect path reloads the page; corrections
  // survive and no duplicate sets are created.
  await context.setOffline(false);
  await page.waitForLoadState('domcontentloaded');
  await expect(page.locator('#station-heading')).toHaveText('Chest press', { timeout: 15_000 });
  await expect(page.getByText('2 / 16 sets')).toBeVisible();
  await page.getByRole('button', { name: /Recorded sets \(2\)/ }).click();
  const reloadedSheet = page.getByRole('dialog');
  await expect(reloadedSheet.getByText('45 lb × 11')).toBeVisible();
  await expect(reloadedSheet.getByText('55 lb × 8')).toBeVisible();
  await expect(reloadedSheet.getByRole('button', { name: /^Edit / })).toHaveCount(2);
});

test('an exact stack is selectable and leaves no settings on an unidentified unit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: LIFT_DAY });
  await signup(page);
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await saveSetup(page, { machineNumber: '1', seat: '4', pins: '50, 55, 60, 75, 90' });
  const pins = page.getByRole('combobox', { name: 'Available pin weights (lb)' });
  const load = page.getByLabel('Load (lb)', { exact: true });
  await expect(pins).toBeVisible();
  await expect(load).toHaveValue('');
  await pins.selectOption({ label: '90 lb' });
  await expect(load).toHaveValue('90');
  await expect(page.getByRole('button', { name: 'Increase weight' })).toBeDisabled();
  await page.getByRole('button', { name: 'Decrease weight' }).click();
  await expect(load).toHaveValue('75');
  await page.getByRole('button', { name: 'Use without identifying', exact: true }).click();
  await expect(pins).toHaveCount(0);
  await expect(load).toHaveValue('');
  await expect(page.getByText(/Seat 4/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Increase weight' })).toBeDisabled();
  await page.reload();
  await expect(load).toHaveValue('');
  await expect(pins).toHaveCount(0);
  await page.getByRole('button', { name: 'Choose machine' }).click();
  const choice = page.getByRole('dialog').getByRole('button', { name: /Seat 4/ });
  await expect(choice).toHaveAttribute('aria-pressed', 'false');
  await choice.click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(pins).toBeVisible();
  await expect(load).toHaveValue('');
  await pins.selectOption({ label: '55 lb' });
  await page.getByRole('button', { name: 'Log set 1 of 2' }).click();
  await expect(page.getByTestId('rest-panel').getByText(/Rest is optional/)).toHaveCount(1);

  // Pause before leaving rest so the test reliably catches any deferred
  // heading focus, even on a slow CI worker. Editing must keep the keyboard.
  await page.clock.pauseAt(new Date(LIFT_DAY.getTime() + 60_000));
  await skipRest(page);
  const reps = page.getByLabel('Reps', { exact: true });
  await reps.focus();
  await page.clock.runFor(150);
  await expect(reps).toBeFocused();
  await reps.fill('11');
  await expect(reps).toHaveValue('11');
});
