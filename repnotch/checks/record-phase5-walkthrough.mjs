// Records the Phase 5 production walkthrough (synthetic account, disposable
// server). Raw WebM + timeline are written to OUT_DIR; final H.264/SRT encoding
// is a local post-production step documented in testing.md.
// Usage: APP_URL=http://localhost:3033 OUT_DIR=<temp> node repnotch/checks/record-phase5-walkthrough.mjs
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3033').replace(/\/$/, '');
const out = path.resolve(process.env.OUT_DIR ?? '/private/var/folders/xl/j1hcyysn48j84hlbwf0f9dwh0000gn/T/opencode/p5-video-raw');
fs.mkdirSync(path.join(out, 'raw'), { recursive: true });
const PREP_DAY = new Date('2026-12-14T18:00:00.000Z');
const RECORD_DAY = new Date('2026-12-21T18:00:00.000Z');
const browser = await chromium.launch();
let ipSeed = 0;
const nextIp = () => `10.251.${++ipSeed}.${10 + Math.floor(Math.random() * 200)}`;
const options = (extra = {}) => ({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: 'en-US',
  timezoneId: 'America/Los_Angeles',
  serviceWorkers: 'allow',
  extraHTTPHeaders: { 'x-forwarded-for': nextIp() },
  ...extra,
});

async function signup(page, prefix) {
  await page.goto(`${base}/signup`);
  await page.getByLabel('Name').fill('Synthetic Demo');
  await page.getByLabel('Email').fill(`${prefix}-${Date.now()}@capture.invalid`);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor({ timeout: 20_000 });
  await page.waitForFunction(() => Boolean(localStorage.getItem('gymcoach-signed-in-account')));
}

