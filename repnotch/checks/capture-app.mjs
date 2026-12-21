// Capture production screenshots from the integrated Repnotch app.
//
// Run against a disposable PostgreSQL-backed production build (never a live
// server with real data):
//   APP_URL=http://localhost:3032 node repnotch/checks/capture-app.mjs
//
// Creates fresh synthetic accounts, freezes animation/transitions, waits for
// fonts and committed UI, and writes docs/repnotch/screenshots/ plus a
// manifest with the build SHA, viewport, theme and browser engine.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3032').replace(/\/$/, '');
const out = path.resolve(process.env.OUT_DIR ?? 'docs/repnotch/screenshots');
const sha =
  process.env.BUILD_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
fs.mkdirSync(out, { recursive: true });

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
    // The synthetic 503/400 outage responses below are expected to log a
    // browser resource error; anything else is a real failure.
    if (
      message.type() === 'error' &&
      !/Failed to load resource: the server responded with a status of (503|400)/.test(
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
  await page.waitForTimeout(200);
}

async function shot(page, file, meta) {
  await ready(page);
  await page.screenshot({ path: path.join(out, `${file}.png`), animations: 'disabled' });
  shots.push({
    file: `${file}.png`,
    viewport: `${page.viewportSize().width}x${page.viewportSize().height}`,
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

async function saveSetup(page, seat, pins) {
  const details = page.locator('details', { hasText: 'Machine photo and settings' }).first();
  const open = await details.evaluate((el) => el.open);
  if (!open) await details.locator('summary').click();
  await page.getByLabel('Seat position').fill(seat);
  await page.locator('input[name="stackPinsLb"]').fill(pins);
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/machines/setup') &&
      response.request().method() === 'POST' &&
      response.status() === 200,
    { timeout: 20_000 },
  );
  await page.getByRole('button', { name: 'Save setup' }).click();
  await saved;
  await page.getByText('Setup saved.').first().waitFor({ timeout: 20_000 });
  return details;
}

async function closeSetup(details) {
  if (await details.evaluate((el) => el.open)) await details.locator('summary').click();
}

async function skipRest(page) {
  const skip = page.getByRole('button', { name: 'Skip', exact: true });
  if ((await skip.count()) > 0) await skip.click();
}

async function logSet(page, lb, reps, easy) {
  await page.getByLabel('Weight (lb)').fill(String(lb));
  await page.getByLabel('Reps · aim for 10 to 12').fill(String(reps));
  const easyBox = page.getByLabel('I had at least 2 reps left');
  if (easy) await easyBox.check();
  else await easyBox.uncheck();
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
}

async function finishEarly(page) {
  await page.getByRole('button', { name: 'Finish early' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Save partial workout' }).click();
  await page.getByText('Workout saved to history.').waitFor({ timeout: 20_000 });
}

// Mobile portrait flow.
{
  const { context, page } = await newPage({ width: 390, height: 844 });
  await signup(page, 'capture-mobile');
  await page
    .getByRole('link', { name: /Start with machines|Open today’s walk/ })
    .first()
    .waitFor();
  await shot(page, 'today-390', { surface: 'Today', theme: 'light' });

  await page.goto(`${base}/machines`);
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
  await page.locator('#station-heading').waitFor();
  const details = await saveSetup(page, '4', '50, 55, 60');
  // First-set setup: the setup form with private photo controls and real pins.
  await details.scrollIntoViewIfNeeded();
  await shot(page, 'first-set-setup-390', { surface: 'Station setup', theme: 'light' });
  await closeSetup(details);

  // Dark theme on the station card before the first set.
  await page.getByRole('button', { name: /Switch to dark mode/ }).click();
  await page.locator('#station-heading').evaluate((el) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - 140));
  });
  await shot(page, 'station-dark-390', { surface: 'Station', theme: 'dark' });
  await page.getByRole('button', { name: /Switch to light mode/ }).click();

  // Two qualifying sets create a real next-pin suggestion for the next visit.
  await logSet(page, 50, 12, true);
  await page.getByRole('timer').waitFor();
  await skipRest(page);
  await logSet(page, 50, 12, true);
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await skipRest(page);
  await finishEarly(page);

  await page.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
  await page.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
  await page.getByText(/Try 55 lb/).waitFor();
  await page.locator('#station-heading').evaluate((el) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - 140));
  });
  await shot(page, 'pin-suggestion-390', { surface: 'Next pin suggestion', theme: 'light' });

  await page.getByRole('button', { name: 'Do later' }).click();
  await page.getByText(/Leg press moved to the end/).waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'deferred-390', { surface: 'Deferred station', theme: 'light' });

  // Pending sync: the walk POST fails with a retryable 503 while online.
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
    .getByRole('status')
    .filter({ hasText: /1 item waiting to sync/ })
    .waitFor({
      timeout: 20_000,
    });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'pending-sync-390', { surface: 'Pending sync', theme: 'light' });

  // Recovery: a permanent refusal shows the error and a manual retry.
  walkMode = '400';
  await walk.getByLabel('Miles').fill('0.5');
  await walk.getByLabel('Minutes').fill('10');
  await walk.getByRole('button', { name: 'Add walk' }).click();
  await page.getByText('Could not save: Synthetic refused payload').waitFor({ timeout: 20_000 });
  await page.getByText('Could not save: Synthetic refused payload').scrollIntoViewIfNeeded();
  await shot(page, 'recovery-390', { surface: 'Retry recovery', theme: 'light' });

  // Reconnect: Retry save flushes both walks and the queued state clears.
  walkMode = 'ok';
  await page.unroute('**/api/machines');
  await page.getByRole('button', { name: 'Retry save' }).first().click();
  await page.getByText('1.00 / 1 mile today').waitFor({ timeout: 25_000 });
  await page
    .getByRole('status')
    .filter({ hasText: /item waiting to sync/ })
    .waitFor({ state: 'detached' });

  // Rest timer between sets, with the upcoming setup.
  await page.locator('#station-heading').scrollIntoViewIfNeeded();
  await logSet(page, 40, 12, false);
  await page.getByRole('timer').waitFor();
  await page.locator('section[aria-labelledby="rest-heading"]').evaluate((el) => {
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - 72));
  });
  await shot(page, 'rest-390', { surface: 'Rest timer', theme: 'light' });
  await skipRest(page);

  await finishEarly(page);
  await page.locator('#loads-heading').scrollIntoViewIfNeeded();
  await shot(page, 'progress-390', {
    surface: 'Weekly progress and machine loads',
    theme: 'light',
  });
  await context.close();
}

// Desktop Today.
{
  const { context, page } = await newPage({ width: 1440, height: 900 });
  await signup(page, 'capture-desktop');
  await page
    .getByRole('link', { name: /Start with machines|Open today’s walk/ })
    .first()
    .waitFor();
  await shot(page, 'today-1440', { surface: 'Today', theme: 'light' });
  await context.close();
}

await browser.close();

const manifest = {
  buildSha: sha,
  capturedAt: new Date().toISOString(),
  appUrl: base,
  engine: `Chromium ${browserVersion} (Playwright)`,
  fixture:
    'Fresh synthetic accounts on a disposable PostgreSQL database; synthetic 16x16 PNG test upload; no real person, gym, photo or health data.',
  notes:
    'Production build screenshots of the signed-in app. These are not the standalone walkthrough. WebKit emulation and physical iPhone testing are tracked separately.',
  shots,
};
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
if (errors.length > 0) {
  console.error('PAGE_ERRORS', JSON.stringify(errors, null, 2));
  process.exitCode = 1;
}
console.log(`Captured ${shots.length} production screenshots to ${out}`);
