// Capture Phase 5 production screenshots from a disposable production build.
// Run: APP_URL=http://localhost:3033 BUILD_SHA=<web-code-sha> node repnotch/checks/capture-phase5.mjs
// Every account/fixture is synthetic; native/Watch hardware screenshots are
// never fabricated. No private data, secrets or real accounts are used.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3033').replace(/\/$/, '');
const out = path.resolve('docs/repnotch/screenshots');
const siteOut = path.resolve('repnotch/site/assets/screenshots');
const sha = (process.env.BUILD_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })).trim();
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(siteOut, { recursive: true });

const manifestPath = path.join(out, 'manifest.json');
if (fs.existsSync(manifestPath) && !fs.existsSync(path.join(out, 'manifest-phase4.json'))) {
  fs.copyFileSync(manifestPath, path.join(out, 'manifest-phase4.json'));
}

const MON = new Date('2026-12-21T18:00:00.000Z');
const THU = new Date('2026-12-17T18:00:00.000Z');
const browser = await chromium.launch();
const browserVersion = browser.version();
const shots = [];
const errors = [];
const startedAt = new Date().toISOString();

function nextIp(seed) {
  return `10.${240 + (seed % 10)}.${1 + (seed % 200)}.${1 + ((seed * 7) % 200)}`;
}

const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  colorScheme: 'light',
  locale: 'en-US',
  timezoneId: 'America/Los_Angeles',
  serviceWorkers: 'allow',
});
await context.setExtraHTTPHeaders({ 'x-forwarded-for': nextIp(1) });
const page = await context.newPage();
page.setDefaultTimeout(25_000);
await page.clock.install({ time: MON });
page.on('pageerror', (e) => {
  // React hydration warnings can occur under the synthetic past browser clock
  // used for deterministic walk/rest dates (server renders real-time copy).
  // Ignore only that harness artifact; all real page errors fail the capture.
  if (!/serviceWorker|waiting/.test(e.message) && !/Minified React error #418/.test(e.message)) {
    errors.push(`${e.message} @ ${page.url()}`);
  }
});

async function settle(p) {
  await p.evaluate(() => document.fonts.ready);
  await p.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' });
  await p.waitForTimeout(220);
}

async function shot(p, file, meta, fullPage = false) {
  await settle(p);
  const target = path.join(out, `${file}.png`);
  await p.screenshot({ path: target, fullPage, animations: 'disabled' });
  const bytes = fs.readFileSync(target);
  shots.push({
    file: `${file}.png`,
    viewport: `${p.viewportSize().width}x${p.viewportSize().height}`,
    capture: fullPage ? 'full-page' : 'viewport',
    engine: `Chromium ${browserVersion}`,
    theme: await p.evaluate(() => document.documentElement.className.includes('dark') ? 'dark' : 'light'),
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    ...meta,
  });
  console.log('captured', file, bytes.length);
}

async function signup(p, name = 'Synthetic Demo') {
  await p.goto(`${base}/signup`);
  await p.getByLabel('Name').fill(name);
  await p.getByLabel('Email').fill(`p5-capture-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@capture.invalid`);
  await p.getByLabel('Password').fill('supersecret');
  await p.getByRole('button', { name: 'Create account' }).click();
  await p.waitForURL(`${base}/`);
  await p.getByTestId('today-week-summary').waitFor();
  await p.waitForFunction(() => Boolean(localStorage.getItem('gymcoach-signed-in-account')));
  return p.evaluate(() => localStorage.getItem('gymcoach-signed-in-account'));
}

async function chooseMachine(p, { alias, seat, pins } = {}) {
  const choose = p.getByRole('button', { name: 'Choose machine', exact: true });
  if ((await choose.count()) > 0) await choose.first().click();
  else await p.getByRole('button', { name: 'Details', exact: true }).click();
  const dialog = p.getByRole('dialog');
  await dialog.waitFor();
  if (alias !== undefined) await dialog.getByLabel('Alias (optional)').fill(alias);
  if (seat !== undefined) await dialog.getByLabel('Seat position').fill(seat);
  if (pins !== undefined) {
    const radio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
    if (!(await radio.isChecked())) await radio.check();
    await dialog.getByLabel(/Available pin weights/).fill(pins);
  }
  const saved = p.waitForResponse((r) => r.url().endsWith('/api/machines/setup') && r.status() === 200);
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await saved;
  await dialog.waitFor({ state: 'detached' });
}

async function startFromTrain(p) {
  await p.goto(`${base}/machines`);
  await p.getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ }).click();
  await p.locator('#station-heading').waitFor();
}

