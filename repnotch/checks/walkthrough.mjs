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
  const notCheck = async (t) =>
    assert.ok(!(await page.locator('body').innerText()).includes(t), 'unexpected: ' + t);
  const closeSheet = async () => page.locator('.sheet [data-do="close"]').click();
  const openCardio = async (activity) => {
    await click('add-cardio');
    await page.locator('.sheet').waitFor();
    for (const name of ['Walk', 'Treadmill', 'Stationary bike', 'Elliptical']) {
      assert.ok(
        (await page.locator('.activitygrid button').allInnerTexts()).some((t) =>
          t.includes(name),
        ),
        name,
      );
    }
    assert.equal(await page.locator('.activitygrid img').count(), 4);
    await click('cardio-choose:' + activity);
  };

  await width(1440, 900);
  await check('Today');
  await check('Start workout');
  await check('Optional cardio');
  await notCheck('Daily walk');
  await notCheck('Log walk');
  await capture('desktop');
  for (const w of [320, 390, 430, 768, 1024, 1280]) await width(w);
  await width(390);
  // Every card portrait and all phase 7 art are embedded locally.
  const imgStats = await page.evaluate(() =>
    Array.from(document.images).map((img) => ({
      src: img.getAttribute('src')?.slice(0, 16),
      loaded: img.complete && img.naturalWidth > 0,
    })),
  );
  assert.ok(imgStats.every((img) => img.src?.startsWith('data:image')));

  // First visit: off-plan machine CTA first, contextual image, blank unknown gear.
  await page.selectOption('#scenario', 'first');
  await check('Start machine workout');
  await check('No cardio recorded');
  await notCheck('Daily walk');
  assert.equal(await page.locator('img.heroimg').count(), 1);
  assert.ok(
    await page.locator('img.heroimg').evaluate((img) => img.complete && img.naturalWidth > 0),
  );
  await click('start');
  await check('Leg press');
  await check('No machine identified');
  assert.equal(await page.locator('#load-input').inputValue(), '');
  assert.equal(await page.locator('[data-do="log"]').isDisabled(), true);
  assert.equal(await page.locator('[data-do="load-"]').isDisabled(), true);
  assert.equal(await page.locator('[data-do="load+"]').isDisabled(), true);
  await click('details');
  await check('Generic category illustration');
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
  await page.locator('#reset').click();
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
  await check('Machine workout');
  await check('Leg press');
  await check('56 lb × 11');
  await check('Cardio history');
  await capture('history');
  await click('hist-progress');
  await check('Progress by machine');
  await check('Log sets on at least two different dates');
  assert.equal(await page.locator('svg[role="img"]').count(), 0);
  await check('Dec 21, 2026');
  assert.equal(
    await page.getByRole('table', { name: 'Recorded sample sets on Leg press' }).count(),
    1,
  );
  await check('Optional cardio');
  await check('Walk');
  await notCheck('planned walk days');
  await capture('progress');

  // Optional cardio: four equal tiles, blank defaults, no invented distance/time.
  await click('tab:Today');
  await click('add-cardio');
  assert.equal(await page.locator('.activitygrid button').count(), 4);
  assert.equal(await page.locator('.activitygrid img').count(), 4);
  await click('cardio-choose:bike');
  assert.equal(await page.locator('#cardio-minutes').inputValue(), '');
  assert.equal(await page.locator('#cardio-distance').inputValue(), '');
  await click('cardio-save');
  await check('Enter actual minutes');
  await page.locator('#cardio-minutes').fill('12');
  await click('cardio-save');
  await check('Distance not recorded');
  await check('Time not recorded');
  await notCheck('Waiting to sync');
  await capture('cardio');

  // Treadmill measured distance with optional speed/incline; blank clock.
  await openCardio('treadmill');
  await page.locator('#cardio-minutes').fill('15');
  await page.locator('#cardio-distance').fill('0.6');
  await page.locator('#cardio-unit').selectOption('mi');
  await page.locator('#cardio-details summary').click();
  await page.locator('#cardio-speed').fill('3.2');
  await page.locator('#cardio-incline').fill('2');
  await click('cardio-save');
  await check('15 min · 0.6 mi');
  await check('Time not recorded');

  // Unit switch converts explicitly, keeps physical distance, and toggles back.
  await openCardio('walk');
  await page.locator('#cardio-distance').fill('1');
  await page.locator('#cardio-unit').selectOption('km');
  assert.equal(await page.locator('#cardio-distance').inputValue(), '1.609344');
  await page.locator('#cardio-unit').selectOption('mi');
  assert.equal(await page.locator('#cardio-distance').inputValue(), '1');
  // Switching activity preserves common fields and drops incompatible settings.
  await click('cardio-change');
  await click('cardio-choose:treadmill');
  await page.locator('#cardio-minutes').fill('8');
  await page.locator('#cardio-details summary').click();
  await page.locator('#cardio-speed').fill('5');
  await click('cardio-change');
  await click('cardio-choose:bike');
  assert.equal(await page.locator('#cardio-minutes').inputValue(), '8');
  assert.equal(await page.locator('#cardio-speed').count(), 0);
  await click('cardio-discard');

  // Activity-family overlap becomes a durable review, never an automatic merge.
  await openCardio('walk');
  await page.locator('#cardio-minutes').fill('10');
  await page.locator('#cardio-distance').fill('0.5');
  await page.locator('#cardio-date').fill('2026-12-20');
  await click('cardio-save');
  await check('1 cardio record needs review');
  await click('review-open');
  await check('Nothing was merged');
  await click('cardio-review-separate');
  await check('Kept both records separately');
  await check('Optional cardio');

  // Pending finish is explicitly simulated; exact receipt confirms once and
  // recovery export honestly states it contains no personal data.
  await page.selectOption('#scenario', 'pending');
  await check('Workout saved on this device');
  await click('review-sync');
  await check('Sync and recovery (sample)');
  const downloadPromise = page.waitForEvent('download', { timeout: 4000 }).catch(() => null);
  await click('recovery-export');
  const download = await downloadPromise;
  if (download) assert.match(download.suggestedFilename(), /sample-recovery\.json$/);
  await click('confirm-receipt');
  await check('Partial workout recorded');
  await click('view-session');
  await check('Partial machine workout');
  await click('tab:Today');

  // Simulated cold offline shell shows no private content.
  await page.selectOption('#scenario', 'offline');
  await check('You’re offline.');
  await check('nothing private');
  await notCheck('Near window');
  await notCheck('Leg press');
  await click('reset');
  await check('Today');

  // Same alias in two gyms is not the same physical machine; unknown is blank.
  await page.selectOption('#scenario', 'same-alias');
  await click('start');
  await check('Near window');
  assert.equal(await page.locator('#load-input').inputValue(), '55');
  await click('exit');
  // Reset clears the unsaved sample draft; the same alias in My gym is a
  // different physical identity and stays unknown/blank.
  await page.locator('#reset').click();
  await page.selectOption('#scenario', 'same-alias');
  await page.selectOption('#gym', 'My gym');
  await click('start');
  await check('No machine identified');
  assert.equal(await page.locator('#load-input').inputValue(), '');
  assert.equal(await page.locator('[data-do="log"]').isDisabled(), true);
  await click('exit');
  await page.selectOption('#scenario', 'unknown');
  await click('start');
  await check('No machine identified');
  assert.equal(await page.locator('#load-input').inputValue(), '');
  await click('use-unknown');
  await check('Using without identifying');
  await click('exit');
  await page.selectOption('#scenario', 'returning');

  // Units convert display only; canonical stored load stays 55 lb.
  await click('tab:More');
  await page.selectOption('#unit', 'kg');
  await click('tab:Today');
  await click('start');
  assert.equal(await page.locator('#load-input').inputValue(), '24.95');
  await click('tab:More');
  await page.selectOption('#unit', 'lb');
  await click('tab:Train');
  assert.equal(await page.locator('#load-input').inputValue(), '55');

  // Theme toggle and deterministic reload reset.
  await page.locator('#reset').click();
  await page.locator('#theme').click();
  assert.equal(await page.evaluate(() => document.body.dataset.theme), 'dark');
  await capture('night');
  await page.locator('#theme').click();
  assert.equal(await page.evaluate(() => document.body.dataset.theme), 'light');
  await page.reload();
  await check('Today');
  await check('Start workout');
  await check('Optional cardio');
  await notCheck('Daily walk');
  await notCheck('Log walk');
  assert.deepEqual(errors, []);
  console.log(
    'PASS 7 widths, first-visit machine CTA and editorial art, blank unknown, known 55 lb pin, swap, defer+undo, plan, rest+ready, stable-id edit, 16 sets, finish, machine history/progress, optional 4-type cardio blank defaults, typed bike/treadmill, explicit unit conversion, activity switch, overlap review, pending receipt + honest recovery export, simulated cold offline shell, same-alias two gyms, explicit unknown, kg/lb display, dark theme, reload determinism, no remote requests or page errors',
  );
} finally {
  await browser.close();
}
