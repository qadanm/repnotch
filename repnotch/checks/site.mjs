// Verify the staged static product site + preserved demo root:
// - zero page errors, zero unsolicited remote requests
// - every image/font loads, every relative internal link resolves to a staged file
// - no horizontal overflow at 320, 390, 768 and 1440
// - axe-core zero WCAG 2 A/AA + 2.1 A/AA violations on both pages
// Run after `node repnotch/checks/build-site.mjs`.
import fs from 'node:fs';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';
import axe from 'axe-core';

const manifest = JSON.parse(
  fs.readFileSync(path.resolve('docs/repnotch/screenshots/manifest.json'), 'utf8'),
);

const siteDir = path.resolve(process.env.SITE_DIR ?? 'site');
if (
  !fs.existsSync(path.join(siteDir, 'index.html')) ||
  !fs.existsSync(path.join(siteDir, 'about', 'index.html'))
) {
  throw new Error('site/ is not staged; run node repnotch/checks/build-site.mjs first');
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};
const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    let file = path.join(siteDir, rel);
    if (!file.startsWith(siteDir)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory())
      file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
      return;
    }
    res.writeHead(200, {
      'content-type': types[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
    });
    fs.createReadStream(file).pipe(res);
  } catch {
    res.writeHead(500).end('error');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
const base = `http://127.0.0.1:${address.port}`;
const browser = process.env.BROWSER_MODULE
  ? (await import(pathToFileURL(path.resolve(process.env.BROWSER_MODULE)).href)).browser
  : await chromium.launch();
const problems = [];
const results = [];

function check(condition, message) {
  if (!condition) problems.push(message);
}

for (const pathname of ['/about/', '/']) {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'en-US' });
    if (pathname === '/about/') {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    }
    const page = await context.newPage();
    const label = `${pathname} @ ${viewport.width}x${viewport.height}`;
    const pageErrors = [];
    const external = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith(base) && !url.startsWith('data:') && !url.startsWith('blob:')) {
        external.push(url);
      }
    });
    const response = await page.goto(base + pathname, { waitUntil: 'networkidle' });
    check(response?.status() === 200, `${label}: HTTP ${response?.status()}`);
    await page.evaluate(() => document.fonts.ready);
    // Trigger lazy-loaded screenshots and give them a bounded chance to decode.
    await page.evaluate(() => {
      for (const image of document.images) image.loading = 'eager';
    });
    await page
      .waitForFunction(
        () =>
          Array.from(document.images)
            .filter((img) => img.getClientRects().length > 0)
            .every((img) => img.complete),
        null,
        {
          timeout: 5000,
        },
      )
      .catch(() => {});
    const info = await page.evaluate(() => {
      const broken = Array.from(document.images)
        .filter(
          (img) => img.getClientRects().length > 0 && (!img.complete || img.naturalWidth === 0),
        )
        .map((img) => img.getAttribute('src'));
      const links = Array.from(document.querySelectorAll('a[href]')).map((a) => ({
        href: a.getAttribute('href'),
        text: (a.textContent ?? '').trim(),
        visible: Boolean(a.getClientRects().length),
      }));
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const pre = document.querySelector('#install-code');
      const figures = Array.from(document.querySelectorAll('.gallery-grid figure')).map(
        (figure) => {
          const link = figure.querySelector('a');
          const img = figure.querySelector('img');
          const image = figure.querySelector('a img');
          return {
            visible: Boolean(figure.getClientRects().length),
            imageLoaded: Boolean(image && image.complete && image.naturalWidth > 0),
            fullLink: Boolean(link && /\.png$/.test(link.getAttribute('href') ?? '')),
            accessible:
              Boolean(link?.getAttribute('aria-label')) || Boolean(img?.getAttribute('alt')),
          };
        },
      );
      return {
        title: document.title,
        ogTitle: document.querySelector('meta[property="og:title"]')?.content,
        ogImage: document.querySelector('meta[property="og:image"]')?.content,
        twitterImage: document.querySelector('meta[name="twitter:image"]')?.content,
        machineNames: Array.from(document.querySelectorAll('.library figcaption'), (el) =>
          el.textContent.trim(),
        ),
        broken,
        links,
        overflow,
        h1: document.querySelector('h1')?.textContent?.trim() ?? '',
        bodyText: document.body.innerText,
        figures,
        codeOverflow: pre ? pre.scrollWidth - pre.clientWidth : 0,
        visibleActions: Array.from(document.querySelectorAll('.hero .actions a')).map((a) => ({
          text: (a.textContent ?? '').trim(),
          visible: Boolean(a.getClientRects().length),
          href: a.getAttribute('href'),
        })),
      };
    });
    check(
      info.title.includes('Track your machine workouts.') && info.ogTitle === info.title,
      `${label}: inconsistent product title`,
    );
    check(
      info.ogImage === 'https://qadanm.github.io/repnotch/assets/brand/open-graph.png' &&
        info.ogImage === info.twitterImage &&
        fs.existsSync(path.join(siteDir, 'assets/brand/open-graph.png')),
      `${label}: share image missing`,
    );
    check(
      !/phase \d+|same alias|same name\W+different machine/i.test(info.bodyText),
      `${label}: stale campaign copy`,
    );
    check(info.broken.length === 0, `${label}: broken images ${JSON.stringify(info.broken)}`);
    check(info.overflow <= 1, `${label}: horizontal overflow ${info.overflow}px`);
    check(pageErrors.length === 0, `${label}: page errors ${JSON.stringify(pageErrors)}`);
    check(
      external.length === 0,
      `${label}: unsolicited remote requests ${JSON.stringify(external)}`,
    );

    for (const href of info.links) {
      if (!href.href) continue;
      if (href.href.startsWith('http://') || href.href.startsWith('https://')) {
        if (pathname === '/about/') {
          check(
            href.href.startsWith('https://github.com/qadanm/repnotch') ||
              href.href.startsWith('https://qadanm.github.io/repnotch/'),
            `${label}: unexpected external link ${href.href}`,
          );
        }
        continue;
      }
      if (href.href.startsWith('#')) {
        if (href.href !== '#main' && href.visible) {
          check(
            Boolean(await page.locator(href.href).count()),
            `${label}: missing anchor ${href.href}`,
          );
        }
        continue;
      }
      const target = new URL(href.href, base + pathname);
      if (!target.origin.startsWith(base)) {
        check(false, `${label}: internal link left site ${href.href}`);
        continue;
      }
      const relPath = decodeURIComponent(target.pathname).replace(/^\/+/, '');
      let candidate = path.join(siteDir, relPath);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        candidate = path.join(candidate, 'index.html');
      }
      // `/` is the demo root (index.html); `./` inside about resolves to /about/.
      check(fs.existsSync(candidate), `${label}: unresolved internal link ${href.href}`);
    }

    if (pathname === '/about/') {
      check(
        info.h1 === 'Track your machine workouts.',
        `${label}: product value sentence is not the h1 (${JSON.stringify(info.h1)})`,
      );
      check(new Set(info.machineNames).size === 8, `${label}: incomplete machine circuit`);
      for (const action of [
        { text: 'Try the demo', href: '../' },
        { text: 'View GitHub', href: 'https://github.com/qadanm/repnotch' },
      ]) {
        check(
          info.visibleActions.some(
            (item) => item.text === action.text && item.visible && item.href === action.href,
          ),
          `${label}: missing visible hero action ${action.text}`,
        );
      }
      check(
        info.figures.length >= 12,
        `${label}: expected at least 12 key screens, got ${info.figures.length}`,
      );
      check(
        info.figures.every((figure) => figure.visible),
        `${label}: a gallery figure is hidden (${JSON.stringify(info.figures)})`,
      );
      check(
        info.figures.every((figure) => figure.imageLoaded),
        `${label}: a gallery image has not loaded`,
      );
      check(
        info.figures.every((figure) => figure.fullLink && figure.accessible),
        `${label}: a gallery figure lacks a full-size link or accessible name`,
      );
      check(
        info.codeOverflow <= 1,
        `${label}: install code overflows horizontally by ${info.codeOverflow}px`,
      );
      check(
        info.bodyText.includes(manifest.buildSha.slice(0, 8)),
        `${label}: landing does not reference manifest build ${manifest.buildSha.slice(0, 8)}`,
      );
      check(
        info.bodyText.includes('experimental') &&
          info.bodyText.includes('not signed') &&
          info.bodyText.includes('No watchOS simulator runtime'),
        `${label}: experimental native/watch status is not explicit`,
      );
      check(
        info.bodyText.includes('can cost money'),
        `${label}: self-hosting cost nuance is missing`,
      );
      // Copy install commands button really copies and announces success.
      await page.locator('#copy-install').scrollIntoViewIfNeeded();
      await page.locator('#copy-install').click();
      await page
        .getByRole('status')
        .filter({ hasText: 'copied to clipboard' })
        .waitFor({ timeout: 5000 });
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      check(
        copied.includes('docker compose') && copied.includes('compose.repnotch.yml'),
        `${label}: copy install commands produced unexpected clipboard text`,
      );
      const fontLoaded = await page.evaluate(() => document.fonts.check('700 32px Space'));
      check(fontLoaded, `${label}: bundled Space Grotesk font did not load`);
      await page.addScriptTag({ content: axe.source });
      const axeResult = await page.evaluate(async () => {
        // @ts-expect-error injected axe global
        return await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        });
      });
      const violations = axeResult.violations.map((v) => `${v.id} (${v.nodes.length})`);
      check(violations.length === 0, `${label}: axe violations ${JSON.stringify(violations)}`);
      results.push(`${label}: axe 0 violations, font loaded`);
    } else {
      const start = await page.locator('[data-do="start"]').boundingBox();
      const nav = await page.locator('#bottomnav').boundingBox();
      check(
        start && start.y >= 0 && start.y + start.height <= (nav?.y ?? viewport.height),
        `${label}: start button obstructed or off screen`,
      );
      const about = await page
        .locator('footer a', { hasText: 'About Repnotch' })
        .first()
        .getAttribute('href');
      check(
        about === 'https://qadanm.github.io/repnotch/about/',
        `${label}: demo About link ${JSON.stringify(about)}`,
      );
      results.push(`${label}: demo root links About at ${about}`);
    }
    await context.close();
  }
}

await browser.close();
for (const line of results) console.log(line);
server.closeAllConnections?.();
await new Promise((resolve) => server.close(resolve));
if (problems.length > 0) {
  for (const problem of problems) console.error(`SITE_PROBLEM ${problem}`);
  process.exit(1);
}
console.log('SITE PASS: landing + preserved demo root verified at 320, 390, 768 and 1440');
