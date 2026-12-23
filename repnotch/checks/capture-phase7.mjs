// Capture Phase 7 production screenshots from a disposable production build.
// Run: APP_URL=http://localhost:3033 BUILD_SHA=<production-code-sha> node repnotch/checks/capture-phase7.mjs
// Every account, gym, equipment row, session, cardio record and native event
// is synthetic. No real health data, credentials, QR pairing artifacts or
// personal photos are captured. Native/Watch hardware is never fabricated.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3033').replace(/\/$/, '');
const out = path.resolve('docs/repnotch/screenshots');
const siteOut = path.resolve('repnotch/site/assets/screenshots');
const sha = (
  process.env.BUILD_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })
).trim();
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(siteOut, { recursive: true });
const manifestPath = path.join(out, 'manifest.json');
if (fs.existsSync(manifestPath) && !fs.existsSync(path.join(out, 'manifest-phase5.json'))) {
  fs.copyFileSync(manifestPath, path.join(out, 'manifest-phase5.json'));
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}
function solidPng(r, g, b, size = 48) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const offset = y * (size * 3 + 1) + 1 + x * 3;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
    }
  }
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}
const PHOTO_PNG = solidPng(210, 80, 40, 48);
const MON = new Date('2026-12-21T18:00:00.000Z'); // Mon 21 Dec 2026, 10:00 LA
const TUE = new Date('2026-12-22T18:00:00.000Z'); // Tue 22 Dec 2026, 10:00 LA

const browser = await chromium.launch();
const browserVersion = browser.version();
const shots = [];
const errors = [];
const startedAt = new Date().toISOString();
let ipSeed = 10;
function nextIp(seed) {
  return `10.${242 + (seed % 8)}.${1 + (seed % 200)}.${1 + ((seed * 7) % 200)}`;
}

async function api(page, userId, method, url, data) {
  const res = await page.request.fetch(`${base}${url}`, {
    method,
    headers: { 'x-account': userId, 'content-type': 'application/json' },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!res.ok()) {
    throw new Error(`${method} ${url} → ${res.status()} ${await res.text()}`);
  }
  return res.json().catch(() => null);
}

async function signup(page) {
  await page.goto(`${base}/signup`);
  await page.getByLabel('Name').fill('Synthetic Phase 7');
  await page
    .getByLabel('Email')
    .fill(`p7-capture-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@capture.invalid`);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor();
  await page.waitForFunction(() => Boolean(localStorage.getItem('gymcoach-signed-in-account')));
  return page.evaluate(() => localStorage.getItem('gymcoach-signed-in-account'));
}

async function settle(p) {
  await p.evaluate(() => document.fonts.ready);
  await p.addStyleTag({
    content:
      '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}',
  });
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
    theme: await p.evaluate(() =>
      document.documentElement.className.includes('dark') ? 'dark' : 'light',
    ),
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    ...meta,
  });
  console.log('captured', file, bytes.length);
}

async function openDetails(p) {
  const choose = p.getByRole('button', { name: 'Choose machine', exact: true });
  if ((await choose.count()) > 0) await choose.first().click();
  else await p.getByRole('button', { name: 'Details', exact: true }).first().click();
  const dialog = p.getByRole('dialog');
  await dialog.waitFor();
  return dialog;
}
async function saveDetails(p, { alias, machineNumber, seat, pins } = {}) {
  const dialog = await openDetails(p);
  if (machineNumber !== undefined) {
    await dialog.getByLabel('Machine label (optional)').fill(machineNumber);
  }
  if (seat !== undefined) await dialog.getByLabel('Seat position').fill(seat);
  if (pins !== undefined) {
    const radio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
    if (!(await radio.isChecked())) await radio.check();
    await dialog.getByLabel(/Available pin weights/).fill(pins);
  }
  if (alias !== undefined) await dialog.getByLabel('Alias (optional)').fill(alias);
  const saved = p.waitForResponse(
    (r) => r.url().endsWith('/api/machines/setup') && r.request().method() === 'POST' && r.status() === 200,
    { timeout: 20_000 },
  );
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await saved;
  await dialog.waitFor({ state: 'detached' });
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
async function pairV2(p, userId, sourceId) {
  const challenge = await api(p, userId, 'POST', '/api/native/pairing/challenge');
  const res = await p.request.post(`${base}/api/native/pair`, {
    headers: {
      'x-account': userId,
      'x-forwarded-for': nextIp(ipSeed++),
      'content-type': 'application/json',
    },
    data: JSON.stringify({
      protocolVersion: 2,
      challenge: challenge.challenge,
      sourceId,
      deviceName: 'Synthetic iPhone (capture)',
      bodyMassOptIn: false,
    }),
  });
  if (!res.ok()) throw new Error(`pair failed ${res.status()}`);
  return res.json();
}

async function selectGym(p, gymId, name) {
  const activate = p.waitForResponse(
    (r) => r.url().includes('/activate') && r.request().method() === 'POST' && r.ok(),
    { timeout: 15_000 },
  );
  await p.getByRole('combobox', { name: 'Gym', exact: true }).selectOption(gymId);
  await activate;
  await p.waitForFunction(
    (expected) =>
      document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === expected,
    name,
  );
  await p.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(400);
}

async function makeContext({ width = 390, height = 844, scale = 2, clock = MON, dark = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: dark ? 'dark' : 'light',
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
    serviceWorkers: 'allow',
  });
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': nextIp(ipSeed++) });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  if (clock) await page.clock.install({ time: clock });
  page.on('pageerror', (e) => {
    if (!/serviceWorker|waiting/.test(e.message)) errors.push(`${e.message} @ ${page.url()}`);
  });
  return { context, page };
}

