import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const browser = process.env.BROWSER_MODULE
  ? (await import(pathToFileURL(path.resolve(process.env.BROWSER_MODULE)).href)).browser
  : await (await import('playwright')).chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('External fetch ' + r.url());
  });
  await page.goto(new URL('../showcase/index.html', import.meta.url).href);
  await page.evaluate(() => document.fonts.ready);
  const click = async (key) => page.locator('[data-do="' + key + '"]').click({ timeout: 2500 });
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
  const check = async (t) => assert.ok((await page.locator('main').innerText()).includes(t), t);
  await width(1440, 900);
  await capture('desktop');
  for (const w of [320, 390, 430, 768, 1024, 1280]) await width(w);
  await width(390);
  await capture('lift');
  await check('Try 150 lb');
  await click('swap');
  await check('Horizontal leg press');
  await check('Repeat 90 lb');
  await click('swap');
  await click('later');
  await check('Chest press');
  await click('Plan');
  await capture('plan');
  await page.click('#reset');
  await click('load-');
  await click('rep-');
  await click('log');
  await click('extend');
  await capture('rest');
  await click('undo');
  await check('Last set removed.');
  await page.click('#theme');
  await capture('night');
  await page.click('#theme');
  await page.click('#reset');
  for (let i = 0; i < 16; i++) {
    await click('log');
    if (i < 15) await click('skip');
  }
  await check('Review your sets');
  await click('finish');
  await check('Workout complete');
  await click('Walk');
  await click('walk');
  await click('walk');
  await check('1.00 / 1 mile');
  await capture('walk');
  await page.reload();
  await check('Try 150 lb');
  assert.deepEqual(errors, []);
  console.log(
    'PASS 6 widths, alternate stack, deferral, adjustments, extended rest, undo, theme, 16 sets, finish, split walks, reload, no remote requests or page errors',
  );
} finally {
  await browser.close();
}