async function saveMachine(page, { alias = 'Near window', seat = '4', pins = '50, 55, 60' } = {}) {
  const choose = page.getByRole('button', { name: 'Choose machine', exact: true });
  if ((await choose.count()) > 0) await choose.first().click();
  else await page.getByRole('button', { name: 'Details', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await dialog.getByLabel('Alias (optional)').fill(alias);
  await dialog.getByLabel('Seat position').fill(seat);
  const radio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
  if (!(await radio.isChecked())) await radio.check();
  await dialog.getByLabel(/Available pin weights/).fill(pins);
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/machines/setup') && r.status() === 200, { timeout: 20_000 });
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await saved;
  await dialog.waitFor({ state: 'detached' });
}

async function logSet(page, lb, reps, effort = 'easy') {
  await page.getByLabel('Load (lb)', { exact: true }).fill(String(lb));
  await page.getByLabel('Reps', { exact: true }).fill(String(reps));
  await page.getByLabel('Effort (optional)').selectOption(effort);
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
  await page.getByTestId('rest-panel').waitFor({ timeout: 15_000 });
}

async function readyEarly(page) {
  if ((await page.getByTestId('rest-panel').count()) === 0) return;
  await page.getByRole('button', { name: /End rest early/ }).click();
  await page.getByTestId('rest-panel').waitFor({ state: 'detached' });
  await page.locator('#station-heading').waitFor();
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

// 1. Prepare one exact prior result at Riverside with a synthetic account.
const prep = await browser.newContext(options());
const prepPage = await prep.newPage();
prepPage.setDefaultTimeout(25_000);
await prepPage.clock.install({ time: PREP_DAY });
await signup(prepPage, 'p5-video-prep');
const prepUserId = await prepPage.evaluate(() => localStorage.getItem('gymcoach-signed-in-account'));
const gyms = await api(prepPage, prepUserId, 'GET', '/api/gyms');
const myGymId = gyms.activeGymId;
const riverside = await api(prepPage, prepUserId, 'POST', '/api/gyms', { name: 'Riverside', makeActive: false });
await prepPage.reload();
await prepPage.getByRole('combobox', { name: 'Gym', exact: true }).selectOption(riverside.id);
await prepPage.waitForFunction(() => document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'Riverside');
await prepPage.goto(`${base}/machines`);
await prepPage.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
await prepPage.locator('#station-heading').waitFor();
await saveMachine(prepPage);
await logSet(prepPage, 50, 12, 'easy');
await readyEarly(prepPage);
await logSet(prepPage, 50, 12, 'easy');
await prepPage.getByRole('button', { name: 'Plan', exact: true }).click();
await prepPage.getByRole('dialog').getByRole('button', { name: 'Finish early' }).click();
await prepPage.getByRole('alertdialog').getByRole('button', { name: 'Save partial workout' }).click();
await prepPage.getByText('Workout saved to history.').waitFor({ timeout: 25_000 });
await prepPage.waitForURL(`${base}/`);
const storage = await prep.storageState();
await prep.close();

// 2. Recorded context.
const rawDir = path.join(out, 'raw');
const context = await browser.newContext(options({ storageState: storage, recordVideo: { dir: rawDir, size: { width: 390, height: 844 } } }));
const page = await context.newPage();
page.setDefaultTimeout(25_000);
await page.clock.install({ time: RECORD_DAY });
const timeline = [];
let t0 = 0;
const mark = (text, hold = 3400) => {
  timeline.push({ at: Number(((Date.now() - t0) / 1000).toFixed(2)), text });
  console.log(`${((Date.now() - t0) / 1000).toFixed(2)}s ${text}`);
  return page.waitForTimeout(hold);
};

try {
  await page.goto(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor({ timeout: 20_000 });
  t0 = Date.now();
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' });
  await mark('Today with two synthetic gyms: Riverside is selected for the next workout; one Log walk entry.', 4200);

  await page.goto(`${base}/machines`);
  await page.getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByText('Near window').first().waitFor();
  await page.getByText('Riverside · Setup').waitFor();
  await mark('Riverside · Near window: exact equipment ID prefilled 55 lb as the next real pin.', 5600);

  await logSet(page, 55, 11, 'easy');
  await page.getByTestId('rest-panel').waitFor();
  await mark('Focused rest: absolute timer and Up next; no set is auto-logged.', 5000);
  await readyEarly(page);

  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const plan = page.getByRole('dialog');
  await plan.waitFor();
  await page.waitForTimeout(1400);
  await plan.getByRole('button', { name: /Go to Chest press, 0 \/ 2, To do/ }).click();
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await page.getByText('Unidentified machine — blank load').waitFor();
  await mark('Unfamiliar Chest press: explicit unidentified machine, blank load, no pin guess; Choose machine or use without identifying.', 5800);

  await page.getByRole('link', { name: 'Exit', exact: true }).click();
  await page.waitForURL(`${base}/`);
  await page.getByRole('button', { name: 'Log walk', exact: true }).first().click();
  const walk = page.getByRole('dialog');
  await walk.waitFor();
  await page.getByRole('button', { name: 'Use 1 mi preset', exact: true }).click();
  await page.waitForTimeout(1200);
  await walk.getByLabel('Miles').fill('0.5');
  await walk.getByLabel('Minutes').fill('10');
  await mark('Log walk starts blank, offers an explicit 1 mi preset, and commits locally before closing.', 4000);

  // Lost response on walk: server commits, client keeps immutable queued op.
  let held = 0;
  await page.route('**/api/machines', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    let body = null;
    try { body = JSON.parse(route.request().postData() ?? 'null'); } catch { body = null; }
    if (body?.kind === 'walk') {
      held += 1;
      await route.fetch();
      await route.abort('failed');
      return;
    }
    return route.continue();
  });
  await walk.getByRole('button', { name: 'Save walk', exact: true }).click();
  await walk.waitFor({ state: 'detached' });
  await page.getByText('0.50 mi waiting to sync').waitFor({ timeout: 15_000 });
  await mark('Simulated lost response: the 0.50 mi walk stays pending on this device, not counted as confirmed.', 4600);

  await page.getByRole('button', { name: 'Open sync details' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.waitFor();
  await page.waitForTimeout(1000);
  await sheet.getByRole('button', { name: 'Check save status' }).click();
  await sheet.getByText('Everything is saved on the server.').waitFor({ timeout: 15_000 });
  await mark('Owner receipt check finds the exact committed walk; nothing is duplicated.', 5000);
  await page.getByRole('button', { name: 'Close' }).click();
  await sheet.waitFor({ state: 'detached' });
  await page.unroute('**/api/machines');
  await page.waitForTimeout(600);
  await page.getByText('0.50 / 1 mi today').first().waitFor();

  await page.goto(`${base}/history`);
  await page.getByRole('heading', { name: 'History', level: 1 }).waitFor();
  const link = page.locator('a[href^="/history/"]').first();
  await link.waitFor();
  await link.click();
  await page.locator('h2').first().waitFor();
  await mark('History keeps the exact saved session and physical machine; the draft remains available on Today.', 4600);

  const totalSeconds = (Date.now() - t0) / 1000;
  const video = page.video();
  await page.close();
  const videoPath = await video.path();
  await context.close();
  await browser.close();
  fs.copyFileSync(videoPath, path.join(out, 'walkthrough-raw.webm'));
  fs.writeFileSync(path.join(out, 'timeline.json'), JSON.stringify({ base, totalSeconds, marks: timeline }, null, 2) + '\n');
  console.log(`RAW_VIDEO ${path.join(out, 'walkthrough-raw.webm')} (${totalSeconds.toFixed(1)}s)`);
} finally {
  await browser.close().catch(() => {});
}
// diagnostics for unused helper variables (kept for readable setup)
void myGymId;
