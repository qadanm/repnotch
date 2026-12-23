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
  // Full-navigation signup renders Today before client hydration; wait for the
  // shell mount effect so the first click reaches the React handler.
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(window.localStorage.getItem('gymcoach-signed-in-account'))),
    )
    .toBeTruthy();
  return email;
}

async function openMachines(page: Page) {
  // Planned lifting days show "Start workout"; off-plan days show the
  // machine-first "Start machine workout". Both open the same draft.
  const start = page.getByRole('button', { name: /^(Start workout|Start machine workout)$/ });
  const resume = page.getByRole('link', { name: 'Resume workout', exact: true });
  await expect(start.or(resume).first()).toBeVisible();
  if (await start.count()) await start.click();
  else await resume.click();
  await expect(page).toHaveURL(/\/machines$/);
  await expect(page.locator('#station-heading')).toBeVisible();
}

async function openIdleMachines(page: Page) {
  await page.goto('/machines');
  await expect(page.locator('#plan-heading')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Daily walk' })).toBeVisible();
}

// Legacy walk affordance tests opt in to a saved walk goal explicitly; new
// accounts default to no goal and Today never promotes walking.
async function enableLegacyWalkGoal(page: Page, miles = '1') {
  await page.goto('/more/preferences');
  const box = page.getByLabel('Show a personal daily walk goal (optional)');
  if (!(await box.isChecked())) await box.check();
  await page.getByLabel('Daily walk goal (miles)').fill(miles);
  await page.getByRole('button', { name: 'Apply preferences' }).click();
  await expect(page.getByText('Preferences saved. New sessions will use them.')).toBeVisible({
    timeout: 15_000,
  });
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
}

async function startWorkout(page: Page) {
  if ((await page.locator('#station-heading').count()) === 0) {
    await page
      .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
      .click();
  }
  await expect(page.locator('#station-heading')).toContainText(STATIONS[0].name);
}

async function logSet(page: Page, lb: number, reps: number, easy = false) {
  await page.getByLabel('Load (lb)', { exact: true }).fill(String(lb));
  await page.getByLabel('Reps', { exact: true }).fill(String(reps));
  await page.getByLabel('Effort (optional)').selectOption(easy ? 'easy' : 'unknown');
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
  // Every accepted set starts rest (or completes the workout), so one of these
  // surfaces must appear before the test moves on.
  await expect
    .poll(async () => {
      const rest = await page.getByTestId('rest-panel').count();
      const review = await page.locator('#review-heading').count();
      return rest + review;
    })
    .toBeGreaterThan(0);
}

async function skipRest(page: Page) {
  if ((await page.getByTestId('rest-panel').count()) === 0) return;
  const early = page.getByRole('button', { name: /End rest early/ });
  if ((await early.count()) > 0) await early.click();
  else await page.getByRole('button', { name: /Return to set/ }).click();
  await expect(page.getByTestId('rest-panel')).toHaveCount(0);
  await expect(page.locator('#station-heading')).toBeVisible();
}

async function openDetails(page: Page) {
  const choose = page.getByRole('button', { name: 'Choose machine', exact: true });
  if ((await choose.count()) > 0) await choose.first().click();
  else await page.getByRole('button', { name: 'Details', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

async function closeDetails(page: Page) {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function saveDetails(
  page: Page,
  values: {
    seat?: string;
    pins?: string;
    mode?: 'pins' | 'step' | 'none';
    expectResponse?: boolean;
  } = {},
) {
  const dialog = await openDetails(page);
  if (values.mode) {
    const radioName =
      values.mode === 'pins'
        ? /Enter available pin weights/
        : values.mode === 'step'
          ? /Fixed increment/
          : /No progression rule/;
    await dialog.getByRole('radio', { name: radioName }).check();
  }
  if (values.seat !== undefined) await dialog.getByLabel('Seat position').fill(values.seat);
  if (values.pins !== undefined) {
    const pinsRadio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
    if (!(await pinsRadio.isChecked())) await pinsRadio.check();
    await dialog.getByLabel(/Available pin weights/).fill(values.pins);
  }
  const persisted =
    values.expectResponse === false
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

async function switchMachineLabel(page: Page, label: string) {
  const dialog = await openDetails(page);
  await dialog.getByLabel('Machine label (optional)').fill(label);
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await expect(dialog).toBeHidden();
}

async function openPhotoSection(page: Page) {
  const dialog = await openDetails(page);
  const details = dialog.locator('details');
  if (!(await details.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await details.locator('summary').click();
  }
  return dialog;
}

async function logout(page: Page) {
  await page.goto('/more');
  await page.locator('main').getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  // Full-navigation logout reloads the login document; wait for scripts/
  // hydration so the next sign-in uses the React handler, not a native POST.
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
}

async function gotoHistory(page: Page, expectedSessions: number) {
  await page.goto('/history');
  await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible();
  await expect(page.locator('a[href^="/history/"]')).toHaveCount(expectedSessions);
  // HistoryZoneSync updates even an empty history. A second navigation
  // before that handoff can be interrupted by the pending router.replace.
  await expect(page).toHaveURL(/\/history\?tz=/);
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

test('new account: Today starts one direct workout with blank weight and no fake data', async ({
  page,
}) => {
  // Deterministic Monday (default lifting day) so Start workout is the primary
  // Today action regardless of the real weekday CI runs on.
  await page.clock.install({ time: new Date(2026, 11, 21, 10, 0, 0) });
  await signup(page);
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start workout', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add cardio', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log walk', exact: true })).toHaveCount(0);
  await expect(page.locator('#other-training')).toHaveCount(0);
  await openMachines(page);
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Log set 1 of 2' })).toBeDisabled();
  await expect(page.getByText('Enter a load to log this set.')).toBeVisible();
  await expect(page.getByLabel('Reps', { exact: true })).toHaveValue('10');
  await expect(page.getByText('First visit on this machine')).toBeVisible();
  await expect(page.getByText('0 / 16 sets')).toBeVisible();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const stationButtons = dialog.locator('ol button');
  await expect(stationButtons).toHaveCount(8);
  for (const [index, station] of STATIONS.entries()) {
    await expect(stationButtons.nth(index)).toContainText(station.name);
    await expect(stationButtons.nth(index)).toContainText('0 / 2');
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
    await skipRest(page);
    await expect(page.getByText(`Set 1 · ${lb} lb × 12`)).toBeVisible();
    await expect(page.getByText('Set 2 of 2', { exact: true })).toBeVisible();
    // Repeat the load for set two (never silently raised).
    await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue(String(lb));
    await logSet(page, lb, 10);
    if (index < STATIONS.length - 1) {
      // Rest replaces the next station card until the user returns explicitly.
      await skipRest(page);
      await expect(page.locator('#station-heading')).toHaveText(STATIONS[index + 1]!.name);
      // After returning, the next station heading receives focus.
      await expect(page.locator('#station-heading')).toBeFocused();
    } else {
      await expect(page.getByRole('heading', { name: 'Review your workout' })).toBeVisible();
    }
  }

  const review = page.locator('section', {
    has: page.getByRole('heading', { name: 'Review your workout' }),
  });
  await expect(review.locator('ol > li')).toHaveCount(8);
  await expect(review.getByText('Machine complete')).toHaveCount(8);
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 15_000 });
  // Finishing returns to Today. Reloading confirms the server-backed summary;
  // Train still offers the next full-body session when opened explicitly.
  await expect(page).toHaveURL('/');
  await page.reload();
  await expect(page.getByTestId('today-week-summary')).toContainText('1 of 3 workouts');
  await page.goto('/machines');
  await expect(page.getByRole('button', { name: /Start another full body/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /Start another full body/ })).toBeVisible();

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
  await saveDetails(page, { seat: '4' });
  const dialogA = await openPhotoSection(page);
  await dialogA.getByLabel('Choose photo').setInputFiles(imageA);
  await expect(dialogA.getByText('Photo saved on this device.')).toBeVisible();
  await closeDetails(page);
  const originalPhoto = page.getByAltText('Leg press setup photo');
  await expect(originalPhoto).toBeVisible();
  const originalSrc = await originalPhoto.getAttribute('src');
  const bytesOf = (src: string | null) =>
    page.evaluate(async (url) => {
      const response = await fetch(url!);
      return Array.from(new Uint8Array(await response.arrayBuffer()));
    }, src);
  const originalBytes = await bytesOf(originalSrc);

  // Swap to the alternative variant: its own blank setup and no photo.
  await page.getByRole('button', { name: 'Swap to Horizontal leg press' }).click();
  await expect(page.locator('#station-heading')).toHaveText('Horizontal leg press');
  await expect(page.getByText('No machine identified')).toBeVisible();
  await expect(page.getByAltText('Horizontal leg press setup photo')).toHaveCount(0);

  await saveDetails(page, { seat: '7' });
  const dialogB = await openPhotoSection(page);
  await dialogB.getByLabel('Choose photo').setInputFiles(imageB);
  await expect(dialogB.getByText('Photo saved on this device.')).toBeVisible();
  await closeDetails(page);
  const altPhoto = page.getByAltText('Horizontal leg press setup photo');
  await expect(altPhoto).toBeVisible();
  const altSrc = await altPhoto.getAttribute('src');

  // Return to the original variant: seat 4 and its own photo are intact.
  await page.getByRole('button', { name: 'Swap to Leg press' }).click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText(/Seat 4/).first()).toBeVisible();
  const restored = page.getByAltText('Leg press setup photo');
  await expect(restored).toBeVisible();
  const restoredSrc = await restored.getAttribute('src');
  expect(restoredSrc).not.toBe(altSrc);
  expect(await bytesOf(restoredSrc)).toEqual(originalBytes);
  expect(await bytesOf(restoredSrc)).not.toEqual(await bytesOf(altSrc));
  let dialog = await openDetails(page);
  await expect(dialog.getByLabel('Seat position')).toHaveValue('4');
  await closeDetails(page);

  // Reload from the server snapshot: both variants keep their own values.
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText(/Seat 4/).first()).toBeVisible();
  await expect(page.getByAltText('Leg press setup photo')).toBeVisible();
  await page.getByRole('button', { name: 'Swap to Horizontal leg press' }).click();
  await expect(page.locator('#station-heading')).toHaveText('Horizontal leg press');
  await expect(page.getByText(/Seat 7/).first()).toBeVisible();
  await expect(page.getByAltText('Horizontal leg press setup photo')).toBeVisible();
  dialog = await openDetails(page);
  await expect(dialog.getByLabel('Seat position')).toHaveValue('7');
  await closeDetails(page);

  // A second physical unit starts with its own blank setup and never inherits
  // machine #1's values; switching back restores #1's seat 7 and photo.
  await switchMachineLabel(page, '2');
  await expect(page.getByText(/Machine #2/).first()).toBeVisible();
  await expect(page.getByAltText('Horizontal leg press setup photo')).toHaveCount(0);
  dialog = await openDetails(page);
  await expect(dialog.getByLabel('Seat position')).toHaveValue('');
  await closeDetails(page);
  await saveDetails(page, { seat: '9' });
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Horizontal leg press');
  await expect(page.getByText(/Seat 9/).first()).toBeVisible();
  await expect(page.getByText(/Machine #2/).first()).toBeVisible();
  await switchMachineLabel(page, '');
  await expect(page.getByText(/Seat 7/).first()).toBeVisible();
  await expect(page.getByAltText('Horizontal leg press setup photo')).toBeVisible();
  dialog = await openDetails(page);
  await expect(dialog.getByLabel('Seat position')).toHaveValue('7');
  await closeDetails(page);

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
  const dialog = await openPhotoSection(page);
  await expect(dialog.getByLabel('Take photo')).toHaveAttribute('capture', 'environment');
  await dialog.getByLabel('Choose photo').setInputFiles(imageA);
  await expect(dialog.getByText('Photo saved on this device.')).toBeVisible();
  const photo = dialog.getByAltText('Leg press setup photo');
  await expect(photo).toBeVisible();
  const srcA = await photo.getAttribute('src');

  await dialog.getByRole('button', { name: 'Rotate photo' }).click();
  await expect(dialog.getByText('Photo rotated.')).toBeVisible();
  await expect(photo).toBeVisible();
  const srcRotated = await photo.getAttribute('src');

  await dialog.getByLabel('Choose photo').setInputFiles(imageB);
  await expect(dialog.getByText('Photo saved on this device.')).toBeVisible();
  await expect.poll(async () => photo.getAttribute('src')).not.toBe(srcRotated);
  const srcB = await photo.getAttribute('src');
  expect(srcB).not.toBe(srcA);

  // An unreadable file is refused with a clear message and keeps the photo.
  await dialog.getByLabel('Choose photo').setInputFiles(broken);
  await expect(dialog.getByText('Could not read that image. Try a JPEG or PNG.')).toBeVisible();
  await expect(photo).toBeVisible();
  expect(await photo.getAttribute('src')).toBe(srcB);

  await dialog.getByRole('button', { name: 'Remove photo' }).click();
  await expect(dialog.getByText('Photo removed.')).toBeVisible();
  await expect(dialog.getByAltText('Leg press setup photo')).toHaveCount(0);
  await expect(dialog.getByText(/Stored only on this device/)).toBeVisible();
  await closeDetails(page);
  await expect(page.getByAltText('Leg press setup photo')).toHaveCount(0);
});

test('timer: background 30 seconds, extend, reload, skip, undo and restore values', async ({
  page,
}) => {
  await page.clock.install();
  await signup(page);
  await openMachines(page);
  await startWorkout(page);
  await logSet(page, 50, 12, true);
  await expect(page.getByTestId('rest-panel')).toBeVisible();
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
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await expect(timer).toBeVisible();
  expect(await readTimer()).toBeGreaterThanOrEqual(82);
  expect(await readTimer()).toBeLessThanOrEqual(90);

  // No station form sits underneath the focused rest mode.
  await expect(page.locator('#station-heading')).toHaveCount(0);
  await page.getByRole('button', { name: /End rest early/ }).click();
  await expect(timer).toHaveCount(0);
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByRole('timer')).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo last set' }).click();
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('50');
  await expect(page.getByLabel('Reps', { exact: true })).toHaveValue('12');
  await expect(page.getByLabel('Effort (optional)')).toHaveValue('easy');
  await expect(page.getByRole('timer')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('50');
  await expect(page.getByLabel('Reps', { exact: true })).toHaveValue('12');
  await expect(page.getByText('0 / 16 sets')).toBeVisible();
});

test('recovery: disconnect after set one, finish offline without cached HTML, reconnect and sync', async ({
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
  // Ensure the service worker controls and precached the public offline shell.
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
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await startWorkout(page);
  await logSet(page, 50, 10);
  await expect(page.getByTestId('rest-panel')).toBeVisible();

  // Stay in the already-loaded app while offline: local work is durable and
  // finishing keeps the local queued shell visible instead of requiring RSC.
  await context.setOffline(true);
  await expect.poll(async () => page.evaluate(() => navigator.onLine)).toBe(false);
  await skipRest(page);
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await finishEarly(page);
  await expect(page.getByTestId('sync-status')).toContainText(/waiting to sync/);
  await expect(page.getByText('Workout saved to history.')).toHaveCount(0);

  // A cold offline reload fails closed to the public generic shell instead of
  // cached authenticated HTML; the queued local draft/outbox stays in IndexedDB.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /You’re offline/ })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Leg press');
  await expect(page.locator('body')).not.toContainText('Set 1');

  // Reconnect: opening the app flushes the durable queue and shows history.
  await context.setOffline(false);
  await page.goto('/');
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Partial workout recorded' })).toBeVisible();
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
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await context.setOffline(true);
  await expect.poll(async () => page.evaluate(() => navigator.onLine)).toBe(false);
  await finishEarly(page);
  await expect(page.getByTestId('sync-status')).toContainText(/waiting to sync/);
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
    await skipRest(page);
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
  await skipRest(page);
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
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});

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
    const status = page.getByTestId('sync-status');
    await expect(status).toHaveAttribute('data-sync-kind', 'action-required');
    await expect(status).toContainText('1 item needs attention');
    await expect(page.getByText('Workout saved to history.')).toHaveCount(0);
    // Wait for finish navigation to land on Today before opening its sheet.
    await expect(page).toHaveURL('/');
    await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
    await page.getByRole('button', { name: 'Open sync details' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('Refused synthetic payload')).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Retry save' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Download recovery copy' })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Check save status' })).toBeVisible();
    // The technical operation UUID stays behind a disclosure, not in the
    // primary recovery surface.
    await expect(sheet.getByText(/Operation ID:/)).toBeHidden();
    await sheet.locator('details', { hasText: 'Technical details' }).locator('summary').click();
    await expect(sheet.getByText(/Operation ID:/)).toBeVisible();

    // Receipt lookup is honest: this operation was never saved and retry
    // keeps the same immutable operation ID and payload.
    await sheet.getByRole('button', { name: 'Check save status' }).click();
    await expect(
      sheet.getByText(
        'Not saved on the server yet. Retry this saved item; the operation ID and details stay unchanged.',
      ),
    ).toBeVisible();

    // The action-required state is persisted across a reload.
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByTestId('sync-status')).toHaveAttribute(
      'data-sync-kind',
      'action-required',
    );
    await page.getByRole('button', { name: 'Open sync details' }).click();
    reject = false;
    const retrySheet = page.getByRole('dialog');
    await retrySheet.getByRole('button', { name: 'Retry save' }).click();
    await expect(retrySheet.getByText('Everything is saved on the server.')).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Close' }).click();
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
  await saveDetails(page, { seat: '4' });
  const photoDialog = await openPhotoSection(page);
  await photoDialog.getByLabel('Choose photo').setInputFiles({
    name: 'a.png',
    mimeType: 'image/png',
    buffer: PNG_A,
  });
  await expect(photoDialog.getByText('Photo saved on this device.')).toBeVisible();
  await closeDetails(page);
  await logSet(page, 50, 10);
  await skipRest(page);
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(page.getByAltText('Leg press setup photo')).toBeVisible();

  await logout(page);

  await signup(page, 'Account B', emailB);
  await openMachines(page);
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('');
  await expect(page.getByText('First visit on this machine')).toBeVisible();
  await expect(page.getByText('Set 1 · 50 lb × 10')).toHaveCount(0);
  await expect(page.getByAltText('Leg press setup photo')).toHaveCount(0);
  await expect(page.getByText('Seat 4')).toHaveCount(0);
  await gotoHistory(page, 0);

  // Return to account A: the pending workout, setup and device-local photo recover.
  await logout(page);
  await page.getByLabel('Email').fill(emailA);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Resume workout', exact: true })).toBeVisible();
  await openMachines(page);
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(page.getByText(/Seat 4/).first()).toBeVisible();
  await expect(page.getByAltText('Leg press setup photo')).toBeVisible();
  await finishEarly(page);
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await gotoHistory(page, 1);
});

test('concurrency: two tabs cannot silently overwrite one another', async ({ page, context }) => {
  await signup(page);
  await openMachines(page);
  const second = await context.newPage();
  await second.goto('/machines');
  await expect(second.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('0 / 16 sets')).toBeVisible();
  await expect(second.getByText('0 / 16 sets')).toBeVisible();

  await logSet(page, 50, 10);
  await skipRest(page);
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();

  await second.getByLabel('Load (lb)', { exact: true }).fill('99');
  await second.getByLabel('Reps', { exact: true }).fill('10');
  await second.getByRole('button', { name: /Log set 1 of 2/ }).click();
  await expect(
    second.getByRole('alert').filter({ hasText: 'Another tab changed this workout.' }),
  ).toBeVisible();
  await expect(second.getByText('Set 1 · 99 lb')).toHaveCount(0);

  await page.reload();
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(page.getByText('Set 1 · 99 lb')).toHaveCount(0);
  await expect(page.getByText('1 / 16 sets')).toBeVisible();

  await second.getByRole('button', { name: 'Reload latest' }).click();
  await expect(second.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  await expect(second.getByText('Set 1 · 99 lb')).toHaveCount(0);
  await second.close();
});

test('walking: two half-mile walks total one mile and do not inflate strength totals', async ({
  page,
}) => {
  await signup(page);
  await enableLegacyWalkGoal(page);
  await openIdleMachines(page);
  const walk = page.locator('section', { has: page.getByRole('heading', { name: 'Daily walk' }) });
  for (const leg of [1, 2]) {
    await walk.getByLabel('Miles').fill('0.5');
    await walk.getByLabel('Minutes').fill('10');
    await walk.getByRole('button', { name: 'Add walk' }).click();
    await expect(page.getByText(`${leg === 1 ? '0.50' : '1.00'} / 1 mile today`)).toBeVisible({
      timeout: 15_000,
    });
  }
  await page.goto('/');
  const todayCardio = page.getByRole('region', { name: 'Optional cardio' });
  await expect(todayCardio.getByRole('listitem')).toHaveCount(2, { timeout: 15_000 });
  // Legacy v2 walks have no typed unit, so recent activity converts the
  // stored metres once to the account's display distance unit (here km).
  await expect(todayCardio.getByRole('listitem').filter({ hasText: '0.8 km' })).toHaveCount(2);
  await expect(todayCardio.getByRole('listitem').filter({ hasText: '10:00' })).toHaveCount(2);
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 3 workouts');
  await expect(page.getByText(/\/ 1 mi today/)).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 3 workouts');
  await expect(
    page.getByRole('region', { name: 'Optional cardio' }).getByRole('listitem'),
  ).toHaveCount(2);
  await page.goto('/machines');
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible();
  await page.goto('/progress');
  const cardioSummary = page.getByTestId('cardio-progress-summary');
  await expect(cardioSummary).toContainText('Walk');
  await expect(cardioSummary).toContainText('2 entries · 20:00');
  await expect(cardioSummary).toContainText('Measured distance 1.61 km');
  const walkGroup = page.getByTestId('cardio-group-activity:walk');
  await expect(walkGroup.getByRole('table')).toContainText('20:00');
  await expect(walkGroup.getByRole('table')).toContainText('1.61 km');
  await expect(walkGroup.getByRole('table')).toContainText('Manual');
  // No planned walk goal pressure in progress.
  await expect(page.getByText(/planned walk days/i)).toHaveCount(0);
});

test('measurements: optional body metrics live under History > Progress, not the machine tracker', async ({
  page,
}) => {
  await signup(page);
  await page.goto('/progress');
  await expect(page.getByRole('heading', { name: 'Progress', level: 1 })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'History views' });
  await expect(tabs.getByRole('link', { name: 'Progress' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('heading', { name: 'Bodyweight' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Measurements' })).toBeVisible();

  const weightInput = page.locator('#bodyweight-input');
  await weightInput.fill('90.7');
  await page.getByRole('button', { name: 'Log', exact: true }).first().click();
  await expect
    .poll(async () => {
      const rows = (await (await page.request.get('/api/bodyweight')).json()) as Array<{
        weightKg: number;
      }>;
      return rows.length;
    })
    .toBe(1);
  const firstWeights = (await (await page.request.get('/api/bodyweight')).json()) as Array<{
    weightKg: number;
  }>;
  // The API stores the canonical kilogram value (200 lb ≈ 90.72 kg).
  expect(firstWeights[0]!.weightKg).toBeCloseTo(90.7, 5);
  await weightInput.fill('89.8');
  await page.getByRole('button', { name: 'Log', exact: true }).first().click();
  await expect
    .poll(async () => {
      const rows = (await (await page.request.get('/api/bodyweight')).json()) as unknown[];
      return rows.length;
    })
    .toBe(2);

  await page.locator('#measurement-site').selectOption('WAIST');
  const measurementInput = page.locator('#measurement-value');
  await measurementInput.fill('101.6');
  await page.locator('#measurement-value').press('Tab');
  const measurementButtons = page.getByRole('button', { name: 'Log', exact: true });
  await measurementButtons.last().click();
  await expect
    .poll(async () => {
      const rows = (await (
        await page.request.get('/api/measurements?site=WAIST')
      ).json()) as Array<{ valueCm: number }>;
      return rows.length;
    })
    .toBe(1);
  const waists = (await (await page.request.get('/api/measurements?site=WAIST')).json()) as Array<{
    valueCm: number;
  }>;
  // Canonical centimetres (40 in = 101.6 cm).
  expect(waists[0]!.valueCm).toBeCloseTo(101.6, 6);
  await measurementInput.fill('100.5');
  await measurementButtons.last().click();
  await expect
    .poll(async () => {
      const rows = (await (
        await page.request.get('/api/measurements?site=WAIST')
      ).json()) as unknown[];
      return rows.length;
    })
    .toBe(2);
});

test('apple health: imports a ZIP walk and weight, refreshes the tracker, and reimports without duplicates', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  await signup(page);
  await enableLegacyWalkGoal(page);
  await openIdleMachines(page);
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
  await page.goto('/');
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 3 workouts');
  await expect(
    page
      .getByRole('region', { name: 'Optional cardio' })
      .getByRole('listitem')
      .filter({ hasText: '20:00' })
      .first(),
  ).toBeVisible({ timeout: 15_000 });
  const weights = (await (await page.request.get('/api/bodyweight')).json()) as Array<{
    weightKg: number;
    source?: string;
    note?: string | null;
  }>;
  expect(weights).toHaveLength(1);
  expect(weights[0]!.weightKg).toBeCloseTo(81.65, 2);
  await page.goto('/progress');
  await expect(page.getByRole('heading', { name: 'Bodyweight' })).toBeVisible();
  await page.goto('/machines');
  await expect(page.getByText('1.00 / 1 mile today')).toBeVisible();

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
  const weightsAfter = (await (await page.request.get('/api/bodyweight')).json()) as unknown[];
  expect(weightsAfter).toHaveLength(1);
});

test('apple health: review skips walks overlapping a manual walk, shows missing distance, and refuses invalid files', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await signup(page);
  await enableLegacyWalkGoal(page);
  await openIdleMachines(page);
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
  await expect(page.getByText('1 walk without a distance is not counted')).toBeVisible();
  await page.goto('/');
  await expect(page.getByTestId('today-week-summary')).toContainText('0 of 3 workouts');
  const reviewCardio = page.getByRole('region', { name: 'Optional cardio' });
  await expect(reviewCardio.getByRole('listitem')).toHaveCount(2, { timeout: 15_000 });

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
  await skipRest(page);
  await expect(page.getByText('Set 1 · 50 lb × 10')).toBeVisible();
  // Let the post-rest heading focus settle before resizing the viewport.
  await page.waitForTimeout(120);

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
      const bad: string[] = [];
      const controls = document.querySelectorAll<HTMLElement>(
        'button, input:not([type="file"]), select, a[href]',
      );
      for (const el of Array.from(controls)) {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (el.closest('[aria-hidden="true"]')) continue;
        const label =
          el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.tagName;
        if (rect.left < -1 || rect.right > inner + 1) {
          bad.push(`${label}: horizontal overflow ${rect.left}-${rect.right}/${inner}`);
        }
        if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'radio') {
          const labelEl = el.closest('label');
          const labelRect = labelEl?.getBoundingClientRect();
          if (!labelRect || labelRect.height < 44) {
            bad.push(`${label}: radio row under 44px`);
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
    await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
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
  await page.getByLabel('Load (lb)', { exact: true }).fill('55');
  await page.getByLabel('Load (lb)', { exact: true }).focus();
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
  // Logging the second set advances to rest for the next machine; returning
  // explicitly shows that machine without auto-raising the keyboard.
  await expect(page.getByTestId('rest-panel')).toBeVisible();
  await expect(page.getByText('Chest press · Set 1 of 2')).toBeVisible();
  await expect(page.getByText('2 / 16 sets')).toBeVisible();
  await skipRest(page);
  await expect(page.locator('#station-heading')).toHaveText('Chest press');

  // Light and dark themes keep text contrast at or above 4.5:1 on key surfaces.
  const auditContrast = async (theme: 'light' | 'dark') => {
    await page.evaluate((value) => window.localStorage.setItem('theme', value), theme);
    await page.reload();
    await expect(page.locator('#station-heading')).toHaveText('Chest press');
    if ((await page.getByTestId('rest-panel').count()) > 0) {
      await skipRest(page);
      await expect(page.locator('#station-heading')).toHaveText('Chest press');
    }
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
      if (h1) targets.push({ name: 'h1', el: h1 });
      const primary = document.querySelector('main button[type="submit"]');
      if (primary) targets.push({ name: 'primary', el: primary });
      const labels = document.querySelectorAll('main label');
      labels.forEach((el, i) => targets.push({ name: `label-${i}`, el }));
      const hints = document.querySelectorAll('main p');
      hints.forEach((el, i) => {
        if (el.textContent && el.textContent.trim().length > 0) {
          targets.push({ name: `p-${i}`, el });
        }
      });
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

test('settings: review Apple Health overlaps without enabling a daily walk goal', async ({
  page,
}) => {
  await signup(page);
  const account = await page.evaluate(() => localStorage.getItem('gymcoach-signed-in-account'));
  expect(account).toBeTruthy();
  const at = Date.parse('2025-10-08T19:00:00Z');
  const res = await page.request.post('/api/machines', {
    headers: { 'x-account': account! },
    data: {
      version: 2,
      kind: 'walk',
      id: crypto.randomUUID(),
      generation: 1,
      miles: 0.5,
      minutes: 10,
      at,
      localDate: '2025-10-08',
      timeZone: 'UTC',
      datePrecision: 'interval',
    },
  });
  expect(res.ok()).toBeTruthy();
  const xml = healthXml([
    { type: 'Walking', start: new Date(at - 180_000), durationSec: 780, distanceM: 800 },
    { type: 'Walking', start: new Date(at + 3_600_000), durationSec: 600, distanceM: null },
  ]);
  await page.goto('/settings');
  await page.waitForLoadState('networkidle');
  await page.locator('#import-format').click();
  await page.getByRole('option', { name: 'Apple Health' }).click();
  const input = page.locator('input[type="file"][accept*=".xml"]');
  const skip = page.getByLabel('Keep existing and skip those overlapping walks');
  for (const keepExisting of [true, false]) {
    await input.setInputFiles({
      name: 'export.xml',
      mimeType: 'application/xml',
      buffer: Buffer.from(xml),
    });
    await expect(skip).toBeChecked();
    if (!keepExisting) await skip.uncheck();
    const confirmed = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/import/apple-health') &&
        response.request().postDataJSON()?.mode === 'confirm',
    );
    await page.getByRole('button', { name: 'Confirm import' }).click();
    const result = await confirmed;
    expect(result.ok()).toBeTruthy();
    expect(result.request().postDataJSON().skipWalkOverlaps).toBe(keepExisting);
    await expect(skip).toBeHidden();
    const backup = await page.request.get('/api/backup');
    expect((await backup.json()).sessions).toHaveLength(keepExisting ? 2 : 3);
  }
});
