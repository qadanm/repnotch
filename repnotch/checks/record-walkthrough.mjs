// Records a real Phase 4 production walkthrough at phone size for the product
// site / release evidence. It runs against a disposable production server and
// a fresh synthetic account; no real data, secrets or personal details appear.
//
// Usage:
//   APP_URL=http://localhost:3033 OUT_DIR=/tmp/repnotch-video \
//     node repnotch/checks/record-walkthrough.mjs
//
// The output is a raw WebM plus timeline.json; post-production (title/end
// cards, captions, H.264) is done separately with ffmpeg/ImageMagick.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3033').replace(/\/$/, '');
const out = path.resolve(
  process.env.OUT_DIR ??
    '/private/var/folders/xl/j1hcyysn48j84hlbwf0f9dwh0000gn/T/opencode/p4-video-raw',
);
fs.mkdirSync(out, { recursive: true });
const PREP_DAY = new Date('2026-12-14T18:00:00.000Z'); // Mon Dec 14, 10:00 PST
const RECORD_DAY = new Date('2026-12-21T18:00:00.000Z'); // Mon Dec 21, 10:00 PST

const browser = await chromium.launch();
let ipSeed = 0;
const nextIp = () => `10.249.${++ipSeed}.${10 + Math.floor(Math.random() * 200)}`;

async function contextOptions(extra = {}) {
  return {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
    serviceWorkers: 'allow',
    extraHTTPHeaders: { 'x-forwarded-for': nextIp() },
    ...extra,
  };
}

async function signup(page, prefix) {
  await page.goto(`${base}/signup`);
  await page.getByLabel('Name').fill('Synthetic Demo');
  await page.getByLabel('Email').fill(`${prefix}-${Date.now()}@capture.invalid`);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor({ timeout: 20_000 });
}

async function logSet(page, lb, reps, effort) {
  await page.getByLabel('Load (lb)', { exact: true }).fill(String(lb));
  await page.getByLabel('Reps', { exact: true }).fill(String(reps));
  await page.getByLabel('Effort (optional)').selectOption(effort);
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
  await page.getByTestId('rest-panel').waitFor({ timeout: 15_000 });
}

async function readyEarly(page) {
  await page.getByRole('button', { name: /End rest early/ }).click();
  await page.getByTestId('rest-panel').waitFor({ state: 'detached' });
  await page.locator('#station-heading').waitFor();
}

// 1. Prepare history on the previous Monday so Today starts fresh while the
//    exact machine has a real prior result for the next-pin suggestion.
const prep = await browser.newContext(await contextOptions());
const prepPage = await prep.newPage();
prepPage.setDefaultTimeout(25_000);
await prepPage.clock.install({ time: PREP_DAY });
await signup(prepPage, 'video-prep');
await prepPage.getByRole('button', { name: 'Start workout', exact: true }).click();
await prepPage.locator('#station-heading').waitFor();
await prepPage.getByRole('button', { name: 'Details', exact: true }).click();
const dialog = prepPage.getByRole('dialog');
await dialog.getByLabel('Seat position').fill('4');
const pinsRadio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
if (!(await pinsRadio.isChecked())) await pinsRadio.check();
await dialog.getByLabel(/Available pin weights/).fill('50, 55, 60');
const saved = prepPage.waitForResponse(
  (r) => r.url().endsWith('/api/machines/setup') && r.request().method() === 'POST',
  { timeout: 20_000 },
);
await dialog.getByRole('button', { name: 'Save details' }).click();
await saved;
await dialog.waitFor({ state: 'detached' });
await logSet(prepPage, 50, 12, 'easy');
await readyEarly(prepPage);
await logSet(prepPage, 50, 12, 'easy');
await readyEarly(prepPage);
await prepPage.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
await prepPage.getByRole('button', { name: 'Finish early', exact: true }).click();
await prepPage
  .getByRole('alertdialog')
  .getByRole('button', { name: 'Save partial workout' })
  .click();
await prepPage.getByText('Workout saved to history.').waitFor({ timeout: 25_000 });
const storage = await prep.storageState();
await prep.close();

// 2. Recorded context.
const rawVideoDir = path.join(out, 'raw');
fs.mkdirSync(rawVideoDir, { recursive: true });
const context = await browser.newContext(
  await contextOptions({
    storageState: storage,
    recordVideo: { dir: rawVideoDir, size: { width: 390, height: 844 } },
  }),
);
const page = await context.newPage();
page.setDefaultTimeout(25_000);
await page.clock.install({ time: RECORD_DAY });
const timeline = [];
let t0 = 0;
const mark = (label) => {
  const at = (Date.now() - t0) / 1000;
  timeline.push({ at: Number(at.toFixed(2)), label });
  console.log(`${at.toFixed(2).padStart(6)}s  ${label}`);
};
const pause = (ms) => page.waitForTimeout(ms);

await page.goto(`${base}/`);
await page.getByTestId('today-week-summary').waitFor({ timeout: 20_000 });
t0 = Date.now();
mark('Today: Full body machine day and daily walk goal (synthetic Monday)');
await page.addStyleTag({
  content:
    '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}',
});
await pause(2600);

