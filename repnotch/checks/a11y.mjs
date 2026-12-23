import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const browser = process.env.BROWSER_MODULE
  ? (await import(pathToFileURL(path.resolve(process.env.BROWSER_MODULE)).href)).browser
  : await (await import('playwright')).chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(new URL('../showcase/index.html', import.meta.url).href);
  await page.evaluate(() => document.fonts.ready);
  await page.addScriptTag({ path: process.env.AXE_PATH || require.resolve('axe-core/axe.min.js') });
  const click = async (selector) => {
    for (const el of await page.locator(selector).all()) {
      if (await el.isVisible()) {
        await el.click();
        return;
      }
    }
    throw new Error('No visible element for ' + selector);
  };
  const states = [
    ['today', async () => {}],
    ['cardio-chooser', async () => click('[data-do="add-cardio"]')],
    ['cardio-form', async () => click('[data-do="cardio-choose:bike"]')],
    [
      'station',
      async () => {
        await click('.sheet [data-do="cardio-discard"]');
        await click('[data-do="start"]');
      },
    ],
    ['rest', async () => click('[data-do="log"]')],
    ['plan', async () => click('[data-do="plan"]')],
    [
      'history',
      async () => {
        await click('.sheet [data-do="close"]');
        await click('[data-do="ready"]');
        await click('[data-do="tab:History"]');
      },
    ],
    ['progress', async () => click('[data-do="hist-progress"]')],
    ['more', async () => click('[data-do="tab:More"]')],
    [
      'dark-today',
      async () => {
        await page.locator('#theme').click();
        await click('[data-do="tab:Today"]');
      },
    ],
  ];
  for (const [name, action] of states) {
    await action();
    await page.waitForTimeout(50);
    const result = await page.evaluate(async () =>
      (
        await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })
      ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    );
    console.log(name, JSON.stringify(result));
    if (result.length) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
