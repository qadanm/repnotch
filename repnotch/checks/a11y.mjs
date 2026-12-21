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
  await page.addScriptTag({ path: process.env.AXE_PATH || require.resolve('axe-core/axe.min.js') });
  for (const action of [
    'initial',
    '#theme',
    '[data-do=log]',
    '[data-do=Plan]',
    '[data-do=Walk]',
    '#theme',
  ]) {
    if (action !== 'initial') await page.click(action);
    const result = await page.evaluate(async () =>
      (
        await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        })
      ).violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    );
    console.log(action, JSON.stringify(result));
    if (result.length) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