async function logSet(p, lb, reps, effort = 'unknown') {
  await p.getByLabel('Load (lb)', { exact: true }).fill(String(lb));
  await p.getByLabel('Reps', { exact: true }).fill(String(reps));
  await p.getByLabel('Effort (optional)').selectOption(effort);
  await p.getByRole('button', { name: /Log set [12] of 2/ }).click();
  await p.locator('[data-testid="rest-panel"], #review-heading').first().waitFor();
}

async function readyEarly(p) {
  if ((await p.getByTestId('rest-panel').count()) === 0) return;
  await p.getByRole('button', { name: /End rest early/ }).click();
  await p.getByTestId('rest-panel').waitFor({ state: 'detached' });
}

async function finishEarly(p) {
  const direct = p.getByRole('button', { name: 'Finish early', exact: true });
  if (await direct.isVisible().catch(() => false)) await direct.click();
  else {
    await p.getByRole('button', { name: 'Plan', exact: true }).click();
    await p.getByRole('dialog').getByRole('button', { name: 'Finish early' }).click();
  }
  await p.getByRole('alertdialog').waitFor();
  await p.getByRole('button', { name: 'Save partial workout' }).click();
  await p.getByRole('alertdialog').waitFor({ state: 'detached' });
  await p.getByText('Workout saved to history.').waitFor({ timeout: 25_000 });
  await p.waitForURL(`${base}/`);
}

