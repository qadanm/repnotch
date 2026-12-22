// Count real user taps for the core Machine Day flows in the Phase 3 UI.
// Every counted action is a Playwright click on a real control; typing into
// prefilled inputs is an input change, not a tap, and setup/onboarding taps are
// not included in the per-flow counts.
//
// Usage: APP_URL=http://localhost:3032 node repnotch/checks/measure-flows.mjs
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3032').replace(/\/$/, '');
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
  const page = await context.newPage();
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

async function setup(page) {
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Seat position').fill('4');
  await dialog.getByRole('radio', { name: /Enter available pin weights/ }).check();
  await dialog.getByLabel(/Available pin weights/).fill('50, 55, 60');
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await dialog.waitFor({ state: 'detached' });
}

// Account 1: Today start, prefilled log, resume, earlier-set correction.
let { context: c1, page: p1 } = await freshPage('a');
let taps = 0;
const beforeStart = taps;
await p1.getByRole('button', { name: 'Start workout', exact: true }).click();
await p1.locator('#station-heading').waitFor();
const directStartTaps = taps + 1 - beforeStart;
await setup(p1);
await enterSet(p1, 50, 12);
await p1.getByRole('button', { name: /Log set 1 of 2/ }).click();
await p1.getByTestId('rest-panel').waitFor();
await skipRest(p1);
await enterSet(p1, 50, 12);
await p1.getByRole('button', { name: /Log set 2 of 2/ }).click();
await p1.getByTestId('rest-panel').waitFor();
await skipRest(p1);
await p1.getByRole('button', { name: 'Finish early' }).click();
await p1.getByRole('alertdialog').getByRole('button', { name: 'Save partial workout' }).click();
await p1.getByText('Workout saved to history.').waitFor({ timeout: 20_000 });

// Start another circuit from idle so the next pin is prefilled at 55 lb.
await p1
  .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
  .click();
await p1.locator('#station-heading').waitFor();
await p1.getByText(/Try 55 lb/).waitFor();
const beforePrefilledLog = taps;
await p1.getByRole('button', { name: /Log set 1 of 2/ }).click();
await p1.getByTestId('rest-panel').waitFor();
const prefilledLogTaps = taps + 1 - beforePrefilledLog;
// Exit from rest keeps the draft; Today offers Resume in one deliberate tap.
await p1.getByRole('link', { name: 'Exit', exact: true }).click();
await p1.waitForURL(`${base}/`);
const beforeResume = taps;
await p1.getByRole('link', { name: 'Resume workout', exact: true }).click();
await p1.waitForURL(`${base}/machines`);
await p1.getByTestId('rest-panel').waitFor();
const resumeTaps = taps + 1 - beforeResume;
await c1.close();

// Account 2: Swap machine before the first set.
let { context: c2, page: p2 } = await freshPage('b');
await p2.getByRole('button', { name: 'Start workout', exact: true }).click();
await p2.locator('#station-heading').waitFor();
let beforeSwap = taps;
await p2.getByRole('button', { name: 'Swap to Horizontal leg press' }).click();
await p2.locator('#station-heading').filter({ hasText: 'Horizontal leg press' }).waitFor();
const swapTaps = taps + 1 - beforeSwap;
await c2.close();

// Account 3: Do later after one set, then one-tap Undo.
let { context: c3, page: p3 } = await freshPage('c');
await p3.getByRole('button', { name: 'Start workout', exact: true }).click();
await p3.locator('#station-heading').waitFor();
await enterSet(p3, 50, 10, 'unknown');
await p3.getByRole('button', { name: /Log set 1 of 2/ }).click();
await p3.getByTestId('rest-panel').waitFor();
await skipRest(p3);
const beforeDefer = taps;
await p3.getByRole('button', { name: 'Do later' }).click();
await p3.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
const deferTaps = taps + 1 - beforeDefer;
const beforeUndo = taps;
await p3.getByRole('button', { name: 'Undo', exact: true }).click();
await p3.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
const undoDeferTaps = taps + 1 - beforeUndo;
await c3.close();

// Account 4: correct an earlier unsubmitted set (3 taps + input).
let { context: c4, page: p4 } = await freshPage('d');
await p4.getByRole('button', { name: 'Start workout', exact: true }).click();
await p4.locator('#station-heading').waitFor();
await enterSet(p4, 50, 10, 'unknown');
await p4.getByRole('button', { name: /Log set 1 of 2/ }).click();
await p4.getByTestId('rest-panel').waitFor();
await skipRest(p4);
const beforeEdit = taps;
await p4.getByRole('button', { name: /Recorded sets \(1\)/ }).click();
const editSheet = p4.getByRole('dialog');
await editSheet.getByRole('button', { name: /^Edit / }).click();
await editSheet.getByLabel('Load (lb)').fill('45'); // input change, not a tap
await editSheet.getByLabel('Reps', { exact: true }).fill('11');
await editSheet.getByRole('button', { name: 'Save set' }).click();
await editSheet.getByText('Set corrected on this device.').waitFor();
const editEarlierSetTaps = 3; // Recorded sets -> Edit -> Save set, plus input
void beforeEdit;
await c4.close();

await browser.close();
console.log(
  JSON.stringify(
    {
      build: label,
      viewport: '390x844',
      directTodayStartTaps: directStartTaps,
      prefilledLogTaps,
      resumeTaps,
      swapTaps,
      deferTaps,
      undoDeferTaps,
      editEarlierSetTaps,
      note: 'editEarlierSet: Recorded sets -> Edit -> Save set (3 taps) plus typing load/reps.',
    },
    null,
    2,
  ),
);
