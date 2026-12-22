// Capture Phase 4 production screenshots from the integrated Repnotch app.
//
// Run against a disposable PostgreSQL-backed production build (never a live
// server with real data):
//   APP_URL=http://localhost:3033 BUILD_SHA=<web-code-sha> node repnotch/checks/capture-app.mjs
//
// Every account is synthetic, every fixture is invented (including a synthetic
// legacy backup row and synthetic native v2 events), and no real person, gym,
// health record or credential appears. Pages are captured at 390x844 (2x);
// desktop is 1440x900; the zoom state is 320x568 with 200% root text.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3032').replace(/\/$/, '');
const out = path.resolve(process.env.OUT_DIR ?? 'docs/repnotch/screenshots');
const siteOut = path.resolve(process.env.SITE_SHOTS_DIR ?? 'repnotch/site/assets/screenshots');
const sha = (
  process.env.BUILD_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })
).trim();
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(siteOut, { recursive: true });
// Start from a clean set so no earlier-phase capture survives. Native
// simulator screenshots are produced separately with xcrun simctl.
for (const file of fs.readdirSync(out)) {
  if (file.endsWith('.png') && !file.startsWith('native-ios-')) {
    fs.unlinkSync(path.join(out, file));
  }
}

// Deterministic synthetic local times in America/Los_Angeles (PST, UTC-8).
// Monday Dec 21 2026 10:00 local is a default lifting day; Tuesday Dec 15 2026
// 09:00 local is a default walk-first day. Both are in the past relative to the
// capture server clock, so synthetic event timestamps are never rejected.
const MON = new Date('2026-12-21T18:00:00.000Z');
const TUE = new Date('2026-12-15T17:00:00.000Z');
const THU = new Date('2026-12-17T18:00:00.000Z');

const browser = await chromium.launch();
const browserVersion = browser.version();
const shots = [];
const errors = [];

let ipSeed = 0;
function nextIp() {
  ipSeed += 1;
  return `10.${240 + (ipSeed % 10)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`;
}