async function api(p, userId, method, url, data) {
  const res = await p.request.fetch(`${base}${url}`, {
    method,
    headers: { 'x-account': userId, 'content-type': 'application/json' },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!res.ok()) throw new Error(`${method} ${url} → ${res.status()} ${await res.text()}`);
  return res.json().catch(() => null);
}

let ipSeed = 2;
async function pairV2(p, userId, sourceId) {
  const challenge = await api(p, userId, 'POST', '/api/native/pairing/challenge');
  const res = await p.request.post(`${base}/api/native/pair`, {
    headers: { 'x-account': userId, 'x-forwarded-for': nextIp(ipSeed++), 'content-type': 'application/json' },
    data: JSON.stringify({ protocolVersion: 2, challenge: challenge.challenge, sourceId, deviceName: 'Synthetic iPhone (capture)', bodyMassOptIn: false }),
  });
  if (!res.ok()) throw new Error(`pair failed ${res.status()}`);
  return res.json();
}

try {
  const userId = await signup(page);
  const gyms0 = await api(page, userId, 'GET', '/api/gyms');
  const myGymId = gyms0.activeGymId;
  const riverside = await api(page, userId, 'POST', '/api/gyms', { name: 'Riverside', makeActive: false });
  await page.reload();
  await page.getByTestId('today-week-summary').waitFor();
  await page.getByRole('combobox', { name: 'Gym', exact: true }).selectOption(riverside.id);
  await page.waitForFunction(() => document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'Riverside');
  await page.waitForTimeout(250);
  await shot(page, 'p5-today-two-gyms-390', { state: 'Today with two gyms (My gym, Riverside), one Log walk entry, synthetic new account', fixture: 'synthetic two-gym account' });

  // Unknown blank physical gear first.
  await startFromTrain(page);
  await shot(page, 'p5-unknown-blank-390', { state: 'Riverside station first visit: unidentified machine, blank load, explicit Choose machine / Use without identifying', fixture: 'synthetic account, no setup yet' });
  await chooseMachine(page, { alias: 'Near window', seat: '4', pins: '50, 55, 60' });
  await page.getByText('Riverside · Setup').waitFor();
  await logSet(page, 50, 12, 'easy');
  await shot(page, 'p5-rest-390', { state: 'Focused rest with absolute timer, Up next Leg press set 2 of 2 and Seat 4', fixture: 'synthetic Riverside leg press 50 lb × 12 easy' });
  await readyEarly(page);
  await logSet(page, 50, 12, 'easy');
  await finishEarly(page);

  // Second session at Riverside: prefilled next pin + Plan + edit + history.
  await startFromTrain(page);
  await expectField(page, 'Load (lb)', '55');
  await shot(page, 'p5-known-alias-prefill-390', { state: 'Returning Riverside machine with alias Near window, seat 4, exact previous session and prefilled 55 lb next pin', fixture: 'synthetic returning session, same equipment ID' });
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  await shot(page, 'p5-plan-390', { state: 'Plan sheet listing remaining stations', fixture: 'synthetic active draft' });
  await page.keyboard.press('Escape');
  await logSet(page, 55, 11, 'easy');
  await readyEarly(page);
  // Another station for plan variety? finish partial after one set.
  await page.getByRole('button', { name: 'Recorded sets' }).click();
  await page.getByRole('dialog').waitFor();
  await shot(page, 'p5-recorded-sets-390', { state: 'Recorded sets sheet with one unsubmitted 55 lb × 11 set', fixture: 'synthetic draft' });
  await page.getByRole('button', { name: 'Edit set' }).first().click().catch(async () => {
    await page.getByRole('dialog').getByRole('button', { name: /^Edit/ }).first().click();
  });
  await page.getByRole('dialog').waitFor();
  await shot(page, 'p5-recorded-edit-390', { state: 'Unsubmitted set correction sheet with load/reps/effort and Cancel/Save set', fixture: 'synthetic draft set' });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.keyboard.press('Escape');
  await finishEarly(page);
  await page.goto(`${base}/history`);
  await page.locator('a[href^="/history/"]').first().click();
  await page.locator('h2').first().waitFor();
  await shot(page, 'p5-history-session-390', { state: 'Saved session detail with machine sets and saved-to-history state', fixture: 'synthetic partial sessions' });

  // Add synthetic dated sessions for progress chart/table (different local dates) via real API.
  const snap = await api(page, userId, 'GET', `/api/machines/snapshot?gymId=${riverside.id}`);
  const nearWindow = snap.setups.find((s) => s.alias === 'Near window');
  const lift = async (dateIso, lb, equipmentId, label) => {
    const at = Date.parse(dateIso);
    await api(page, userId, 'POST', '/api/machines', {
      version: 2, kind: 'lift', id: crypto.randomUUID(), gymId: riverside.id, generation: 1,
      sets: [0, 1].map((i) => ({
        station: 'leg-press', variant: 'standard', machineNumber: '', lb,
        reps: 10, easy: false, effort: null,
        equipmentId, ...(label ? { equipmentLabel: label } : {}),
        at: at + i * 1000,
      })),
    });
  };
  await lift('2026-12-17T18:05:00.000Z', 60, nearWindow.equipmentId, 'Near window');
  await lift('2026-12-16T18:05:00.000Z', 45, null, 'Unidentified machine');

  // My gym gets its own machine with the same alias.
  await page.goto(`${base}/`);
  await page.getByRole('combobox', { name: 'Gym', exact: true }).selectOption(myGymId);
  await page.waitForFunction(() => document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'My gym');
  await startFromTrain(page);
  await page.getByText('My gym · Setup').waitFor();
  await chooseMachine(page, { alias: 'Near window', seat: '1', pins: '30, 40, 50' });
  await logSet(page, 40, 12, 'unknown');
  await finishEarly(page);

  // Progress on My gym (only its own machine) then Riverside (known + unknown).
  await page.goto(`${base}/progress`);
  await page.getByRole('heading', { name: 'Progress by machine' }).waitFor();
  await shot(page, 'p5-progress-390', { state: 'Progress by exact machine at My gym: Near window · My gym, recorded sets table and compact chart area', fixture: 'synthetic My gym session; Riverside same-alias excluded' });
  await page.goto(`${base}/`);
  await page.getByRole('combobox', { name: 'Gym', exact: true }).selectOption(riverside.id);
  await page.waitForFunction(() => document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'Riverside');
  await page.goto(`${base}/progress`);
  await page.getByRole('heading', { name: 'Progress by machine' }).waitFor();
  const machineSelect = page.getByRole('combobox', { name: 'Machine', exact: true });
  await machineSelect.locator('option', { hasText: 'Unrecognized equipment' }).waitFor({ state: 'attached' });
  await shot(page, 'p5-progress-two-gyms-390', { state: 'Progress at Riverside: matching-gym exact gear Near window plus separate unknown identity bucket; other gym excluded', fixture: 'synthetic multi-gym sessions' });
  await machineSelect.selectOption({ label: await machineSelect.locator('option', { hasText: 'Unrecognized equipment' }).innerText() });
  await page.waitForTimeout(150);
  await shot(page, 'p5-progress-unknown-390', { state: 'Progress unknown identity bucket: Unrecognized equipment · Leg press, never fed into exact prefill', fixture: 'synthetic explicit unknown session' });

  // Walk dialog blank/preset, pending offline-ish flow and recovery sheet.
  await page.goto(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor();
  await page.getByRole('button', { name: 'Log walk', exact: true }).first().click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Miles').waitFor();
  await shot(page, 'p5-walk-dialog-blank-390', { state: 'Log walk dialog with blank actual miles/minutes and explicit 1 mi preset', fixture: 'synthetic walk entry' });
  await dialog.getByRole('button', { name: 'Use 1 mi preset', exact: true }).click();
  await shot(page, 'p5-walk-dialog-preset-390', { state: 'Log walk dialog after explicit 1 mi preset (editable 1 mi / 20 min)', fixture: 'synthetic walk preset' });
  await dialog.getByLabel('Miles').fill('0.5');
  await dialog.getByLabel('Minutes').fill('10');

  await page.route('**/api/machines', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const raw = route.request().postData() ?? '';
    if (raw.includes('"kind":"walk"')) {
      return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Synthetic pending walk (capture)' }) });
    }
    return route.continue();
  });
  await dialog.getByRole('button', { name: 'Save walk', exact: true }).click();
  await page.getByText('0.50 mi waiting to sync').waitFor({ timeout: 15_000 });
  await shot(page, 'p5-walk-pending-390', { state: 'Today with 0.50 mi walk waiting to sync and separate confirmed total', fixture: 'synthetic 503 walk flush; never counted as confirmed' });
  await page.getByRole('button', { name: 'Open sync details' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Check save status' }).waitFor();
  await shot(page, 'p5-recovery-390', { state: 'Sync and recovery sheet for queued walk with operation ID, receipt check and recovery controls', fixture: 'synthetic queued walk' });
  await page.getByRole('button', { name: 'Close' }).click();
  await page.unroute('**/api/machines');

  // Native pairing card + durable review UI with synthetic overlap.
  const sourceId = crypto.randomUUID();
  const grant = await pairV2(page, userId, sourceId);
  const manualWalkId = crypto.randomUUID();
  await api(page, userId, 'POST', '/api/machines', {
    version: 2, kind: 'walk', id: manualWalkId, generation: 1, miles: 0.4, minutes: 6,
    at: Date.now(), localDate: '2026-12-19', timeZone: 'UTC', datePrecision: 'date-only',
  });
  const nativeRes = await page.request.post(`${base}/api/native/health-events`, {
    headers: { authorization: `Bearer ${grant.token}`, 'x-forwarded-for': nextIp(ipSeed++), 'content-type': 'application/json' },
    data: JSON.stringify({
      protocolVersion: 2,
      event: {
        version: 2, operationId: crypto.randomUUID(), source: 'apple-health', sourceId, kind: 'walk',
        eventAt: '2026-12-19T18:00:00.000Z', sampleKey: crypto.createHash('sha256').update(`p5-capture-sample-${Date.now()}`).digest('hex'),
        payload: { endAt: '2026-12-19T18:20:00.000Z', distanceM: 1200 },
      },
    }),
  });
  if (!nativeRes.ok()) throw new Error('native synthetic event failed');
  // Use real clock for settings/pairing countdown accuracy.
  await page.clock.setSystemTime(new Date());
  await page.goto(`${base}/settings#health-reviews`);
  const reviewItem = page.getByTestId('native-review-item').first();
  await reviewItem.waitFor({ timeout: 15_000 });
  await reviewItem.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot(page, 'p5-native-review-390', { state: 'Settings → Imports to review with synthetic native/manual overlap review; source comparison and actions', fixture: 'synthetic paired native walk + manual date-only walk' });
  const pairButton = page.getByRole('button', { name: 'Pair iPhone companion' });
  await pairButton.scrollIntoViewIfNeeded();
  await pairButton.click();
  await page.getByTestId('native-pairing-code').waitFor({ timeout: 15_000 });
  await page.getByTestId('native-pairing-code').scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await shot(page, 'p5-native-pairing-390', { state: 'Settings → Apple Health companion pairing code/QR (synthetic account, localhost development host)', fixture: 'synthetic disposable account, localhost host' });

  // Offline generic public shell in a fresh context (installs the worker on
  // Today, never visits /history online, then opens that deep URL offline).
  const offlineCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
    serviceWorkers: 'allow',
  });
  await offlineCtx.addCookies(await context.cookies());
  const offlineWarm = await offlineCtx.newPage();
  await offlineWarm.goto(`${base}/`);
  await offlineWarm.getByTestId('today-week-summary').waitFor();
  await offlineWarm.evaluate(async () => { await navigator.serviceWorker.ready; });
  if (!(await offlineWarm.evaluate(() => Boolean(navigator.serviceWorker.controller)))) await offlineWarm.reload();
  await offlineWarm.waitForFunction(async () => Boolean(await caches.match('/offline.html', { ignoreSearch: true })));
  await offlineWarm.close();
  await offlineCtx.setOffline(true);
  const offlinePage = await offlineCtx.newPage();
  await offlinePage.goto(`${base}/history`, { waitUntil: 'domcontentloaded' });
  await offlinePage.getByRole('heading', { name: /You’re offline/ }).waitFor();
  await shot(offlinePage, 'p5-offline-shell-390', { state: 'Generic public offline shell opened for deep /history URL offline; no private identity/body/history shown', fixture: 'synthetic signed-in account; no cached private HTML' });
  await offlinePage.close();
  await offlineCtx.close();

  // Desktop Today and 320px 200% station identity layout.
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light', locale: 'en-US', timezoneId: 'America/Los_Angeles' });
  await desktop.context().addCookies(await context.cookies());
  await desktop.goto(`${base}/`);
  await desktop.getByTestId('today-week-summary').waitFor();
  await shot(desktop, 'p5-today-1440', { state: 'Desktop 1440 Today with gym selector, single Log walk, pending/confirmed state and week panel', fixture: 'synthetic account' });
  await desktop.close();

  await page.goto(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor();
  await startFromTrainAt(page, myGymId);
  // deterministic known machine at My gym? current active gym is Riverside; startFromTrain uses active gym Riverside.
  await page.getByRole('button', { name: 'Choose machine', exact: true }).click().catch(() => {});
  const dlg = page.getByRole('dialog');
  if (await dlg.isVisible().catch(() => false)) {
    await dlg.getByLabel('Alias (optional)').fill('Near window');
    await dlg.getByRole('button', { name: 'Save details' }).click();
    await dlg.waitFor({ state: 'detached' });
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    const style = document.createElement('style');
    style.id = 'p5-zoom';
    style.textContent = 'html { font-size: 200% !important; }';
    document.head.appendChild(style);
  });
  await page.waitForTimeout(200);
  const identityAction = page.getByRole('button', { name: /^(Details|Choose machine)$/ }).first();
  if ((await identityAction.count()) > 0) {
    await identityAction.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -window.innerHeight * 0.38));
  }
  await page.waitForTimeout(150);
  await shot(page, 'p5-zoom-200-320', { state: 'Station identity row and explicit controls at 320×568 with 200% root text (no horizontal overflow)', fixture: 'synthetic draft, zoomed text' });
  await page.evaluate(() => document.getElementById('p5-zoom')?.remove());

  // Sync selected gallery copies to site assets.
  const galleryFiles = [
    'p5-today-two-gyms-390.png',
    'p5-unknown-blank-390.png',
    'p5-known-alias-prefill-390.png',
    'p5-rest-390.png',
    'p5-walk-dialog-blank-390.png',
    'p5-walk-pending-390.png',
    'p5-recovery-390.png',
    'p5-progress-two-gyms-390.png',
    'p5-progress-unknown-390.png',
    'p5-offline-shell-390.png',
    'p5-native-review-390.png',
    'p5-native-pairing-390.png',
    'p5-zoom-200-320.png',
  ];
  for (const file of galleryFiles) fs.copyFileSync(path.join(out, file), path.join(siteOut, file));

  const manifest = {
    phase: 5,
    version: '0.4.0-beta.1',
    buildSha: sha,
    capturedAt: startedAt,
    engine: `Chromium ${browserVersion}`,
    viewportPolicy: '390x844@2x phone; 1440x900@1x desktop; 320x568@2x zoom 200%',
    fixtureNote: 'All accounts, gyms, equipment, sessions, walks, native events and reviews are synthetic; no real health or personal data.',
    command: 'APP_URL=http://localhost:3033 BUILD_SHA=<web-code-sha> node repnotch/checks/capture-phase5.mjs',
    galleryFiles,
    notCaptured: ['Watch stale/confirmed runtime (no watchOS runtime or paired Watch hardware)'],
    shots,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  if (errors.length) {
    console.error('PAGE ERRORS', errors);
    process.exitCode = 1;
  }
  console.log(`Captured ${shots.length} Phase 5 screenshots; build ${sha.slice(0, 8)}`);
} finally {
  await browser.close();
}

async function expectField(p, label, value) {
  const loc = p.getByLabel(label, { exact: true });
  const actual = await loc.inputValue();
  if (actual !== value) throw new Error(`${label} expected ${value}, got ${actual}`);
}

async function startFromTrainAt(p, gymId) {
  await p.goto(`${base}/`);
  await p.getByRole('combobox', { name: 'Gym', exact: true }).selectOption(gymId).catch(() => {});
  await startFromTrain(p);
}
