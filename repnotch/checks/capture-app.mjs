// Capture production screenshots from the integrated Repnotch app.
//
// Run against a disposable PostgreSQL-backed production build (never a live
// server with real data):
//   APP_URL=http://localhost:3032 node repnotch/checks/capture-app.mjs
//
// Every account is synthetic, every photo is a generated 16x16 PNG and no real
// person, gym, health record or credential appears. Normal pages are captured
// full-page at 390x844; modal/sheet states and desktop are viewport captures.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3032').replace(/\/$/, '');
const out = path.resolve(process.env.OUT_DIR ?? 'docs/repnotch/screenshots');
const sha =
  process.env.BUILD_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
fs.mkdirSync(out, { recursive: true });
// Start from a clean screenshot set so no Phase 2 capture survives.
for (const file of fs.readdirSync(out)) {
  // The native simulator screenshot is produced by xcrun simctl separately and
  // must survive a web re-capture.
  if (file.endsWith('.png') && !file.startsWith('native-ios-')) {
    fs.unlinkSync(path.join(out, file));
  }
}

const browser = await chromium.launch();
const browserVersion = browser.version();
const shots = [];
const errors = [];

function unique(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@capture.invalid`;
}

async function newPage(viewport, colorScheme = 'light') {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 2,
    colorScheme,
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
  });
  await context.setExtraHTTPHeaders({
    'x-forwarded-for': `10.${200 + Math.floor(Math.random() * 30)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`,
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    // Synthetic 503/400 walk outage capture intentionally logs browser resource
    // errors; anything else is a real failure.
    if (
      message.type() === 'error' &&
      !/Failed to load resource: the server responded with a status of (400|503|409)/.test(
        message.text(),
      )
    ) {
      errors.push(`console: ${message.text()}`);
    }
  });
  return { context, page };
}

async function ready(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({
    content:
      '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}',
  });
  await page.waitForTimeout(150);
}

async function shot(page, file, meta, fullPage = false) {
  await ready(page);
  await page.screenshot({ path: path.join(out, `${file}.png`), fullPage, animations: 'disabled' });
  shots.push({
    file: `${file}.png`,
    viewport: `${page.viewportSize().width}x${page.viewportSize().height}`,
    capture: fullPage ? 'full-page' : 'viewport',
    ...meta,
  });
}

async function signup(page, prefix) {
  await page.goto(`${base}/signup`);
  await page.getByLabel('Name').fill('Synthetic Demo');
  await page.getByLabel('Email').fill(unique(prefix));
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`${base}/`);
}

async function startFromToday(page) {
  const start = page.getByRole('button', { name: 'Start workout', exact: true });
  const resume = page.getByRole('link', { name: 'Resume workout', exact: true });
  await start.or(resume).first().waitFor({ timeout: 15_000 });
  if (await start.count()) await start.click();
  else await resume.click();
  await page.locator('#station-heading').waitFor();
}

async function startFromIdle(page) {
  if ((await page.locator('#station-heading').count()) === 0) {
    await page
      .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
      .click();
  }
  await page.locator('#station-heading').waitFor();
}

async function openDetails(page) {
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  return dialog;
}

async function closeDialog(page) {
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
}

async function saveSetup(page, { seat, pins }) {
  const dialog = await openDetails(page);
  if (seat !== undefined) await dialog.getByLabel('Seat position').fill(seat);
  if (pins !== undefined) {
    const radio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
    if (!(await radio.isChecked())) await radio.check();
    await dialog.getByLabel(/Available pin weights/).fill(pins);
  }
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/machines/setup') &&
      r.request().method() === 'POST' &&
      r.status() === 200,
    { timeout: 20_000 },
  );
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await saved;
  await dialog.waitFor({ state: 'detached' });
}

async function skipRest(page) {
  if ((await page.getByTestId('rest-panel').count()) === 0) return;
  const early = page.getByRole('button', { name: /End rest early/ });
  if (await early.count()) await early.click();
  else await page.getByRole('button', { name: /Return to set/ }).click();
  await page.getByTestId('rest-panel').waitFor({ state: 'detached' });
  await page.locator('#station-heading').waitFor();
}

async function logSet(page, lb, reps, effort = 'unknown') {
  await page.getByLabel('Load (lb)', { exact: true }).fill(String(lb));
  await page.getByLabel('Reps', { exact: true }).fill(String(reps));
  await page.getByLabel('Effort (optional)').selectOption(effort);
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
  await page
    .locator('[data-testid="rest-panel"], #review-heading')
    .first()
    .waitFor({ timeout: 15_000 });
}

async function finishEarly(page) {
  await page.getByRole('button', { name: 'Finish early' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Save partial workout' }).click();
  await page.getByText('Workout saved to history.').waitFor({ timeout: 25_000 });
}

// ---------------------------------------------------------------- mobile app
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-mobile');
  await page.getByTestId('today-week-summary').waitFor();
  await shot(page, 'today-390', { surface: 'Today, first use', theme: 'light' });

  await startFromToday(page);
  await shot(page, 'station-first-visit-390', {
    surface: 'First visit station, blank load, generic equipment art',
    theme: 'light',
  });

  const dialog = await openDetails(page);
  await shot(
    page,
    'first-set-setup-390',
    {
      surface: 'Machine details sheet (identity, setup, progression, private photo)',
      theme: 'light',
    },
    false,
  );
  await dialog.getByLabel('Seat position').fill('4');
  const pinsRadio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
  if (!(await pinsRadio.isChecked())) await pinsRadio.check();
  await dialog.getByLabel(/Available pin weights/).fill('50, 55, 60');
  const savedSetup = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/machines/setup') &&
      r.request().method() === 'POST' &&
      r.status() === 200,
    { timeout: 20_000 },
  );
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await savedSetup;
  await dialog.waitFor({ state: 'detached' });

  // Dark theme on the real active screen.
  await page.evaluate(() => window.localStorage.setItem('theme', 'dark'));
  await page.reload();
  await page.locator('#station-heading').waitFor();
  await page
    .getByText(/Seat 4/)
    .first()
    .waitFor();
  await shot(page, 'station-dark-390', { surface: 'Active station, dark theme', theme: 'dark' });
  await page.evaluate(() => window.localStorage.setItem('theme', 'light'));
  await page.reload();
  await page.locator('#station-heading').waitFor();

  await logSet(page, 50, 12, 'easy');
  await page.getByRole('timer').waitFor();
  await shot(page, 'rest-390', { surface: 'Focused rest mode with upcoming set', theme: 'light' });
  await skipRest(page);
  await logSet(page, 50, 12, 'easy');
  await skipRest(page);
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await finishEarly(page);

  // Returning visit: the real next pin (55 lb) and reason.
  await startFromIdle(page);
  await page.getByText(/Try 55 lb/).waitFor();
  await shot(page, 'pin-suggestion-390', {
    surface: 'Returning station with real next pin',
    theme: 'light',
  });

  await page.getByRole('button', { name: 'Do later' }).click();
  await page.getByText(/Leg press moved to the end/).waitFor();
  await shot(page, 'deferred-390', {
    surface: 'Deferred station with inline Undo',
    theme: 'light',
  });

  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await logSet(page, 40, 10);
  await skipRest(page);
  await page.getByRole('button', { name: /Recorded sets \(1\)/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: /^Edit / }).click();
  await shot(
    page,
    'edit-set-390',
    { surface: 'Recorded sets: editing an unsubmitted set', theme: 'light' },
    false,
  );
  await sheet.getByLabel('Load (lb)').fill('45');
  await sheet.getByLabel('Reps', { exact: true }).fill('11');
  await sheet.getByLabel('Effort (optional)').selectOption('easy');
  await sheet.getByRole('button', { name: 'Save set' }).click();
  await sheet.getByText('Set corrected on this device.').waitFor();
  await shot(
    page,
    'recorded-sets-390',
    { surface: 'Recorded sets after local correction', theme: 'light' },
    false,
  );
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await finishEarly(page);

  // Alternative leg press art and a cable variant.
  await startFromIdle(page);
  await page.getByRole('button', { name: 'Swap to Horizontal leg press' }).click();
  await page.locator('#station-heading').filter({ hasText: 'Horizontal leg press' }).waitFor();
  await shot(page, 'station-alternative-390', {
    surface: 'Alternative leg press variant with generic diagram',
    theme: 'light',
  });
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Go to Biceps curl machine/ })
    .click();
  await page.locator('#station-heading').filter({ hasText: 'Biceps curl machine' }).waitFor();
  await page.getByRole('button', { name: 'Swap to Cable curl' }).click();
  await page.locator('#station-heading').filter({ hasText: 'Cable curl' }).waitFor();
  await shot(page, 'cable-curl-390', {
    surface: 'Cable variant with generic diagram',
    theme: 'light',
  });
  await context.close();
}

// ------------------------------------------------------- Today walking day
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await page.clock.install({ time: new Date(2026, 11, 22, 9, 0, 0) });
  await signup(page, 'capture-walkday');
  await page.getByRole('link', { name: 'Log a walk' }).waitFor();
  await shot(page, 'today-walk-390', {
    surface: 'Today on a walk-first day with default preferences',
    theme: 'light',
  });
  await context.close();
}

// ----------------------------------------- full workout complete + 200% text
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-complete');
  await startFromToday(page);
  const names = [
    'Leg press',
    'Chest press',
    'Lat pulldown',
    'Seated row',
    'Seated leg curl',
    'Shoulder press',
    'Biceps curl machine',
    'Triceps extension machine',
  ];
  for (const [index, name] of names.entries()) {
    await page.locator('#station-heading').filter({ hasText: name }).waitFor();
    const lb = 40 + index * 5;
    await logSet(page, lb, 12);
    await skipRest(page);
    await logSet(page, lb, 10);
    if (index < names.length - 1) await skipRest(page);
  }
  await page.getByRole('button', { name: 'Finish workout', exact: true }).click();
  await page.getByText('Workout saved to history.').waitFor({ timeout: 25_000 });
  await page.getByRole('link', { name: 'Repnotch' }).click();
  await page.getByText('Workout complete today').waitFor();
  await shot(page, 'today-complete-390', {
    surface: 'Today after a completed workout',
    theme: 'light',
  });

  // A second draft at 320px with 200% text on the real station screen.
  await page.goto(`${base}/machines`);
  await startFromIdle(page);
  await page.locator('#station-heading').waitFor();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.id = 'capture-font-scale';
    style.textContent = 'html { font-size: 200% !important; }';
    document.head.appendChild(style);
  });
  await page.waitForTimeout(100);
  await shot(page, 'zoom-200-320', {
    surface: 'Active station at 320px with 200% root text',
    theme: 'light',
  });
  await context.close();
}

// --------------------------------------------------- pending sync + recovery
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-sync');
  await page.goto(`${base}/machines`);
  await page.locator('#plan-heading').waitFor();
  let walkMode = '503';
  await page.route('**/api/machines', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    let body = null;
    try {
      const raw = route.request().postData();
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = null;
    }
    if (body?.kind !== 'walk') return route.continue();
    if (walkMode === '503') {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Synthetic temporary outage' }),
      });
    }
    if (walkMode === '400') {
      return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Synthetic refused payload' }),
      });
    }
    return route.continue();
  });
  const walk = page.locator('section', { has: page.getByRole('heading', { name: 'Daily walk' }) });
  await walk.getByLabel('Miles').fill('0.5');
  await walk.getByLabel('Minutes').fill('10');
  await walk.getByRole('button', { name: 'Add walk' }).click();
  await page
    .getByTestId('sync-status')
    .filter({ hasText: /waiting to sync/ })
    .waitFor({ timeout: 20_000 });
  await shot(page, 'pending-sync-390', { surface: 'Queued walk waiting to sync', theme: 'light' });

  walkMode = '400';
  await walk.getByLabel('Miles').fill('0.5');
  await walk.getByLabel('Minutes').fill('10');
  await walk.getByRole('button', { name: 'Add walk' }).click();
  await page
    .getByTestId('sync-status')
    .filter({ hasText: /needs attention/ })
    .waitFor({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Open sync details' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Synthetic refused payload').waitFor();
  await shot(
    page,
    'recovery-390',
    {
      surface:
        'Sync and recovery sheet: permanent refusal, retry, receipt check, export, guarded discard',
      theme: 'light',
    },
    false,
  );
  await context.close();
}

// ------------------------------------------ progress with exact machine chart
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await page.clock.install({ time: new Date(2026, 11, 15, 10, 0, 0) });
  await signup(page, 'capture-progress');
  await startFromToday(page);
  await logSet(page, 50, 10);
  await skipRest(page);
  await finishEarly(page);
  await page.clock.setSystemTime(new Date(2026, 11, 17, 10, 0, 0));
  await startFromIdle(page);
  await logSet(page, 55, 8);
  await skipRest(page);
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Go to Chest press/ })
    .click();
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await logSet(page, 40, 12);
  await skipRest(page);
  await finishEarly(page);
  const walk = page.locator('section', { has: page.getByRole('heading', { name: 'Daily walk' }) });
  await walk.getByLabel('Date').fill('2026-12-17');
  await walk.getByLabel('Miles').fill('1');
  await walk.getByLabel('Minutes').fill('20');
  await walk.getByRole('button', { name: 'Add walk' }).click();
  await page.getByText('1.00 / 1 mile today').waitFor({ timeout: 15_000 });
  await page.goto(`${base}/progress`);
  await page.getByTestId('machine-progress-detail').waitFor();
  await page.getByRole('img', { name: /Recorded load on Leg press over time/ }).waitFor();
  await shot(page, 'progress-390', {
    surface: 'Progress by machine (exact machine chart/table) and walking by local date',
    theme: 'light',
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${base}/progress`);
  await page.getByTestId('machine-progress-detail').waitFor();
  await page.getByRole('img', { name: /Recorded load on Leg press over time/ }).waitFor();
  await shot(page, 'progress-1440', {
    surface: 'Progress desktop with exact-machine section and data',
    theme: 'light',
  });
  await context.close();
}