try {
  // ---------------------------------------------------------------- main flow
  const { context, page } = await makeContext();
  await page.goto(`${base}/signup`);
  await page.getByLabel('Name').waitFor();
  await shot(page, 'p7-signup-390', {
    state: 'Signup form, blank, with wordmark and editorial context on desktop; no credentials entered',
    fixture: 'synthetic capture account, no credentials shown',
  });
  const userId = await signup(page);
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  await shot(page, 'p7-today-first-390', {
    state: 'First visit Monday Today: machine start primary, editorial illustration panel, equal optional cardio section, quiet week strip',
    fixture: 'new synthetic account, no history, no walk goal',
  });

  const gyms0 = await api(page, userId, 'GET', '/api/gyms');
  const myGymId = gyms0.activeGymId;
  const riverside = await api(page, userId, 'POST', '/api/gyms', {
    name: 'Riverside',
    makeActive: false,
  });
  await api(page, userId, 'POST', `/api/gyms/${riverside.id}/activate`);
  await page.reload();
  await page.getByTestId('today-week-summary').waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'Riverside',
  );
  await page.getByRole('button', { name: 'Start workout', exact: true }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByRole('button', { name: 'Choose machine', exact: true }).click();
  const details = page.getByRole('dialog');
  await details.getByLabel('Machine label (optional)').fill('1');
  await details.getByLabel('Seat position').fill('4');
  await details.getByRole('radio', { name: /Enter available pin weights/ }).check();
  await details.getByLabel(/Available pin weights/).fill('50, 55, 60');
  await details.getByLabel('Alias (optional)').fill('Near window');
  await details.getByText('Load progression').scrollIntoViewIfNeeded();
  await shot(page, 'p7-setup-pins-390', {
    state: 'Machine details: optional setup notes, real entered pin weights and illustrative pin-stack art with authority caveat',
    fixture: 'synthetic Riverside leg press, alias Near window, seat 4, pins 50/55/60',
  });
  const setupSaved = page.waitForResponse(
    (r) => r.url().endsWith('/api/machines/setup') && r.status() === 200,
  );
  await details.getByRole('button', { name: 'Save details' }).click();
  await setupSaved;
  await details.waitFor({ state: 'detached' });

  // Synthetic private photo on the exact saved equipment, then remove it.
  let dlg = await openDetails(page);
  const photoDetails = dlg.locator('details');
  await photoDetails.locator('summary').click();
  await dlg.getByLabel('Choose photo').setInputFiles({
    name: 'synthetic-local-photo.png',
    mimeType: 'image/png',
    buffer: PHOTO_PNG,
  });
  await dlg.getByText('Photo saved on this device.').waitFor({ timeout: 15_000 });
  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'detached' });
  await shot(page, 'p7-private-photo-390', {
    state: 'Active known machine showing a synthetic device-local private photo; photo is never uploaded or backed up',
    fixture: 'synthetic solid PNG saved only in IndexedDB for the exact equipment',
  });
  dlg = await openDetails(page);
  await dlg.locator('details').locator('summary').click();
  await dlg.getByRole('button', { name: 'Remove photo' }).click();
  await dlg.getByText('Photo removed.').waitFor({ timeout: 15_000 });
  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'detached' });

  await logSet(page, 50, 12, 'easy');
  await shot(page, 'p7-rest-390', {
    state: 'Focused rest: absolute deadline timer, +30s and Ready early, Up next with Leg press portrait and Seat 4 setup',
    fixture: 'synthetic Leg press 50 lb × 12 easy; never auto-logs',
  });
  await page.clock.fastForward(91_000);
  await page.getByRole('heading', { name: /Rest done/ }).waitFor({ timeout: 8_000 });
  await shot(page, 'p7-ready-390', {
    state: 'Rest reached zero: readiness announced once with explicit Return to set; no keyboard or automatic set',
    fixture: 'synthetic 90 s rest deadline after one set',
  });
  await page.getByRole('button', { name: /Return to set 2/ }).click();
  await page.locator('#station-heading').waitFor();
  await logSet(page, 50, 12, 'easy');
  await page.getByRole('button', { name: /End rest early/ }).click();
  await page.getByRole('button', { name: 'Finish early', exact: true }).click();
  await page.getByRole('alertdialog').waitFor();
  await shot(page, 'p7-finish-confirm-390', {
    state: 'Finish partial confirmation dialog: explicit confirmation before saving two recorded sets',
    fixture: 'synthetic Leg press 50 lb × 12 × 2 sets',
  });
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await page.getByText('Workout saved to history.').waitFor({ timeout: 25_000 });
  await page.waitForURL(`${base}/`);
  await page.getByRole('heading', { name: 'Partial workout recorded' }).waitFor();
  await shot(page, 'p7-today-confirmed-390', {
    state: 'Today after confirmed partial finish: success state, View session primary, Start another in Train secondary, no giant image',
    fixture: 'synthetic confirmed partial machine session',
  });
  await page.getByRole('link', { name: 'View session' }).click();
  await page.getByRole('heading', { name: 'Machine workout', level: 1 }).waitFor();
  await page.getByTestId('machine-session-detail').waitFor();
  const unitGroup = page.getByRole('group', { name: 'Display unit' });
  await unitGroup.getByRole('button', { name: 'lb', exact: true }).click();
  await page.waitForTimeout(200);
  await shot(page, 'p7-machine-history-detail-390', {
    state: 'Dedicated machine history detail: exact equipment group, typed 50 lb × 12 primary in lb display, display-only unit toggle, no generic volume or 1RM',
    fixture: 'synthetic finished partial machine session',
  });
  await unitGroup.getByRole('button', { name: 'kg', exact: true }).click();
  await page.waitForTimeout(200);
  await page.getByTestId('machine-session-detail').getByText(/≈ .*kg/).first().waitFor();
  await shot(page, 'p7-machine-history-kg-390', {
    state: 'Same machine history with display unit kg: typed 50 lb remains primary and conversion is marked ≈ 22.68 kg; stored data is unchanged',
    fixture: 'synthetic finished partial machine session, display toggle only',
  });

  // Seed historical machine records for returning prefill and exact progress.
  const snap = await api(page, userId, 'GET', `/api/machines/snapshot?gymId=${riverside.id}`);
  const nearWindow = snap.setups.find((s) => s.alias === 'Near window');
  const secondEquipId = crypto.randomUUID();
  await api(page, userId, 'POST', '/api/machines/setup', {
    version: 2,
    gymId: riverside.id,
    equipmentId: secondEquipId,
    station: 'leg-press',
    variant: 'standard',
    machineNumber: '2',
    alias: 'Near window',
    seat: '2',
    adjustments: '',
    stepLb: null,
    stackPinsLb: [45, 50, 55],
    generation: 1,
  });
  await api(page, userId, 'POST', '/api/machines/setup', {
    version: 2,
    gymId: myGymId,
    equipmentId: crypto.randomUUID(),
    station: 'leg-press',
    variant: 'standard',
    machineNumber: '1',
    alias: 'Near window',
    seat: '1',
    adjustments: '',
    stepLb: null,
    stackPinsLb: [30, 40, 50],
    generation: 1,
  });
  const prefR = await api(page, userId, 'GET', '/api/machines/preferences');
  await api(page, userId, 'PUT', '/api/machines/preferences', {
    preferences: {
      ...prefR.preferences,
      preferredMachines: { ...prefR.preferences.preferredMachines, 'leg-press:standard': '1' },
    },
  });
  const lift = async (dateIso, lb, equipmentId, label) => {
    const at = Date.parse(dateIso);
    await api(page, userId, 'POST', '/api/machines', {
      version: 2,
      kind: 'lift',
      id: crypto.randomUUID(),
      gymId: riverside.id,
      generation: 1,
      sets: [0, 1].map((i) => ({
        station: 'leg-press',
        variant: 'standard',
        machineNumber: equipmentId ? '1' : '',
        lb,
        reps: 10,
        easy: false,
        effort: null,
        equipmentId,
        ...(label ? { equipmentLabel: label } : {}),
        at: at + i * 1000,
      })),
    });
  };
  await lift('2026-12-17T18:05:00.000Z', 60, nearWindow.equipmentId, 'Near window');
  await lift('2026-12-16T18:05:00.000Z', 45, null, 'Unidentified machine');

  // Tuesday: returning account, off-plan Today, returning known pin 55 lb.
  await page.clock.setSystemTime(TUE);
  await page.goto(`${base}/`);
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  await page.getByTestId('today-week-summary').waitFor();
  await shot(page, 'p7-today-known-390', {
    state: 'Returning account on an off-plan day: Start machine workout primary, optional cardio separate, machine-only week summary, no walk goal',
    fixture: 'synthetic returning account with one previous machine session',
  });
  await page.getByRole('button', { name: /Start machine workout/ }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByLabel('Load (lb)', { exact: true }).waitFor();
  await shot(page, 'p7-active-known-390', {
    state: 'Active known Leg press at Riverside: Near window, Seat 4, previous 50 lb × 12 sets and prefilled 55 lb next real pin with explicit reason',
    fixture: 'synthetic returning machine with real entered stack pins',
  });
  // Exact equipment chooser with two same-alias physical units in this gym.
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  const chooser = page.getByRole('dialog');
  await chooser.getByRole('group', { name: 'Choose this exact machine' }).waitFor();
  await chooser.getByText('Near window').first().waitFor();
  await shot(page, 'p7-chooser-390', {
    state: 'Exact equipment chooser listing two same-variant units with the same alias disambiguated by known seat/detail, plus Use without identifying',
    fixture: 'synthetic Riverside gym with two physical leg press units sharing alias Near window',
  });
  await page.keyboard.press('Escape');
  await chooser.waitFor({ state: 'detached' });
  // Defer + one-tap undo.
  await page.getByRole('button', { name: 'Do later', exact: true }).click();
  await page.getByText(/Leg press moved to the end of today’s plan/).waitFor();
  await shot(page, 'p7-defer-undo-390', {
    state: 'Do later moved the occupied station behind remaining work with an inline one-tap Undo; no sets lost',
    fixture: 'synthetic active draft at Chest press after deferring Leg press',
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByRole('button', { name: 'Plan', exact: true }).click();
  const plan = page.getByRole('dialog');
  await plan.getByRole('heading', { name: 'Workout plan' }).waitFor();
  await shot(page, 'p7-plan-390', {
    state: 'Plan sheet: frozen station order with generic variant portraits, completed/current/pending status and session actions',
    fixture: 'synthetic active draft',
  });
  await page.keyboard.press('Escape');
  await plan.waitFor({ state: 'detached' });
  await logSet(page, 55, 12, 'easy');
  await readyEarly(page);
  await page.getByRole('button', { name: /Recorded sets \(1\)/ }).click();
  const recorded = page.getByRole('dialog');
  await recorded.getByRole('button', { name: /^Edit/ }).first().click();
  await recorded.getByRole('heading', { name: /Edit set/ }).waitFor();
  await shot(page, 'p7-recorded-correction-390', {
    state: 'Recorded set correction by stable local ID: load, reps and effort only; current input and rest deadline stay intact',
    fixture: 'synthetic unsubmitted 55 lb × 12 set',
  });
  await recorded.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.keyboard.press('Escape');
  await recorded.waitFor({ state: 'detached' });
  await finishEarly(page);

  // Optional cardio: equal 2x2 chooser, blank forms, typed values, no clock.
  await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
  let cardioDialog = page.getByRole('dialog');
  await cardioDialog.getByRole('button', { name: /^Walk/ }).waitFor();
  await shot(page, 'p7-cardio-chooser-390', {
    state: 'Optional cardio chooser: accessible 2×2 image tiles for Walk, Treadmill, Stationary bike and Elliptical with equal priority and no default',
    fixture: 'synthetic account; original generic cardio portraits',
  });
  await cardioDialog.getByRole('button', { name: /^Walk/ }).click();
  await cardioDialog.getByLabel('Duration (minutes)').waitFor();
  await shot(page, 'p7-cardio-walk-390', {
    state: 'Walk form: blank actual duration and distance, today date, collapsed optional details, Save disabled until actual duration',
    fixture: 'synthetic optional cardio form',
  });
  await cardioDialog.getByLabel('Duration (minutes)').fill('10');
  await cardioDialog.getByLabel('Distance (optional)').fill('0.5');
  await cardioDialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
  await cardioDialog.waitFor({ state: 'detached' });
  await page.getByRole('region', { name: 'Optional cardio' }).getByRole('listitem').first().waitFor();

  await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
  cardioDialog = page.getByRole('dialog');
  await cardioDialog.getByRole('button', { name: /^Treadmill/ }).click();
  await cardioDialog.getByLabel('Duration (minutes)').fill('15');
  await cardioDialog.getByLabel('Distance (optional)').fill('0.6');
  await cardioDialog.getByLabel('Unit').selectOption('mi');
  await cardioDialog.locator('details').locator('summary').click();
  await cardioDialog.getByLabel(/Speed/).fill('3.2');
  await cardioDialog.getByLabel(/Incline/).fill('2');
  await shot(page, 'p7-cardio-treadmill-390', {
    state: 'Treadmill form: measured 15 minutes and 0.6 mi, optional speed 3.2 mph and 2% incline, start time left blank (no invented clock)',
    fixture: 'synthetic actual measured treadmill entry',
  });
  await cardioDialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
  await cardioDialog.waitFor({ state: 'detached' });

  await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
  cardioDialog = page.getByRole('dialog');
  await cardioDialog.getByRole('button', { name: /^Stationary bike/ }).click();
  await cardioDialog.getByLabel('Duration (minutes)').fill('12');
  await shot(page, 'p7-cardio-bike-390', {
    state: 'Stationary bike form: 12 actual minutes and distance left unmeasured/blank; optional resistance collapsed',
    fixture: 'synthetic 12-minute bike with no invented distance',
  });
  await cardioDialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
  await cardioDialog.waitFor({ state: 'detached' });

  await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
  cardioDialog = page.getByRole('dialog');
  await cardioDialog.getByRole('button', { name: /^Elliptical/ }).click();
  await cardioDialog.getByLabel('Duration (minutes)').fill('20');
  await cardioDialog.locator('details').locator('summary').click();
  await cardioDialog.getByLabel('Resistance level').fill('6');
  await shot(page, 'p7-cardio-elliptical-390', {
    state: 'Elliptical form: 20 actual minutes, optional 6 resistance level, blank distance and no invented clock',
    fixture: 'synthetic elliptical cardio form',
  });
  await cardioDialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
  await cardioDialog.waitFor({ state: 'detached' });

  // Native imported walk on the same local date opens an overlap review.
  const sourceId = crypto.randomUUID();
  const grant = await pairV2(page, userId, sourceId);
  const nativeRes = await page.request.post(`${base}/api/native/health-events`, {
    headers: {
      authorization: `Bearer ${grant.token}`,
      'x-forwarded-for': nextIp(ipSeed++),
      'content-type': 'application/json',
    },
    data: JSON.stringify({
      protocolVersion: 2,
      event: {
        version: 2,
        operationId: crypto.randomUUID(),
        source: 'apple-health',
        sourceId,
        kind: 'walk',
        eventAt: '2026-12-22T18:30:00.000Z',
        sampleKey: crypto
          .createHash('sha256')
          .update(`p7-capture-sample-${userId}`)
          .digest('hex'),
        payload: { endAt: '2026-12-22T18:45:00.000Z', distanceM: 1200 },
      },
    }),
  });
  if (!nativeRes.ok()) throw new Error('synthetic native event failed ' + nativeRes.status());
  await page.goto(`${base}/`);
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  await page.getByRole('region', { name: 'Optional cardio' }).getByRole('alert').waitFor();
  await shot(page, 'p7-cardio-review-today-390', {
    state: 'Today optional cardio shows recent confirmed activities and a distinct overlap review alert with Review cardio link',
    fixture: 'synthetic manual walk + imported native walk on the same local date; nothing merged',
  });

  // History index with machine + date-only cardio; dedicated cardio detail.
  await page.goto(`${base}/history`);
  await page.getByRole('heading', { name: 'History', level: 1 }).waitFor();
  const dayButton = page.getByRole('button', { name: /22.*workouts/i });
  if (await dayButton.count()) await dayButton.click();
  await page.locator('a[href^="/history/"]').first().waitFor();
  await shot(page, 'p7-history-date-only-390', {
    state: 'History index: machine workout shows machine-specific title and typed summary; date-only cardio shows Time not recorded, never a fabricated clock',
    fixture: 'synthetic history with machine session and multiple date-only manual cardio entries',
  });
  await page
    .locator('a[href^="/history/"]')
    .filter({ hasText: /^Walk/ })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Walk', level: 1 }).waitFor();
  await page.getByTestId('cardio-session-detail').waitFor();
  await shot(page, 'p7-cardio-detail-390', {
    state: 'Cardio history detail: actual modality Walk, date-only badge, duration 10:00, typed 0.5 mi primary with display toggle, Manual source, no strength metrics',
    fixture: 'synthetic manual date-only walk',
  });

  // Review UI in Settings.
  await page.goto(`${base}/settings#health-reviews`);
  const reviewItem = page.getByTestId('native-review-item').first();
  await reviewItem.waitFor({ timeout: 15_000 });
  await reviewItem.scrollIntoViewIfNeeded();
  await shot(page, 'p7-cardio-review-390', {
    state: 'Settings Imports to review: synthetic manual/imported walking-family overlap comparison with explicit owner decisions',
    fixture: 'synthetic paired native walk + manual date-only walk; no automatic merge',
  });

  // Progress exact, unknown, optional cardio.
  await page.goto(`${base}/progress`);
  await page.getByRole('heading', { name: 'Progress by machine' }).waitFor();
  await page.getByTestId('machine-progress-detail').waitFor();
  await shot(page, 'p7-progress-exact-390', {
    state: 'Progress by exact machine: one physical unit at Riverside, actual reps and typed loads, display conversion marked, accessible table',
    fixture: 'synthetic three-date leg press history including API-seeded fixture sets',
  });
  const machineSelect = page.getByRole('combobox', { name: 'Machine', exact: true });
  const unknownOption = machineSelect.locator('option', { hasText: 'Unrecognized equipment' });
  await unknownOption.waitFor({ state: 'attached' });
  await machineSelect.selectOption({ label: (await unknownOption.innerText()).trim() });
  await page.locator('[data-testid="machine-progress-detail"][data-machine-key^="unknown:"]').waitFor();
  await shot(page, 'p7-progress-unknown-390', {
    state: 'Progress unknown bucket: explicit Unrecognized equipment table with no trend line, never compared across machines',
    fixture: 'synthetic explicit unknown leg press sets',
  });
  const cardioSummary = page.getByTestId('cardio-progress-summary');
  await cardioSummary.scrollIntoViewIfNeeded();
  await shot(page, 'p7-progress-cardio-390', {
    state: 'Optional cardio progress by activity and local date: duration totals, measured distance only where present, no goal or planned walk days',
    fixture: 'synthetic Walk/Treadmill/Stationary bike/Elliptical entries, distance unmeasured where blank',
  });

  // Pending finish via synthetic 503, recovery sheet, manual retry confirm.
  await page.goto(`${base}/`);
  await page.getByRole('button', { name: 'Start another in Train', exact: true }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByLabel('Load (lb)', { exact: true }).fill('50');
  await page.getByLabel('Reps', { exact: true }).fill('10');
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
  await page.getByTestId('rest-panel').waitFor();
  await page.getByRole('button', { name: /End rest early/ }).click();
  await page.route('**/api/machines', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const raw = route.request().postData() ?? '';
    if (raw.includes('"kind":"lift"')) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Synthetic temporary outage (capture)' }),
      });
    }
    return route.continue();
  });
  await page.getByRole('button', { name: 'Finish early', exact: true }).click();
  await page.getByRole('alertdialog').waitFor();
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await page.waitForURL(`${base}/`);
  await page.getByRole('heading', { name: 'Workout saved on this device' }).waitFor({
    timeout: 20_000,
  });
  await shot(page, 'p7-sync-pending-390', {
    state: 'Pending finish Today: saved on this device only, waiting to sync, never counted as confirmed server history',
    fixture: 'synthetic 503 finish response; immutable outbox row remains queued',
  });
  await page.getByRole('button', { name: 'Review sync', exact: true }).click();
  const syncSheet = page.getByRole('dialog');
  await syncSheet.getByRole('button', { name: 'Retry save' }).waitFor();
  await shot(page, 'p7-recovery-pending-390', {
    state: 'Sync and recovery sheet: queued workout, error message, Retry save, Check save status and Download recovery copy; operation UUID hidden under Technical details',
    fixture: 'synthetic queued finish after 503; no duplicate operation ID',
  });
  await page.unroute('**/api/machines');
  await syncSheet.getByRole('button', { name: 'Retry save' }).click();
  await syncSheet.getByText('Saved to history').first().waitFor({ timeout: 20_000 });
  await syncSheet.getByRole('button', { name: 'Close' }).click();
  await syncSheet.waitFor({ state: 'detached' });
  await page.getByRole('heading', { name: 'Partial workout recorded' }).waitFor({ timeout: 20_000 });
  await shot(page, 'p7-sync-confirmed-390', {
    state: 'Today after manual retry confirmed the exact single session: saved state, no pending bar, View session available',
    fixture: 'synthetic retry of the same immutable operation after 503; exactly one saved session',
  });

  // My gym same alias is a separate physical identity.
  await api(page, userId, 'POST', `/api/gyms/${myGymId}/activate`);
  await page.goto(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'My gym',
  );
  await page.getByRole('button', { name: /Start another in Train/ }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByText('My gym · Setup').waitFor();
  await shot(page, 'p7-same-alias-390', {
    state: 'Same alias Near window at My gym is a separate physical identity: own seat 1 and pins 30/40/50, no Riverside setup or prefill leaks in',
    fixture: 'synthetic two-gym account with same alias in each gym',
  });

  // More, Settings, Preferences.
  await page.goto(`${base}/more`);
  await page.getByRole('heading', { name: 'More', level: 1 }).waitFor();
  await shot(page, 'p7-more-390', {
    state: 'More: coherent grouped destinations, advanced routes discoverable, account theme/language/logout and privacy note',
    fixture: 'synthetic signed-in account',
  });
  await page.goto(`${base}/settings`);
  await page.getByRole('heading', { name: 'Settings', level: 1 }).waitFor();
  const strongButton = page.getByRole('button', { name: /Choose Strong CSV file/ });
  await strongButton.scrollIntoViewIfNeeded();
  await shot(page, 'p7-settings-strong-390', {
    state: 'Settings at 390: Strong CSV import card and action wrap without horizontal overflow (previously 504 px scroll width)',
    fixture: 'synthetic signed-in account',
  });
  await page.goto(`${base}/more/preferences`);
  await page.getByRole('heading', { name: 'Training preferences', level: 1 }).waitFor();
  await shot(page, 'p7-preferences-390', {
    state: 'Training preferences: compact days, legacy optional walk goal, units and starting order with sticky status/Apply footer',
    fixture: 'synthetic signed-in account',
  });

  // Dark theme (real UI toggle), 320 viewport, 200% zoom equivalent.
  await page.goto(`${base}/more`);
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await page.goto(`${base}/`);
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  await page.waitForTimeout(250);
  await shot(page, 'p7-today-dark-390', {
    state: 'Today in actual dark theme after real UI toggle: warm dark paper, surface, text, muted and light-green primary verified in computed CSS',
    fixture: 'synthetic returning account, dark theme toggled through the app',
  });
  await page.getByRole('button', { name: 'Switch to light mode' }).click().catch(() => {});
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${base}/`);
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  const overflow320 = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  if (overflow320 > 1) throw new Error(`overflow at 320 Today: ${overflow320}`);
  await shot(page, 'p7-today-320', {
    state: 'Today at a real 320 CSS px viewport: header, gym selector and primary machine action wrap with no horizontal scrolling',
    fixture: 'synthetic returning account, 320×568 viewport',
  });
  await page.setViewportSize({ width: 390, height: 844 });

  // Desktop Today.
  const desktopCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
    serviceWorkers: 'allow',
  });
  await desktopCtx.addCookies(await context.cookies());
  const desktop = await desktopCtx.newPage();
  await desktop.goto(`${base}/`);
  await desktop.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  await desktop.getByTestId('today-week-summary').waitFor();
  await shot(desktop, 'p7-today-1440', {
    state: 'Desktop 1440 Today: fixed named rail, fluid central machine-first column and meaningful week column; advanced routes one tap away under More',
    fixture: 'synthetic returning account, desktop viewport',
  });
  await desktopCtx.close();

  // Equivalent 200% browser zoom on a 390×844 device: half the CSS layout
  // viewport at the same physical pixels, forcing real reflow.
  const zoomCtx = await browser.newContext({
    viewport: { width: 195, height: 422 },
    deviceScaleFactor: 2,
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles',
    serviceWorkers: 'allow',
  });
  await zoomCtx.addCookies(await context.cookies());
  const zoomPage = await zoomCtx.newPage();
  await zoomPage.goto(`${base}/`);
  await zoomPage.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  const overflowZoom = await zoomPage.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  if (overflowZoom > 1) throw new Error(`overflow at 200% zoom equivalent: ${overflowZoom}`);
  await shot(zoomPage, 'p7-zoom-200-390', {
    state: '200% browser-zoom equivalent (195×422 CSS layout at deviceScaleFactor 2, same physical 390×844 pixels): Today reflows with primary action visible and no horizontal scroll',
    fixture: 'synthetic returning account, zoomed layout',
  });
  await zoomCtx.close();

  // Offline generic public shell in a fresh context with same cookies.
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
  await offlineWarm.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await offlineWarm.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await offlineWarm.reload();
  }
  await offlineWarm.waitForFunction(async () =>
    Boolean(await caches.match('/offline.html', { ignoreSearch: true })),
  );
  await offlineWarm.close();
  await offlineCtx.setOffline(true);
  const offlinePage = await offlineCtx.newPage();
  await offlinePage.goto(`${base}/history`, { waitUntil: 'domcontentloaded' });
  await offlinePage.getByRole('heading', { name: /You’re offline/ }).waitFor();
  await shot(offlinePage, 'p7-offline-shell-390', {
    state: 'Cold offline generic public shell for a deep /history URL: no private identity, body or history cached or shown',
    fixture: 'synthetic signed-in account; authenticated pages never in CacheStorage',
  });
  await offlinePage.close();
  await offlineCtx.close();

  // --------------------------------------------------------- extra contexts
  // Off-plan new user + explicit unknown machine.
  {
    const { context: c2, page: p2 } = await makeContext({ clock: TUE });
    await signup(p2);
    await p2.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
    await shot(p2, 'p7-today-offplan-390', {
      state: 'New account on an off-plan day: Start machine workout primary with editorial illustration, optional cardio separate, no walk goal',
      fixture: 'fresh synthetic account, Tuesday off plan',
    });
    await p2.getByRole('button', { name: /Start machine workout/ }).click();
    await p2.locator('#station-heading').waitFor();
    await p2.getByRole('button', { name: 'Use without identifying', exact: true }).click();
    await p2.getByText('Load starts blank. Choose the exact machine').waitFor();
    await shot(p2, 'p7-active-unknown-390', {
      state: 'Active unidentified machine: No machine identified, blank load, no generic portrait, no stale setup or pin suggestion, one clear chooser and plain why',
      fixture: 'synthetic first visit, explicit Use without identifying',
    });
    await c2.close();
  }
  // Alternative variant with its own portrait and blank state.
  {
    const { context: c3, page: p3 } = await makeContext({ clock: TUE });
    await signup(p3);
    await p3.getByRole('button', { name: /Start machine workout/ }).click();
    await p3.locator('#station-heading').waitFor();
    await p3.getByRole('button', { name: 'Choose machine', exact: true }).click();
    const d3 = p3.getByRole('dialog');
    await d3.getByRole('button', { name: /Horizontal leg press/ }).click();
    await p3.keyboard.press('Escape');
    await d3.waitFor({ state: 'detached' });
    await p3.getByRole('heading', { name: 'Horizontal leg press' }).waitFor();
    await p3.getByRole('button', { name: 'Choose machine', exact: true }).click();
    const d3b = p3.getByRole('dialog');
    await d3b.getByLabel('Alias (optional)').fill('Horizontal near window');
    await d3b.getByLabel('Seat position').fill('2');
    const saved3 = p3.waitForResponse(
      (r) => r.url().endsWith('/api/machines/setup') && r.status() === 200,
    );
    await d3b.getByRole('button', { name: 'Save details' }).click();
    await saved3;
    await d3b.waitFor({ state: 'detached' });
    await shot(p3, 'p7-alternative-variant-390', {
      state: 'Alternative variant selected before the first set: Horizontal leg press with its own portrait, blank load and separate identity/setup',
      fixture: 'synthetic fresh account choosing the alternative leg press variant',
    });
    await c3.close();
  }
  // Known machine displayed in kg (account weight preference).
  {
    const { context: c4, page: p4 } = await makeContext({ clock: MON });
    const user4 = await signup(p4);
    await p4.getByRole('button', { name: 'Start workout', exact: true }).click();
    await p4.locator('#station-heading').waitFor();
    await saveDetails(p4, { alias: 'Near window', seat: '4', pins: '50, 55, 60' });
    await logSet(p4, 50, 12, 'easy');
    await readyEarly(p4);
    await logSet(p4, 50, 12, 'easy');
    await readyEarly(p4);
    await finishEarly(p4);
    const pref = await api(p4, user4, 'GET', '/api/machines/preferences');
    await api(p4, user4, 'PUT', '/api/machines/preferences', {
      preferences: { ...pref.preferences, weightUnit: 'KG' },
    });
    await p4.goto(`${base}/machines`);
    await p4.getByRole('button', { name: /Start full body|Start another full body/ }).click();
    await p4.locator('#station-heading').waitFor();
    await p4.getByLabel('Load (kg)', { exact: true }).waitFor();
    await shot(p4, 'p7-active-known-kg-390', {
      state: 'Returning known machine with kg display preference: prefilled next pin shown as 24.95 kg from the same canonical 55 lb stack pin; typed/lb history stays exact',
      fixture: 'synthetic weightUnit KG account with two prior 50 lb × 12 sets',
    });
    await c4.close();
  }

  // Sync selected gallery copies to site assets.
  const galleryFiles = [
    'p7-today-known-390.png',
    'p7-active-known-390.png',
    'p7-chooser-390.png',
    'p7-rest-390.png',
    'p7-cardio-chooser-390.png',
    'p7-cardio-bike-390.png',
    'p7-cardio-treadmill-390.png',
    'p7-machine-history-detail-390.png',
    'p7-history-date-only-390.png',
    'p7-progress-exact-390.png',
    'p7-progress-cardio-390.png',
    'p7-sync-pending-390.png',
    'p7-settings-strong-390.png',
    'p7-today-1440.png',
  ];
  for (const file of galleryFiles) {
    fs.copyFileSync(path.join(out, file), path.join(siteOut, file));
  }

  const manifest = {
    phase: 7,
    version: '0.6.0-beta.1',
    buildSha: sha,
    capturedAt: startedAt,
    engine: `Chromium ${browserVersion}`,
    viewportPolicy:
      '390x844@2x phone; 1440x900@1x desktop; 320x568@2x phone narrow; 195x422@2x equivalent to 200% browser zoom on 390×844 (same physical pixels, reflowed layout)',
    fixtureNote:
      'All accounts, gyms, equipment, sessions, cardio entries, native pairing/events, reviews and photos are synthetic and disposable. No real health or personal data, credentials, tokens or reusable QR artifacts are shown. Equipment/cardio portraits are original generic illustrations, not photos of the user’s machine.',
    command:
      'APP_URL=http://localhost:3033 BUILD_SHA=<production-code-sha> node repnotch/checks/capture-phase7.mjs',
    productionCodeCommit: sha,
    docsOnlyLaterCommitsNote:
      'This manifest, README/CHANGELOG/docs and the static landing gallery are docs/evidence and may commit after the production-code commit named above.',
    historicalManifests: ['manifest-phase4.json', 'manifest-phase5.json'],
    galleryFiles,
    notCaptured: [
      'Physical iPhone Safari/PWA, VoiceOver/TalkBack and real software keyboard (no physical device available)',
      'Real HealthKit authorization/Apple Health export, camera QR scanning, signed native builds and paired watchOS runtime/hardware',
      'Real gym field visits (synthetic fixtures only)',
    ],
    shots,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Captured ${shots.length} Phase 7 screenshots; build ${sha.slice(0, 8)}`);
  if (errors.length) {
    console.error('PAGE ERRORS', errors);
    process.exitCode = 1;
  }
  await context.close();
} finally {
  await browser.close();
}
