import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const browser = process.env.BROWSER_MODULE
  ? (await import(pathToFileURL(path.resolve(process.env.BROWSER_MODULE)).href)).browser
  : await (await import('playwright')).chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('External fetch ' + r.url());
  });
  await page.goto(new URL('../showcase/index.html', import.meta.url).href);
  await page.evaluate(() => document.fonts.ready);
  const click = async (key) =>
    page
      .locator('[data-do="' + key + '"]:visible')
      .first()
      .click({ timeout: 4000 });
  const capture = async (name) => {
    if (process.env.CAPTURE)
      await page.screenshot({
        path: new URL('../showcase/' + name + '.png', import.meta.url).pathname,
        fullPage: true,
      });
  };
  const width = async (w, h = 844) => {
    await page.setViewportSize({ width: w, height: h });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'overflow at ' + w,
    );
  };
  const check = async (t) => assert.ok((await page.locator('body').innerText()).includes(t), t);
  const closeSheet = async () => page.locator('.sheet [data-do="close"]').click();

  await width(1440, 900);
  await check('Today');
  await check('Start workout');
  await capture('desktop');
  for (const w of [320, 390, 430, 768, 1024, 1280]) await width(w);
  await width(390);

  // First visit: blank load, steppers blocked, configure sample pins in Details.
  await page.selectOption('#scenario', 'first');
  await click('start');
  await check('Leg press');
  await check('First visit');
  assert.equal(await page.locator('#load-input').inputValue(), '');
  assert.equal(await page.locator('[data-do="log"]').isDisabled(), true);
  assert.equal(await page.locator('[data-do="load-"]').isDisabled(), true);
  assert.equal(await page.locator('[data-do="load+"]').isDisabled(), true);
  await click('details');
  await click('details-sample');
  await click('details-save');
  assert.equal(await page.locator('[data-do="load+"]').isDisabled(), false);
  await click('load+');
  assert.equal(await page.locator('#load-input').inputValue(), '50');
  await page.locator('#reps-input').fill('12');
  await page.selectOption('#effort-select', 'easy');
  await click('log');
  await check('Rest');
  await check('Leg press · Set 2 of 2');

  // Returning scenario: known pins, swap, defer+undo, plan, rest, stable-id edit.
  await click('reset');
  await check('Today');
  await click('start');
  await check('Try 55 lb');
  await check('Seat 4 · Feet mid-plate');
  assert.equal(await page.locator('#load-input').inputValue(), '55');
  await capture('lift');
  await click('swap');
  await check('Horizontal leg press');
  await check('Try 44 lb');
  assert.equal(await page.locator('#load-input').inputValue(), '44');
  await click('swap');
  await check('Leg press');
  await check('Try 55 lb');
  await click('later');
  await check('Chest press');
  await check('Leg press moved to the end');
  await click('undo-defer');
  await check('Leg press');
  await click('plan');
  await check('Workout plan');
  await capture('plan');
  await closeSheet();
  await click('log');
  await check('Rest');
  await capture('rest');
  const beforeExtend = await page.locator('#timer').innerText();
  await click('extend');
  const afterExtend = await page.locator('#timer').innerText();
  assert.notEqual(beforeExtend, afterExtend, 'extend should change timer');
  await click('recorded');
  await page.locator('[data-do^="edit:"]').first().click();
  await page.locator('#edit-load').fill('56');
  await page.locator('#edit-reps').fill('11');
  await page.locator('#edit-effort').selectOption('hard');
  await click('edit-save');
  await check('56 lb × 11');
  await check('Fewer than 2 reps left');
  await closeSheet();
  await check('Set corrected on this device');
  await check('Rest');
  await page.locator('#timer').waitFor();
  await click('ready');
  await check('Leg press');
  await check('Recorded sets (1)');
  await click('log');
  await check('Rest');
  await click('ready');
  await check('Chest press');

  // Complete the remaining 14 sets (7 stations x 2).
  for (let i = 0; i < 14; i++) {
    await click('log');
    if (i < 13) {
      await check('Rest');
      await click('ready');
    }
  }
  await check('Review your workout');
  await click('finish');
  await check('Finish this sample workout?');
  await click('finish-confirm');
  await check('Workout recorded');
  await click('view-session');
  await check('Leg press');
  await check('Chest press');
  await capture('history');
  await click('hist-progress');
  await check('Progress by machine');
  assert.ok(
    (await page.locator('svg[role="img"]').getAttribute('aria-label'))?.includes(
      'Recorded load on Leg press',
    ),
  );
  await check('Dec 21, 2026');
  await capture('progress');
  await click('tab:Today');
  await click('log-walk');
  await page.locator('#walk-miles').fill('0.5');
  await page.locator('#walk-minutes').fill('10');
  await click('walk-save');
  await check('0.50 / 1 mi today');
  await page.locator('#screen [data-do="log-walk"]').first().click();
  await page.locator('#walk-miles').fill('0.5');
  await page.locator('#walk-minutes').fill('10');
  await click('walk-save');
  await check('1.00 / 1 mi today');
  await capture('walk');

  // Pending finish scenario is explicitly a demo state and can be confirmed.
  await page.selectOption('#scenario', 'pending');
  await check('Workout saved on this device');
  await click('review-sync');
  await check('Sync and recovery (sample)');
  await click('confirm-receipt');
  await check('Partial workout recorded');
  await page.locator('#reset').click();

  // Units convert only display; canonical load stays 55 lb.
  await click('tab:More');
  await page.selectOption('#unit', 'kg');
  await click('tab:Today');
  await click('start');
  assert.equal(await page.locator('#load-input').inputValue(), '24.95');
  await click('tab:More');
  await page.selectOption('#unit', 'lb');
  await click('tab:Train');
  assert.equal(await page.locator('#load-input').inputValue(), '55');

  // Phase 5 demo scenarios: same alias in two gyms, explicit unknown gear,
  // and the honest stale Watch-mirror contract state (no runtime claim).
  await click('tab:Today');
  await page.selectOption('#scenario', 'same-alias');
  await click('start');
  await check('RIVERSIDE · MACHINE SETUP');
  await check('Near window');
  assert.equal(await page.locator('#load-input').inputValue(), '55');
  await click('exit');
  await page.selectOption('#scenario', 'unknown');
  await click('start');
  await check('RIVERSIDE · MACHINE SETUP');
  await check('Unidentified machine — blank load');
  assert.equal(await page.locator('#load-input').inputValue(), '');
  assert.equal(await page.locator('[data-do="log"]').isDisabled(), true);
  await click('use-unknown');
  await check('Using without identifying');
  await click('exit');
  await page.selectOption('#scenario', 'stale-mirror');
  await check('Snapshot expired');
  await check('Open Repnotch on your phone to refresh');
  await check('EXPERIMENTAL');

  // Reset to returning, then theme + reload reset determinism.
  await page.locator('#reset').click();
  await page.locator('#theme').click();
  assert.equal(await page.evaluate(() => document.body.dataset.theme), 'dark');
  await capture('night');
  await page.locator('#theme').click();
  assert.equal(await page.evaluate(() => document.body.dataset.theme), 'light');
  await page.reload();
  await check('Today');
  await check('Start workout');
  await check('0.00 / 1 mi today');
  assert.deepEqual(errors, []);
  console.log(
    'PASS 7 widths, first visit blank/steppers/details, known pins, swap, defer+undo, plan, absolute rest+ready, stable-id edit, 16 sets, finish, history/progress, independent walks, pending demo, kg/lb display, same-alias/unknown/stale-mirror Phase 5 scenarios, dark theme, reload, no remote requests or page errors',
  );
} finally {
  await browser.close();
}
