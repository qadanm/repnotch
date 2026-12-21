import { pathToFileURL } from 'node:url';
import path from 'node:path';
const browser = process.env.BROWSER_MODULE
  ? (await import(pathToFileURL(path.resolve(process.env.BROWSER_MODULE)).href)).browser
  : await (await import('playwright')).chromium.launch();
try {
  const p = await browser.newPage();
  for (const [name, width, height] of [
    ['github-social', 1280, 640],
    ['open-graph', 1200, 630],
    ['readme', 1600, 600],
    ['square', 1080, 1080],
    ['identity', 1200, 810],
  ]) {
    await p.setViewportSize({ width, height });
    await p.goto(
      new URL('../brand/' + (name === 'identity' ? 'identity' : 'cover') + '.html', import.meta.url)
        .href,
    );
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({
      path: new URL('../brand/' + name + '.png', import.meta.url).pathname,
      fullPage: name === 'identity',
    });
  }
} finally {
  await browser.close();
}