await page.getByRole('button', { name: 'Start workout', exact: true }).click();
await page.locator('#station-heading').waitFor();
await page.getByText(/Try 55 lb/).waitFor();
mark('Known Leg press: last session 50 lb × 12, real 55 lb next pin');
await pause(4600);

await page.getByRole('button', { name: /Log set 1 of 2/ }).click();
await page.getByTestId('rest-panel').waitFor();
mark('Focused rest: absolute timer, +30s, Ready early');
await pause(4500);
await readyEarly(page);
await pause(900);

await page.getByRole('button', { name: 'Do later' }).click();
await page.getByText(/moved to the end/).waitFor();
mark('Defer Leg press; the next machine is active');
await pause(1700);
await page.getByRole('button', { name: 'Undo', exact: true }).click();
await page.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
mark('Undo returns to Leg press with the logged set intact');
await pause(1200);

await page.getByRole('button', { name: /Recorded sets \(1\)/ }).click();
const recorded = page.getByRole('dialog');
await recorded.waitFor();
await recorded.getByRole('button', { name: /^Edit Set 1 Leg press/ }).click();
await recorded.getByRole('heading', { name: 'Edit set 1' }).waitFor();
await pause(900);
await recorded.getByLabel('Load (lb)').fill('56');
await recorded.getByLabel('Reps', { exact: true }).fill('11');
await recorded.getByLabel('Effort (optional)').selectOption('hard');
mark('Correct the earlier set (load, reps, effort) while rest/current state stay put');
await pause(1400);
await recorded.getByRole('button', { name: 'Save set' }).click();
await recorded.getByText('Set corrected on this device.').waitFor();
mark('Set corrected on this device');
await pause(1600);
await page.keyboard.press('Escape');
await recorded.waitFor({ state: 'detached' });
await pause(500);

// 3. Lost response on finish -> pending state; reload; receipt check.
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
await page.getByRole('alertdialog').waitFor();
await pause(900);
await page.getByRole('alertdialog').getByRole('button', { name: 'Save partial workout' }).click();
await page.getByRole('alertdialog').waitFor({ state: 'detached' });
await page
  .getByTestId('sync-status')
  .filter({ hasText: /waiting to sync/ })
  .waitFor({ timeout: 15_000 });
mark('Simulated lost response: finish stays pending on this device, never shown as saved');
await pause(2200);

await page.getByRole('link', { name: 'Exit', exact: true }).click();
await page.waitForURL(`${base}/`);
await page.getByRole('heading', { name: 'Workout saved on this device' }).waitFor();
mark('Today: pending finish with Review sync; no second Start offered');
await pause(2200);
await page.reload();
await page.getByRole('heading', { name: 'Workout saved on this device' }).waitFor();
mark('After reload the pending finish is still recoverable');
await pause(1800);

await page.getByRole('button', { name: 'Review sync', exact: true }).first().click();
const sheet = page.getByRole('dialog');
await sheet.waitFor();
await pause(900);
await sheet.getByRole('button', { name: 'Check save status' }).click();
await sheet.getByText('Everything is saved on the server.').waitFor({ timeout: 15_000 });
await sheet.locator('details summary').click();
await sheet.getByRole('link', { name: 'Review or correct saved session' }).waitFor();
mark('Owner receipt check finds the exact committed session; recovery controls stay visible');
await pause(2500);
await page.getByRole('button', { name: 'Close' }).click();
await sheet.waitFor({ state: 'detached' });
await page.goto(`${base}/`);
await page.reload();
await page.getByRole('heading', { name: 'Partial workout recorded' }).waitFor();
mark('Today: receipt confirmed, partial session saved to the account');
await pause(2000);

// 4. Independent walk from Today.
await page.getByRole('button', { name: 'Log walk', exact: true }).click();
const walk = page.getByRole('dialog');
await walk.waitFor();
await pause(700);
await walk.getByLabel('Miles').fill('0.5');
await walk.getByLabel('Minutes').fill('10');
mark('Log a walk from Today on a lifting day');
await pause(1000);
await walk.getByRole('button', { name: 'Save walk', exact: true }).click();
await walk.waitFor({ state: 'detached' });
await page.getByText('0.50 / 1 mi today').first().waitFor({ timeout: 15_000 });
mark('Walk saved: 0.50 / 1 mi today, separate from the lifting log');
await pause(2600);

const video = page.video();
const totalSeconds = (Date.now() - t0) / 1000;
await page.close();
const videoPath = await video.path();
await context.close();
await browser.close();

const dest = path.join(out, 'walkthrough-raw.webm');
fs.copyFileSync(videoPath, dest);
fs.writeFileSync(
  path.join(out, 'timeline.json'),
  JSON.stringify({ base, raw: dest, totalSeconds, events: timeline }, null, 2) + '\n',
);
console.log(`RAW_VIDEO ${dest} (${totalSeconds.toFixed(1)}s interaction)`);
