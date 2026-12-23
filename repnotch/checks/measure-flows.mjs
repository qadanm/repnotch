// Count real user taps for the core Phase 7 gym-floor flows in the production
// UI. Every counted action is a real pointer click on a rendered control,
// measured with a capture-phase click listener in the page. Typing/filling is
// an input change, not a tap; setup/onboarding taps are not included.
//
// Usage: APP_URL=http://localhost:3033 BUILD_LABEL=... \
//   node repnotch/checks/measure-flows.mjs
import crypto from 'node:crypto';
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3033').replace(/\/$/, '');
const label = process.env.BUILD_LABEL ?? base;
const browser = await chromium.launch();

async function freshPage(prefix) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
  });
  await context.setExtraHTTPHeaders({
    'x-forwarded-for': `10.${230 + Math.floor(Math.random() * 20)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`,
  });
  await context.addInitScript(() => {
    window.__phase7Taps = 0;
    document.addEventListener(
      'click',
      (event) => {
        if (event.isTrusted) window.__phase7Taps += 1;
      },
      true,
    );
  });
  const page = await context.newPage();
  // Deterministic Monday (default machine day) in the recent past so Today
  // starts on the planned machine day while timestamps stay valid.
  await page.clock.install({ time: new Date(2026, 11, 21, 10, 0, 0) });
  await page.goto(`${base}/signup`);
  await page.getByLabel('Name').fill('Tap Measure');
  await page
    .getByLabel('Email')
    .fill(
      `measure-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@capture.invalid`,
    );
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor();
  return { context, page };
}

const taps = (page) => page.evaluate(() => window.__phase7Taps ?? 0);
async function delta(page, action) {
  const before = await taps(page);
  await action();
  return (await taps(page)) - before;
}

