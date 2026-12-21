// Count real user taps for the core Machine Day flows with the same script on
// the Phase 1 baseline build and the Repnotch build. No source inspection or
// synthetic timing: every action is a Playwright click on a real control.
//
// Usage: APP_URL=http://localhost:3032 node repnotch/checks/measure-flows.mjs
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3032').replace(/\/$/, '');
const label = process.env.BUILD_LABEL ?? base;
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  locale: 'en-US',
  timezoneId: 'America/Los_Angeles',
});
await context.setExtraHTTPHeaders({
  'x-forwarded-for': `10.${230 + Math.floor(Math.random() * 20)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`,
});
const page = await context.newPage();
let taps = 0;
async function click(locator) {
  taps += 1;
  await locator.click();
}
async function signup() {
  await page.goto(`${base}/signup`);
  await page.getByLabel('Name').fill('Tap Measure');
  await page
    .getByLabel('Email')
    .fill(`measure-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@capture.invalid`);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`${base}/`);
}
async function skipRest() {
  const skip = page.getByRole('button', { name: 'Skip', exact: true });
  if ((await skip.count()) > 0) await skip.click();
}
async function fillAndLog(lb, reps, easy) {
  await page.getByLabel('Weight (lb)').fill(String(lb));
  await page.getByLabel('Reps · aim for 10 to 12').fill(String(reps));
  const box = page.getByLabel('I had at least 2 reps left');
  if (easy) await box.check();
  else await box.uncheck();
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
}
async function finishEarly() {
  await page.getByRole('button', { name: 'Finish early' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Save partial workout' }).click();
  await page.getByText('Workout saved to history.').waitFor({ timeout: 20_000 });
}

await signup();
// Reach Machines from Today (not counted in the per-flow tap numbers).
await click(page.getByRole('link', { name: /Machine day|Start with machines/ }).first());
await page.getByRole('heading', { level: 1 }).waitFor();
await page.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
await page.locator('#station-heading').waitFor();

// Create a real setup + two qualifying sets on the first physical machine.
const details = page.locator('details', { hasText: 'Machine photo and settings' }).first();
if (!(await details.evaluate((el) => el.open))) await details.locator('summary').click();
await page.getByLabel('Seat position').fill('4');
await page.locator('input[name="stackPinsLb"]').fill('50, 55, 60');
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
if (await details.evaluate((el) => el.open)) await details.locator('summary').click();
await fillAndLog(50, 12, true);
await page.getByRole('timer').waitFor();
await skipRest();
await fillAndLog(50, 12, true);
await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
await skipRest();
await finishEarly();

// Measure: a returning user starts a new circuit and logs the prefilled set
// with one primary tap (the prefilled weight is the real next pin, 55 lb).
await page.getByRole('button', { name: /Start full body|Open full body plan/ }).click();
await page.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
await page.waitForFunction(() => {
  const input = document.querySelector('#weight-leg-press');
  return input && input.value === '55';
});
const prefilledValue = await page.getByLabel('Weight (lb)').inputValue();
if (prefilledValue !== '55') throw new Error(`Expected prefilled 55, got ${prefilledValue}`);
const beforeLog = taps;
await click(page.getByRole('button', { name: /Log set 1 of 2/ }));
await page.getByText('Set 1 · 55 lb × 12').waitFor();
const prefilledLogTaps = taps - beforeLog;
await skipRest();

// Measure: resume from Today with an unfinished circuit.
await page.goto(`${base}/`);
await page
  .getByRole('link', { name: /Machine day|Resume unfinished circuit|Start with machines/ })
  .first()
  .waitFor();
await page.waitForTimeout(300);
const beforeResume = taps;
await click(
  page
    .getByRole('link', { name: /Machine day|Resume unfinished circuit|Start with machines/ })
    .first(),
);
await page.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
await page.getByText('Set 1 · 55 lb × 12').waitFor();
const resumeTaps = taps - beforeResume;

// Measure: swap to the other variant before a first set (undo set 1 first).
await page.getByRole('button', { name: 'Undo last set' }).click();
await page.getByText('0 of 16 sets logged').waitFor();
const beforeSwap = taps;
await click(page.getByRole('button', { name: /Swap to Horizontal leg press/ }));
await page.locator('#station-heading').filter({ hasText: 'Horizontal leg press' }).waitFor();
const swapTaps = taps - beforeSwap;

// Measure: defer the station after logging set one.
await fillAndLog(50, 10, false);
await page.getByRole('timer').waitFor();
await skipRest();
const beforeDefer = taps;
const doLater = page.getByRole('button', { name: 'Do later' });
if ((await doLater.count()) > 0) {
  await click(doLater);
} else {
  // Phase 1 baseline: open "Machine occupied?" then choose "Move this station to the end".
  await click(page.getByRole('button', { name: 'Machine occupied?' }));
  await click(page.getByRole('button', { name: 'Move this station to the end' }));
}
await page.getByText(/moved to the end/i).waitFor();
await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
const deferTaps = taps - beforeDefer;

console.log(
  JSON.stringify({ build: label, prefilledLogTaps, resumeTaps, swapTaps, deferTaps }, null, 2),
);
await browser.close();