async function newPage(
  viewport,
  { colorScheme = 'light', clock = MON, serviceWorkers = 'allow' } = {},
) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: viewport.width >= 1000 ? 1 : 2,
    colorScheme,
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
    serviceWorkers,
  });
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': nextIp() });
  const page = await context.newPage();
  page.setDefaultTimeout(25_000);
  if (clock) await page.clock.install({ time: clock });
  page.on('pageerror', (error) =>
    errors.push(
      `pageerror: ${error.message} @ ${page.url()} :: ${(error.stack ?? '').split('\n').slice(0, 4).join(' | ')}`,
    ),
  );
  page.on('console', (message) => {
    // Synthetic outage captures intentionally refuse requests; other console
    // errors are real failures.
    if (
      message.type() === 'error' &&
      !/Failed to load resource: the server responded with a status of (400|409|503)|net::ERR_FAILED/.test(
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
  await page.waitForTimeout(180);
}

async function shot(page, file, meta, fullPage = false) {
  await ready(page);
  await page.screenshot({
    path: path.join(out, `${file}.png`),
    fullPage,
    animations: 'disabled',
  });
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
  await page
    .getByLabel('Email')
    .fill(`${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@capture.invalid`);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor({ timeout: 20_000 });
}

async function accountId(page) {
  const id = await page.evaluate(() => window.localStorage.getItem('gymcoach-signed-in-account'));
  if (!id) throw new Error('No signed-in synthetic account id in localStorage');
  return id;
}

async function openDetails(page) {
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  return dialog;
}

async function saveSetup(page, { seat, pins, machineNumber, variant } = {}) {
  const dialog = await openDetails(page);
  if (variant === 'alternative') {
    const alt = dialog.getByRole('button', { name: /Alternative/ });
    if ((await alt.getAttribute('aria-pressed')) !== 'true') {
      await alt.click();
      await page.waitForFunction(() => {
        const buttons = Array.from(document.querySelectorAll('[role="dialog"] button'));
        const target = buttons.find((b) => /Alternative/.test(b.textContent ?? ''));
        return target?.getAttribute('aria-pressed') === 'true';
      });
    }
  }
  if (machineNumber !== undefined) {
    await dialog.getByLabel('Machine label (optional)').fill(machineNumber);
  }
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

async function readyEarly(page) {
  if ((await page.getByTestId('rest-panel').count()) === 0) return;
  await page.getByRole('button', { name: /End rest early/ }).click();
  await page.getByTestId('rest-panel').waitFor({ state: 'detached' });
  await page.locator('#station-heading').waitFor();
}

async function finishEarly(page, { expectSaved = true } = {}) {
  const direct = page.getByRole('button', { name: 'Finish early', exact: true });
  if (await direct.isVisible().catch(() => false)) {
    await direct.click();
  } else {
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Finish early', exact: true })
      .click();
  }
  await page.getByRole('alertdialog').waitFor();
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await page.getByRole('alertdialog').waitFor({ state: 'detached' });
  if (expectSaved) {
    await page.getByText('Workout saved to history.').waitFor({ timeout: 25_000 });
  }
}

async function startFromTrain(page) {
  await page.goto(`${base}/machines`);
  await page
    .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
    .waitFor({ timeout: 20_000 });
  await page
    .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
    .click();
  await page.locator('#station-heading').waitFor();
}

async function gotoToday(page) {
  await page.goto(`${base}/`);
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor({ timeout: 20_000 });
}

// ================================================================ Account A
// Monday lift day: first visit, real setup, rest, returning next pin, earlier
// edit during rest, dirty preferences -> kg prior, defer/undo, 320/200% zoom.
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-main');
  await shot(page, 'today-390', {
    surface:
      'Today (Monday, machine day): Full body start, independent Log walk, daily walk goal and week panel',
    theme: 'light',
  });

  // Keyboard focus on the independent Log walk action (visible focus ring).
  let focusedLogWalk = false;
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => ({
      text: (document.activeElement?.textContent ?? '').trim(),
      label: document.activeElement?.getAttribute('aria-label') ?? '',
    }));
    if (/Log walk/i.test(focused.text) || /Log walk/i.test(focused.label)) {
      focusedLogWalk = true;
      break;
    }
  }
  if (!focusedLogWalk) errors.push('keyboard focus never reached Log walk on Today');
  await shot(page, 'keyboard-focus-390', {
    surface:
      'Today with keyboard focus on Log walk: visible focus ring and no keyboard trap (Tab traversal from page start)',
    theme: 'light',
  });

  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await page.locator('#station-heading').waitFor();
  await shot(page, 'station-first-visit-390', {
    surface:
      'First visit station: blank load placeholder, disabled steppers, original generic diagram, Details and Plan',
    theme: 'light',
  });

  const details = await openDetails(page);
  await shot(
    page,
    'first-set-setup-390',
    {
      surface:
        'Machine details sheet: large generic diagram, identity, setup, pin progression and private-photo section',
      theme: 'light',
    },
    false,
  );
  await details.getByLabel('Seat position').fill('4');
  const pinsRadio = details.getByRole('radio', { name: /Enter available pin weights/ });
  if (!(await pinsRadio.isChecked())) await pinsRadio.check();
  await details.getByLabel(/Available pin weights/).fill('50, 55, 60');
  const savedSetup = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/machines/setup') &&
      r.request().method() === 'POST' &&
      r.status() === 200,
    { timeout: 20_000 },
  );
  await details.getByRole('button', { name: 'Save details' }).click();
  await savedSetup;
  await details.waitFor({ state: 'detached' });

  await logSet(page, 50, 12, 'easy');
  await page.getByRole('timer').waitFor();
  await readyEarly(page);
  await logSet(page, 50, 12, 'easy');
  await readyEarly(page);
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await finishEarly(page);

  await gotoToday(page);
  await page.reload();
  await page.getByRole('heading', { name: 'Partial workout recorded' }).waitFor();
  await page.getByRole('button', { name: 'Start another in Train' }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByText(/Try 55 lb/).waitFor();
  await shot(page, 'pin-suggestion-390', {
    surface:
      'Returning station on the exact same machine: next real pin 55 lb with reason, last session and saved setup',
    theme: 'light',
  });

  // Second session: two Leg press sets, one Chest press set, then edit the
  // earlier Leg press set while rest for Chest press set 2 is pending.
  await logSet(page, 55, 12, 'easy');
  await readyEarly(page);
  await logSet(page, 55, 10);
  await readyEarly(page);
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await logSet(page, 40, 10);
  await page.getByTestId('rest-panel').waitFor();
  await shot(page, 'rest-390', {
    surface:
      'Focused rest mode: dark absolute timer, +30s, Ready early, Up next Chest press set 2 and plan link',
    theme: 'light',
  });

  await page.getByRole('button', { name: /Recorded sets \(3\)/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.waitFor();
  await sheet.getByRole('button', { name: /^Edit Set 1 Leg press/ }).click();
  await sheet.getByRole('heading', { name: 'Edit set 1' }).waitFor();
  await sheet.getByLabel('Load (lb)').fill('56');
  await sheet.getByLabel('Reps', { exact: true }).fill('11');
  await sheet.getByLabel('Effort (optional)').selectOption('hard');
  await shot(
    page,
    'edit-set-390',
    {
      surface:
        'Recorded sets: editing the earlier Leg press set (stable localId) while Chest press rest is pending',
      theme: 'light',
    },
    false,
  );
  await sheet.getByRole('button', { name: 'Save set' }).click();
  await sheet.getByText('Set corrected on this device.').waitFor();
  await shot(
    page,
    'recorded-sets-390',
    {
      surface:
        'Recorded sets after correcting an earlier set: updated load/reps/effort while current inputs and rest stay intact',
      theme: 'light',
    },
    false,
  );
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await page.getByTestId('rest-panel').waitFor();
  await readyEarly(page);
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await finishEarly(page);

  // Preferences: make dirty, then choose kg and apply.
  await page.goto(`${base}/more/preferences`);
  await page.getByRole('heading', { name: 'Training preferences', level: 1 }).waitFor();
  await page.getByRole('checkbox', { name: /Mon/ }).click();
  await page
    .getByTestId('preferences-dirty-status')
    .filter({ hasText: 'Unsaved changes' })
    .waitFor();
  await shot(page, 'preferences-dirty-390', {
    surface:
      'Training preferences with unsaved changes: sticky Apply bar, weekday/walk/unit controls and explicit dirty status',
    theme: 'light',
  });
  await page.getByRole('checkbox', { name: /Mon/ }).click();
  await page.getByRole('radio', { name: 'Kilograms (kg)' }).check();
  const savedPrefs = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/machines/preferences') &&
      r.request().method() === 'PUT' &&
      r.status() === 200,
    { timeout: 20_000 },
  );
  await page.getByRole('button', { name: 'Apply preferences' }).click();
  await savedPrefs;
  await page.getByText('Preferences saved. New sessions will use them.').waitFor();

  await gotoToday(page);
  await page.reload();
  await page.getByRole('button', { name: 'Start another in Train' }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByLabel('Load (kg)', { exact: true }).waitFor();
  await page.getByText(/Try 24\.95 kg|Repeat 24\.95 kg/).waitFor();
  await shot(page, 'station-kg-390', {
    surface:
      'Known machine in kg display: prior 55 lb result shown as 24.95 kg, unit-aware steppers and saved setup',
    theme: 'light',
  });
  await page.getByRole('button', { name: 'Do later' }).click();
  await page.getByText(/moved to the end/).waitFor();
  await shot(page, 'deferred-390', {
    surface:
      'Deferred station with inline Undo and the next machine active; partial or current state kept',
    theme: 'light',
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();

  // Real 320x568 with 200% root text: header becomes static, no overflow.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.id = 'capture-font-scale';
    style.textContent = 'html { font-size: 200% !important; }';
    document.head.appendChild(style);
  });
  await page.waitForTimeout(250);
  const zoom = await page.evaluate(() => {
    const header = document.querySelector('header');
    const r = header?.getBoundingClientRect();
    return {
      headerPx: r ? Math.round(r.height) : null,
      headerPosition: header ? getComputedStyle(header).position : null,
      viewportH: window.innerHeight,
      docScrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    };
  });
  console.log('ZOOM_METRICS', JSON.stringify(zoom));
  if (zoom.headerPosition === 'sticky' && zoom.headerPx > zoom.viewportH * 0.24) {
    errors.push('zoom header remained sticky above 24% viewport');
  }
  await shot(page, 'zoom-200-320', {
    surface:
      'Active station top at 320x568 with 200% root text: header is static (not sticky), no horizontal overflow',
    theme: 'light',
  });
  await page.locator('#station-heading').evaluate((el) => {
    el.scrollIntoView({ block: 'start' });
  });
  await page.waitForTimeout(100);
  await shot(page, 'zoom-200-station-320', {
    surface:
      'Same 320x568 / 200% text session scrolled to the station: content and Log set remain reachable under the static header',
    theme: 'light',
  });
  await context.close();
}

// ================================================================ Account B
// Exact alternative physical machine (#2): prior exact history, next pin,
// plan sheet, defer, then dark theme on the same known station.
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-alt');
  await startFromTrain(page);
  await page.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
  await saveSetup(page, {
    variant: 'alternative',
    machineNumber: '2',
    seat: '2',
    pins: '40, 44, 48',
  });
  await page.locator('#station-heading').filter({ hasText: 'Horizontal leg press' }).waitFor();
  await page
    .getByText(/Machine #2/)
    .first()
    .waitFor();
  await logSet(page, 40, 12, 'easy');
  await readyEarly(page);
  await logSet(page, 40, 12, 'easy');
  await readyEarly(page);
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await finishEarly(page);

  await startFromTrain(page);
  await page.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
  await saveSetup(page, { variant: 'alternative', machineNumber: '2' });
  await page.locator('#station-heading').filter({ hasText: 'Horizontal leg press' }).waitFor();
  await page.getByText(/Try 44 lb/).waitFor();
  await page
    .getByText(/Machine #2/)
    .first()
    .waitFor();
  await shot(page, 'station-alternative-390', {
    surface:
      'Known exact alternative physical machine #2: prior 40 lb × 12 × 2, real next pin 44 lb, own setup and diagram',
    theme: 'light',
  });
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const plan = page.getByRole('dialog');
  await plan.waitFor();
  await plan.getByText('Workout plan').waitFor();
  await shot(
    page,
    'plan-390',
    {
      surface:
        'Plan sheet: remaining machine list and order (watch mirror stays hidden without a paired device)',
      theme: 'light',
    },
    false,
  );
  await page.keyboard.press('Escape');
  await plan.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Do later' }).click();
  await page.getByText(/moved to the end/).waitFor();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.locator('#station-heading').filter({ hasText: 'Horizontal leg press' }).waitFor();

  await page.evaluate(() => window.localStorage.setItem('theme', 'dark'));
  await page.reload();
  await page.locator('#station-heading').filter({ hasText: 'Horizontal leg press' }).waitFor();
  await page.getByText(/Try 44 lb/).waitFor();
  await page
    .getByText(/Machine #2/)
    .first()
    .waitFor();
  await shot(page, 'station-dark-390', {
    surface:
      'Active known alternative machine in dark theme: large diagram, setup, next pin and disabled/active steppers',
    theme: 'dark',
  });
  await context.close();
}

// ================================================================ Account C
// Walk from Today on a lift day (dialog, confirmed), offline pending walk,
// reconnect; separate walk-first day (Tuesday) Today.
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-walks');
  await page.getByRole('button', { name: 'Start workout', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Log walk', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await dialog.getByLabel('Miles').fill('0.5');
  await dialog.getByLabel('Minutes').fill('10');
  await shot(
    page,
    'walk-dialog-390',
    {
      surface:
        'Log walk dialog opened from Today on a lift day: miles, minutes and editable local date',
      theme: 'light',
    },
    false,
  );
  await dialog.getByRole('button', { name: 'Save walk', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByText('0.50 / 1 mi today').first().waitFor({ timeout: 15_000 });
  await shot(page, 'walk-confirmed-390', {
    surface:
      'Today after a manual walk syncs: 0.50 / 1 mi goal, confirmed walk card and saved status',
    theme: 'light',
  });

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Add walk', exact: true }).click();
  const offlineDialog = page.getByRole('dialog');
  await offlineDialog.waitFor();
  await offlineDialog.getByLabel('Miles').fill('0.25');
  await offlineDialog.getByLabel('Minutes').fill('5');
  await offlineDialog.getByRole('button', { name: 'Save walk', exact: true }).click();
  await offlineDialog.waitFor({ state: 'detached' });
  await page.getByText('0.25 mi waiting to sync').waitFor({ timeout: 15_000 });
  await shot(page, 'walk-pending-390', {
    surface:
      'Today with a confirmed walk (0.50 mi) plus a separate offline queued walk (0.25 mi waiting to sync) and sync status',
    theme: 'light',
  });
  await context.setOffline(false);
  await page.getByText('0.75 / 1 mi today').first().waitFor({ timeout: 20_000 });
  await context.close();

  const walkFirst = await newPage({ width: 390, height: 844 }, { clock: TUE });
  await signup(walkFirst.page, 'capture-walkfirst');
  await walkFirst.page.getByRole('button', { name: 'Log walk', exact: true }).waitFor();
  await walkFirst.page
    .getByRole('button', { name: 'Start optional workout', exact: true })
    .waitFor();
  await shot(walkFirst.page, 'walk-first-day-390', {
    surface:
      'Today on a walk-first day (Tuesday): Log walk primary, optional workout secondary, walk card and week panel',
    theme: 'light',
  });
  await walkFirst.context.close();
}

// ================================================================ Account D
// Lost commit response -> pending finish survives reload -> owner receipt check
// -> confirmed partial session on Today. Service workers blocked to exercise
// the app/IndexedDB path directly.
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-pending');
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await page.locator('#station-heading').waitFor();
  await logSet(page, 50, 10, 'easy');
  await readyEarly(page);
  let liftPosts = 0;
  await page.route('**/api/machines', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    let body = null;
    try {
      body = JSON.parse(route.request().postData() ?? 'null');
    } catch {
      body = null;
    }
    if (body?.kind !== 'lift') return route.continue();
    liftPosts += 1;
    if (liftPosts === 1) {
      // The server commits, then the response is lost to this tab.
      const response = await route.fetch();
      console.log('LOST_RESPONSE_SERVER_STATUS', response.status());
      await route.abort('failed');
      return;
    }
    return route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Synthetic temporary outage' }),
    });
  });
  await finishEarly(page, { expectSaved: false });

  await gotoToday(page);
  await page.getByRole('heading', { name: 'Workout saved on this device' }).waitFor();
  await page
    .getByTestId('sync-status')
    .filter({ hasText: /waiting to sync/ })
    .waitFor();
  // Pending survives reload; the idle Start action is absent until receipt.
  await page.reload();
  await page.getByRole('heading', { name: 'Workout saved on this device' }).waitFor();
  if ((await page.getByRole('button', { name: 'Start workout', exact: true }).count()) > 0) {
    errors.push('pending finish exposed Start workout after reload');
  }
  await shot(page, 'pending-finish-390', {
    surface:
      'Today after reload: workout saved on this device and waiting to sync; no Start action; Review sync opens recovery',
    theme: 'light',
  });

  await page.getByRole('button', { name: 'Review sync', exact: true }).first().click();
  const sheet = page.getByRole('dialog');
  await sheet.waitFor();
  await sheet.getByRole('button', { name: 'Check save status' }).click();
  await sheet.getByText('Everything is saved on the server.').waitFor({ timeout: 15_000 });
  await sheet.locator('details summary').click();
  await sheet
    .getByRole('link', { name: 'Review or correct saved session' })
    .waitFor({ timeout: 15_000 });
  await shot(
    page,
    'receipt-sheet-390',
    {
      surface:
        'Sync and recovery sheet after owner receipt check: everything saved on server, saved operation and review/correct session link',
      theme: 'light',
    },
    false,
  );
  await page.getByRole('button', { name: 'Close' }).click();
  await sheet.waitFor({ state: 'detached' });
  await gotoToday(page);
  await page.reload();
  await page.getByRole('heading', { name: 'Partial workout recorded' }).waitFor();
  await page.getByRole('link', { name: 'View session' }).waitFor();
  await shot(page, 'receipt-confirmed-390', {
    surface:
      'Today after receipt reconciliation: confirmed partial session with View session and explicit second-start option',
    theme: 'light',
  });
  await context.close();

  // Permanent refusal: technical disclosure with operation ID, retry, receipt
  // check, recovery copy and guarded discard.
  const recovery = await newPage({ width: 390, height: 844 });
  const rpage = recovery.page;
  await signup(rpage, 'capture-recovery');
  await rpage.route('**/api/machines', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    let body = null;
    try {
      body = JSON.parse(route.request().postData() ?? 'null');
    } catch {
      body = null;
    }
    if (body?.kind !== 'walk') return route.continue();
    return route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Synthetic refused payload' }),
    });
  });
  await rpage.getByRole('button', { name: 'Add walk', exact: true }).click();
  const wd = rpage.getByRole('dialog');
  await wd.waitFor();
  await wd.getByLabel('Miles').fill('0.5');
  await wd.getByLabel('Minutes').fill('10');
  await wd.getByRole('button', { name: 'Save walk', exact: true }).click();
  await wd.waitFor({ state: 'detached' });
  await rpage
    .getByTestId('sync-status')
    .filter({ hasText: /needs attention/ })
    .waitFor({ timeout: 20_000 });
  await rpage.getByRole('button', { name: 'Open sync details' }).click();
  const rsheet = rpage.getByRole('dialog');
  await rsheet.waitFor();
  await rsheet.getByText('Synthetic refused payload').waitFor();
  await rsheet.getByText(/Operation ID:/).waitFor();
  await shot(
    rpage,
    'recovery-390',
    {
      surface:
        'Sync and recovery sheet: permanent synthetic refusal with operation ID, retry, receipt check, recovery download and guarded discard',
      theme: 'light',
    },
    false,
  );
  await recovery.context.close();
}

// ================================================================ Account E
// Native pairing (sanitized) and durable overlap review in Settings.
{
  const { context, page } = await newPage({ width: 390, height: 844 }, { clock: null });
  await signup(page, 'capture-pairing');
  await page.goto(`${base}/settings`);
  const heading = page.getByRole('heading', { name: 'Apple Health companion (optional)' });
  await heading.scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Pair iPhone companion' }).click();
  const codeEl = page.getByTestId('native-pairing-code');
  await codeEl.waitFor({ timeout: 15_000 });
  const qr = page.getByAltText('QR code containing the pairing host and one-time challenge');
  await qr.waitFor({ timeout: 15_000 });
  // Sanitized for publication: the live code and the scannable QR are replaced
  // in the DOM with test-only placeholders before the screenshot. The
  // disposable account and expired challenge are never published.
  await page.evaluate(() => {
    const code = document.querySelector('[data-testid="native-pairing-code"]');
    if (code) code.textContent = 'TEST-ONLY';
    const img = document.querySelector(
      'img[alt="QR code containing the pairing host and one-time challenge"]',
    );
    if (img) {
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">' +
        '<rect width="240" height="240" fill="#fff"/>' +
        '<rect x="8" y="8" width="224" height="224" fill="none" stroke="#141716" stroke-width="6" stroke-dasharray="10 8"/>' +
        '<text x="120" y="112" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="700" fill="#141716">TEST-ONLY</text>' +
        '<text x="120" y="142" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#59615d">sanitized capture</text>' +
        '</svg>';
      img.setAttribute('src', `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    }
  });
  // Scroll so the complete pairing card (QR placeholder, countdown, manual
  // code and copy button) is visible above the mobile tab bar.
  await qr.evaluate((el) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - 150));
  });
  await page.waitForTimeout(100);
  await shot(page, 'native-pairing-390', {
    surface:
      'Settings: optional experimental Apple Health companion pairing block; live code/QR replaced in DOM with TEST-ONLY placeholders (expired disposable challenge)',
    theme: 'light',
  });
  await context.close();

  const review = await newPage({ width: 390, height: 844 }, { clock: null });
  const rpage = review.page;
  await signup(rpage, 'capture-review');
  const userId = await accountId(rpage);
  const nowMs = Date.now() - 60_000;
  const manualWalk = await rpage.request.post(`${base}/api/machines`, {
    headers: { 'x-account': userId },
    data: { kind: 'walk', id: crypto.randomUUID(), miles: 0.6, minutes: 12, at: nowMs },
  });
  if (!manualWalk.ok()) errors.push(`manual walk failed: ${manualWalk.status()}`);
  const challengeRes = await rpage.request.post(`${base}/api/native/pairing/challenge`, {
    headers: { 'x-account': userId },
  });
  const challenge = await challengeRes.json();
  const sourceId = crypto.randomUUID();
  const pairRes = await rpage.request.post(`${base}/api/native/pair`, {
    headers: { 'x-forwarded-for': nextIp() },
    data: {
      protocolVersion: 2,
      challenge: challenge.challenge,
      sourceId,
      deviceName: 'Synthetic Review Companion',
      bodyMassOptIn: false,
    },
  });
  if (!pairRes.ok()) errors.push(`pair failed: ${pairRes.status()}`);
  const grant = await pairRes.json();
  const sampleKey = await rpage.evaluate(async (seed) => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed));
    return Array.from(new Uint8Array(bytes))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }, `sample:${sourceId}:capture`);
  const overlap = await rpage.request.post(`${base}/api/native/health-events`, {
    headers: { authorization: `Bearer ${grant.token}` },
    data: {
      protocolVersion: 2,
      event: {
        version: 2,
        operationId: crypto.randomUUID(),
        source: 'apple-health',
        sourceId,
        kind: 'walk',
        eventAt: new Date(nowMs - 2 * 60_000).toISOString(),
        sampleKey,
        payload: {
          endAt: new Date(nowMs + 4 * 60_000).toISOString(),
          distanceM: 1000,
        },
      },
    },
  });
  const overlapJson = await overlap.json();
  if (
    overlapJson?.receipt?.status !== 'review-required' ||
    overlapJson?.reviewDurablyStored !== true
  ) {
    errors.push(`overlap review not created: ${JSON.stringify(overlapJson).slice(0, 200)}`);
  }
  await rpage.goto(`${base}/more`);
  await rpage.getByTestId('more-review-count').filter({ hasText: '1' }).waitFor();
  await rpage.getByRole('link', { name: /Imports to review/ }).click();
  await rpage.waitForURL(/\/settings#health-reviews$/);
  const item = rpage.getByTestId('native-review-item');
  await item.waitFor({ timeout: 15_000 });
  await rpage.getByRole('heading', { name: /Imports to review/ }).evaluate((el) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - 84));
  });
  await rpage.waitForTimeout(100);
  await shot(
    rpage,
    'native-review-390',
    {
      surface:
        'Settings: durable Apple Health overlap review with existing/incoming walk comparison and explicit owner actions (synthetic v2 event)',
      theme: 'light',
    },
    false,
  );
  await review.context.close();
}

// ================================================================ Account F
// Progress: exact machine chart/table across two local dates + walking by
// date, plus a synthetic legacy row restored through the real backup API to
// show the separate unknown-identity bucket.
{
  const { context, page } = await newPage({ width: 390, height: 844 }, { clock: TUE });
  await signup(page, 'capture-progress');
  await startFromTrain(page);
  await logSet(page, 50, 10);
  await readyEarly(page);
  await finishEarly(page);

  await page.clock.setSystemTime(THU);
  await startFromTrain(page);
  await page.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
  await logSet(page, 55, 8);
  await readyEarly(page);
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Go to Chest press/ })
    .click();
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await logSet(page, 40, 12);
  await readyEarly(page);
  await finishEarly(page);

  await gotoToday(page);
  await page.getByRole('button', { name: 'Log walk', exact: true }).click();
  const wd = page.getByRole('dialog');
  await wd.waitFor();
  await wd.getByLabel('Date').fill('2026-12-17');
  await wd.getByLabel('Miles').fill('1');
  await wd.getByLabel('Minutes').fill('20');
  await wd.getByRole('button', { name: 'Save walk', exact: true }).click();
  await wd.waitFor({ state: 'detached' });
  await page.getByText('1.00 / 1 mi today').first().waitFor({ timeout: 15_000 });

  const userId = await accountId(page);
  const dumpRes = await page.request.get(`${base}/api/backup`);
  const dump = await dumpRes.json();
  dump.exercises.push({
    name: 'Legacy leg press',
    muscleGroup: 'QUADS',
    category: 'ISOLATION',
    defaultRestSec: 90,
    notes: 'Synthetic legacy row without an exact machine key.',
    usesBodyweight: false,
    equipmentType: 'OTHER',
    isFavorite: false,
    machineKey: null,
  });
  const templateSet = dump.sessions[0].sets[0];
  dump.sessions.push({
    programName: null,
    workoutName: null,
    startedAt: '2026-12-10T18:00:00.000Z',
    finishedAt: '2026-12-10T18:20:00.000Z',
    notes: 'Synthetic legacy session for unknown-equipment capture.',
    gymName: null,
    freestyle: true,
    avgHr: null,
    maxHr: null,
    hrTrack: null,
    importKey: null,
    exercises: [],
    sets: [
      {
        ...templateSet,
        exerciseName: 'Legacy leg press',
        gymEquipmentName: null,
        equipmentNameSnapshot: null,
        equipmentLoadSnapshot: null,
        setNumber: 1,
        weight: 50 * 0.45359237,
        reps: 10,
        rir: null,
        durationSec: null,
        distanceM: null,
        completedAt: '2026-12-10T18:20:00.000Z',
        notes: null,
      },
    ],
  });
  const restore = await page.request.post(`${base}/api/backup`, {
    headers: { 'x-account': userId },
    data: { payload: dump, confirmReplace: true },
  });
  if (!restore.ok()) errors.push(`legacy backup restore failed: ${restore.status()}`);

  await page.goto(`${base}/progress`);
  await page.getByRole('heading', { name: 'Progress by machine' }).waitFor();
  const selector = page.getByRole('combobox', { name: 'Machine', exact: true });
  await selector.waitFor();
  await page.getByTestId('machine-progress-detail').waitFor();
  await page.getByRole('img', { name: /Recorded load on Leg press over time/ }).waitFor();
  const options = await selector.locator('option').allTextContents();
  console.log('PROGRESS_OPTIONS', JSON.stringify(options));
  await page.getByTestId('machine-progress-detail').evaluate((el) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - 150));
  });
  await page.waitForTimeout(100);
  await shot(page, 'progress-390', {
    surface:
      'Progress by exact machine: recorded-load point chart and exact table for Leg press across local dates, walking section below',
    theme: 'light',
  });
  const unknownIndex = options.findIndex((option) => option.includes('Unrecognized equipment'));
  if (unknownIndex < 0) errors.push('unknown progress option missing');
  else {
    await selector.selectOption({ index: unknownIndex });
    await page.getByTestId('machine-progress-detail').waitFor();
    await page.getByText(/Older sets without an exact machine identity stay separate/).waitFor();
    await page.getByTestId('machine-progress-detail').evaluate((el) => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, Math.max(0, top - 150));
    });
    await page.waitForTimeout(100);
    await shot(page, 'progress-unknown-390', {
      surface:
        'Progress: legacy synthetic set without an exact machine key held in the separate Unrecognized equipment bucket (never a load suggestion)',
      theme: 'light',
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${base}/progress`);
  await page.getByTestId('machine-progress-detail').waitFor();
  await page.getByRole('img', { name: /Recorded load on Leg press over time/ }).waitFor();
  await shot(page, 'progress-1440', {
    surface: 'Progress desktop: exact-machine selector, chart/table and walking by local date',
    theme: 'light',
  });
  await context.close();
}

// ============================================================== Account G
// Desktop Today (fresh synthetic account, Monday).
{
  const { context, page } = await newPage({ width: 1440, height: 900 });
  await signup(page, 'capture-desktop');
  await shot(
    page,
    'today-1440',
    { surface: 'Today desktop with named rail and compact day agenda', theme: 'light' },
    false,
  );
  await context.close();
}

await browser.close();

// Sync the chosen product-site copies from this exact capture set.
const siteFiles = [
  'today-390.png',
  'pin-suggestion-390.png',
  'station-first-visit-390.png',
  'station-alternative-390.png',
  'rest-390.png',
  'walk-pending-390.png',
  'recovery-390.png',
  'progress-390.png',
  'station-dark-390.png',
  'zoom-200-320.png',
  'keyboard-focus-390.png',
  'zoom-200-station-320.png',
];
for (const file of siteFiles) {
  const src = path.join(out, file);
  if (!fs.existsSync(src)) {
    errors.push(`site screenshot missing: ${file}`);
    continue;
  }
  fs.copyFileSync(src, path.join(siteOut, file));
}

const manifest = {
  buildSha: sha,
  capturedAt: new Date().toISOString(),
  appUrl: base,
  engine: `Chromium ${browserVersion} (Playwright)`,
  fixture:
    'Fresh synthetic accounts on a disposable PostgreSQL database (clock pinned to synthetic past local dates in America/Los_Angeles); synthetic 503/400/aborted responses for pending/recovery states; synthetic legacy backup row restored through the real backup API for the unknown-equipment bucket; synthetic native protocol v2 pairing/overlap event; pairing code/QR sanitized in the DOM to TEST-ONLY placeholders; no real person, gym, photo, account or health data.',
  notes:
    'Phase 4 production-build viewport captures of the signed-in app. Standalone walkthrough screenshots remain under repnotch/showcase/. The native iOS simulator connected capture is produced separately with xcrun simctl. Watch runtime captures are not included because no watchOS simulator runtime was installed; the watch target was compiled against the Simulator SDK only.',
  shots,
};
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
if (errors.length > 0) {
  console.error('CAPTURE_ERRORS', JSON.stringify(errors, null, 2));
  process.exitCode = 1;
}
console.log(
  `Captured ${shots.length} production screenshots to ${out} (site copies: ${siteFiles.length}); build ${sha}`,
);