async function api(page, userId, method, url, data) {
  const res = await page.request.fetch(`${base}${url}`, {
    method,
    headers: { 'x-account': userId, 'content-type': 'application/json' },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!res.ok()) throw new Error(`${method} ${url} -> ${res.status()}`);
  return res.json().catch(() => null);
}

async function startFromToday(page) {
  await page.getByRole('button', { name: /^Start (machine )?workout$/ }).click();
  await page.locator('#station-heading').waitFor();
}

async function startIdle(page) {
  await page
    .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
    .click();
  await page.locator('#station-heading').waitFor();
}

async function saveSetup(page, { alias = 'Near window', seat = '4', pins = '50, 55, 60' } = {}) {
  const choose = page.getByRole('button', { name: 'Choose machine', exact: true });
  if ((await choose.count()) > 0) await choose.first().click();
  else await page.getByRole('button', { name: 'Details', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await dialog.getByLabel('Seat position').fill(seat);
  const radio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
  if (!(await radio.isChecked())) await radio.check();
  await dialog.getByLabel(/Available pin weights/).fill(pins);
  await dialog.getByLabel('Alias (optional)').fill(alias);
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/machines/setup') && r.status() === 200,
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
  await page.locator('#station-heading').waitFor();
}

async function enterSet(page, lb, reps, effort = 'easy') {
  await page.getByLabel('Load (lb)', { exact: true }).fill(String(lb));
  await page.getByLabel('Reps', { exact: true }).fill(String(reps));
  await page.getByLabel('Effort (optional)').selectOption(effort);
}

async function logAndRest(page) {
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
  await page.getByTestId('rest-panel').waitFor();
}

// Account 1: Today start (1), prefilled log (1), resume (1).
{
  const { context, page } = await freshPage('a');
  const directTodayStartTaps = await delta(page, () => startFromToday(page));
  await saveSetup(page);
  await enterSet(page, 50, 12);
  await logAndRest(page);
  await skipRest(page);
  await enterSet(page, 50, 12);
  await logAndRest(page);
  await skipRest(page);
  await page.getByRole('button', { name: 'Finish early', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Save partial workout' }).click();
  await page.getByText('Workout saved to history.').waitFor({ timeout: 20_000 });
  // Reload Today so the server snapshot includes the just-confirmed session.
  await page.reload();
  await page.getByTestId('today-week-summary').waitFor();
  await page.getByRole('button', { name: 'Start another in Train', exact: true }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByText(/Try 55 lb/).first().waitFor();
  const prefilledLogTaps = await delta(page, () => logAndRest(page));
  await page.getByRole('link', { name: 'Exit', exact: true }).click();
  await page.waitForURL(`${base}/`);
  await page.getByRole('link', { name: 'Resume workout', exact: true }).waitFor();
  const resumeTaps = await delta(page, async () => {
    await page.getByRole('link', { name: 'Resume workout', exact: true }).click();
    await page.waitForURL(`${base}/machines`);
    await page.getByTestId('rest-panel').waitFor();
  });
  await context.close();

  // Account 2: exact machine selection from an active known station (2).
  const { context: c2, page: p2 } = await freshPage('b');
  await startFromToday(p2);
  await saveSetup(p2);
  const userId = await p2.evaluate(() => localStorage.getItem('gymcoach-signed-in-account'));
  const gyms = await api(p2, userId, 'GET', '/api/gyms');
  await api(p2, userId, 'POST', '/api/machines/setup', {
    version: 2,
    gymId: gyms.activeGymId,
    equipmentId: crypto.randomUUID(),
    station: 'leg-press',
    variant: 'standard',
    machineNumber: '2',
    alias: 'Near window',
    seat: '2',
    adjustments: '',
    stepLb: null,
    stackPinsLb: [45, 50, 55],
    generation: 1,
  });
  await p2.reload();
  await p2.locator('#station-heading').waitFor();
  await p2.getByRole('button', { name: 'Details', exact: true }).waitFor();
  const chooseKnownExactMachineTaps = await delta(p2, async () => {
    await p2.getByRole('button', { name: 'Details', exact: true }).click();
    const dialog = p2.getByRole('dialog');
    await dialog.getByRole('group', { name: 'Choose this exact machine' }).waitFor();
    await dialog.locator('fieldset button[aria-pressed]').nth(1).click();
    await dialog.waitFor({ state: 'detached' });
  });
  await c2.close();

  // Account 3: swap variant before the first set (1).
  const { context: c3, page: p3 } = await freshPage('c');
  await startFromToday(p3);
  const swapBeforeFirstSetTaps = await delta(p3, async () => {
    await p3.getByRole('button', { name: 'Swap to Horizontal leg press' }).click();
    await p3.locator('#station-heading').filter({ hasText: 'Horizontal leg press' }).waitFor();
  });
  await c3.close();

  // Account 4: Do later (1) then one-tap Undo (1).
  const { context: c4, page: p4 } = await freshPage('d');
  await startFromToday(p4);
  await enterSet(p4, 50, 10, 'unknown');
  await logAndRest(p4);
  await skipRest(p4);
  const deferTaps = await delta(p4, async () => {
    await p4.getByRole('button', { name: 'Do later', exact: true }).click();
    await p4.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  });
  const undoDeferTaps = await delta(p4, async () => {
    await p4.getByRole('button', { name: 'Undo', exact: true }).click();
    await p4.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
  });
  await c4.close();

  // Account 5: correct an earlier unsubmitted set by stable ID (3 + typing).
  const { context: c5, page: p5 } = await freshPage('e');
  await startFromToday(p5);
  await enterSet(p5, 50, 10, 'unknown');
  await logAndRest(p5);
  await skipRest(p5);
  const editEarlierSetTaps = await delta(p5, async () => {
    await p5.getByRole('button', { name: /Recorded sets \(1\)/ }).click();
    const sheet = p5.getByRole('dialog');
    await sheet.getByRole('button', { name: /^Edit / }).click();
    await sheet.getByLabel('Load (lb)').fill('45'); // input change, not a tap
    await sheet.getByLabel('Reps', { exact: true }).fill('11');
    await sheet.getByRole('button', { name: 'Save set' }).click();
    await sheet.getByText('Set corrected on this device.').waitFor();
  });
  await c5.close();

  // Account 6: optional cardio from Today Add -> choose -> Save (3 + input).
  const { context: c6, page: p6 } = await freshPage('f');
  const logCardioFromTodayTaps = await delta(p6, async () => {
    await p6.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
    const dialog = p6.getByRole('dialog');
    await dialog.getByRole('button', { name: /^Stationary bike/ }).click();
    await dialog.getByLabel('Duration (minutes)').fill('12'); // actual input, not a tap
    await dialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    await p6
      .getByRole('region', { name: 'Optional cardio' })
      .getByRole('listitem')
      .first()
      .waitFor({ timeout: 15_000 });
  });
  await c6.close();

  // Account 7: lost finish response -> pending Today -> owner receipt check (2).
  const { context: c7, page: p7 } = await freshPage('g');
  await startFromToday(p7);
  await enterSet(p7, 50, 10, 'unknown');
  await logAndRest(p7);
  await skipRest(p7);
  let liftPosts = 0;
  await p7.route('**/api/machines', async (route) => {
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
  await p7.getByRole('button', { name: 'Finish early', exact: true }).click();
  await p7.getByRole('alertdialog').getByRole('button', { name: 'Save partial workout' }).click();
  await p7
    .getByTestId('sync-status')
    .filter({ hasText: /waiting to sync/ })
    .waitFor({ timeout: 15_000 });
  await p7.waitForTimeout(700);
  if (!p7.url().endsWith('/')) {
    await p7
      .getByRole('link', { name: 'Exit', exact: true })
      .click({ timeout: 5_000 })
      .catch(() => {});
    await p7.waitForURL(`${base}/`, { timeout: 10_000 }).catch(() => {});
  }
  await p7.getByRole('heading', { name: 'Workout saved on this device' }).waitFor();
  await p7.reload();
  await p7.getByRole('heading', { name: 'Workout saved on this device' }).waitFor();
  const pendingSecondStartButtons = await p7
    .getByRole('button', { name: 'Start workout', exact: true })
    .count();
  const receiptCheckFromPendingTaps = await delta(p7, async () => {
    await p7.getByRole('button', { name: 'Review sync', exact: true }).first().click();
    const syncSheet = p7.getByRole('dialog');
    await syncSheet.getByRole('button', { name: 'Check save status' }).click();
    await syncSheet.getByText('Everything is saved on the server.').waitFor({ timeout: 15_000 });
  });
  await p7.getByRole('button', { name: 'Close' }).click();
  await p7.goto(`${base}/`);
  await p7.getByRole('heading', { name: 'Partial workout recorded' }).waitFor();
  await c7.close();

  await browser.close();
  console.log(
    JSON.stringify(
      {
        build: label,
        viewport: '390x844',
        directTodayStartTaps,
        prefilledLogTaps,
        resumeTaps,
        chooseKnownExactMachineTaps,
        swapBeforeFirstSetTaps,
        deferTaps,
        undoDeferTaps,
        editEarlierSetTaps,
        logCardioFromTodayTaps,
        receiptCheckFromPendingTaps,
        pendingSecondStartButtons,
        note: 'Measured as trusted pointer clicks from a capture listener, not inferred. editEarlierSet: Recorded sets -> Edit -> Save set (3 taps) plus typing. logCardioFromToday: Add cardio -> choose activity -> Save cardio (3 taps) plus actual duration. receiptCheckFromPending: Review sync -> Check save status (2 taps), details expand optional. Pending finish survived reload with no Start workout button. Setup/onboarding taps are excluded from per-flow counts.',
      },
      null,
      2,
    ),
  );
}