// ------------------------------------------------------------- preferences
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-prefs');
  await page.goto(`${base}/more/preferences`);
  await page.getByRole('heading', { name: 'Training preferences', level: 1 }).waitFor();
  await shot(page, 'preferences-390', {
    surface: 'Training preferences: weekdays, walk goal, units, order/variant/machine',
    theme: 'light',
  });
  await context.close();
}

// ------------------------------------------ native companion pairing (local QR)
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-native-pairing');
  await page.goto(`${base}/settings`);
  const heading = page.getByRole('heading', { name: 'Apple Health companion (optional)' });
  await heading.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Pair iPhone companion' }).click();
  await page.getByTestId('native-pairing-code').waitFor({ timeout: 15_000 });
  await page
    .getByAltText('QR code containing the pairing host and one-time challenge')
    .waitFor({ timeout: 15_000 });
  await heading.evaluate((el) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - 70));
  });
  await shot(page, 'native-pairing-390', {
    surface:
      'Settings: optional Apple Health companion with one-time pairing QR and manual code (raw values synthetic, disposable account, expired after capture)',
    theme: 'light',
  });
  await context.close();
}

// ------------------------------------------------------------------ desktop
{
  const { context, page } = await newPage({ width: 1440, height: 900 });
  await signup(page, 'capture-desktop');
  await page.getByTestId('today-week-summary').waitFor();
  await shot(
    page,
    'today-1440',
    { surface: 'Today desktop with named rail', theme: 'light' },
    false,
  );
  await context.close();
}

await browser.close();

const manifest = {
  buildSha: sha,
  capturedAt: new Date().toISOString(),
  appUrl: base,
  engine: `Chromium ${browserVersion} (Playwright)`,
  fixture:
    'Fresh synthetic accounts on a disposable PostgreSQL database; synthetic 16x16 PNG test upload; synthetic 503/400 outage routing for pending/recovery states; no real person, gym, photo or health data.',
  notes:
    'Production build screenshots of the signed-in app. Standalone walkthrough screenshots remain under repnotch/showcase/. Physical iPhone and native companion coverage are tracked separately in docs/repnotch/testing.md.',
  shots,
};
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
if (errors.length > 0) {
  console.error('PAGE_ERRORS', JSON.stringify(errors, null, 2));
  process.exitCode = 1;
}
console.log(`Captured ${shots.length} production screenshots to ${out}`);
