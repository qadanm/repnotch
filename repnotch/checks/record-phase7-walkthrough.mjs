// Records the Phase 7 (gym-floor edition) production walkthrough: synthetic
// account, disposable server, real signed-in web app. No personal data,
// native/Watch footage, real HealthKit data or external media is included.
//
// Usage:
//   APP_URL=http://localhost:3033 OUT_DIR=<temp> \
//     node repnotch/checks/record-phase7-walkthrough.mjs
//
// Outputs to OUT_DIR: raw/walkthrough-raw.webm, timeline.json, captions.srt,
// walkthrough.mp4. The final MP4/SRT are copied into repnotch/media separately.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';

const base = (process.env.APP_URL ?? 'http://localhost:3033').replace(/\/$/, '');
const out = path.resolve(
  process.env.OUT_DIR ??
    '/private/var/folders/xl/j1hcyysn48j84hlbwf0f9dwh0000gn/T/opencode/p7-video-raw',
);
const buildSha = (
  process.env.BUILD_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' })
).trim();
const buildShort = buildSha.slice(0, 8);
const PREP_DAY = new Date('2026-12-14T18:00:00.000Z'); // Mon 14 Dec 2026, 10:00 LA
const RECORD_DAY = new Date('2026-12-22T18:00:00.000Z'); // Tue 22 Dec 2026, 10:00 LA
fs.mkdirSync(path.join(out, 'raw'), { recursive: true });

const browser = await chromium.launch();
let ipSeed = 0;
const nextIp = () => `10.252.${++ipSeed}.${10 + Math.floor(Math.random() * 200)}`;
const options = (extra = {}) => ({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: 'en-US',
  timezoneId: 'America/Los_Angeles',
  serviceWorkers: 'allow',
  extraHTTPHeaders: { 'x-forwarded-for': nextIp() },
  ...extra,
});

async function api(page, userId, method, url, data) {
  const res = await page.request.fetch(`${base}${url}`, {
    method,
    headers: { 'x-account': userId, 'content-type': 'application/json' },
    data: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!res.ok()) throw new Error(`${method} ${url} -> ${res.status()}`);
  return res.json().catch(() => null);
}

async function signup(page, prefix) {
  await page.goto(`${base}/signup`);
  await page.getByLabel('Name').fill('Synthetic Walkthrough');
  await page
    .getByLabel('Email')
    .fill(`${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@capture.invalid`);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor({ timeout: 20_000 });
  await page.waitForFunction(() => Boolean(localStorage.getItem('gymcoach-signed-in-account')));
  return page.evaluate(() => localStorage.getItem('gymcoach-signed-in-account'));
}

async function startWorkout(page) {
  const another = page.getByRole('button', { name: /Start another in Train/ });
  if ((await another.count()) > 0 && (await another.first().isVisible().catch(() => false))) {
    await another.first().click();
  } else {
    await page.getByRole('button', { name: /Start (machine )?workout/ }).click();
  }
  await page.locator('#station-heading').waitFor();
}

async function saveMachine(
  page,
  { alias = 'Near window', seat = '4', pins = '50, 55, 60' } = {},
) {
  const choose = page.getByRole('button', { name: 'Choose machine', exact: true });
  if ((await choose.count()) > 0) await choose.first().click();
  else await page.getByRole('button', { name: 'Details', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await dialog.getByLabel('Seat position').fill(seat);
  const radio = dialog.getByRole('radio', { name: /Enter available pin weights/ });
  if (!(await radio.isChecked())) await radio.check();
  await dialog.getByLabel(/Available pin weights/).fill(pins);
  await dialog.getByLabel('Alias (optional)').fill(alias);
  const saved = page.waitForResponse(
    (r) => r.url().endsWith('/api/machines/setup') && r.status() === 200,
    { timeout: 20_000 },
  );
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await saved;
  await dialog.waitFor({ state: 'detached' });
}

async function logSet(page, lb, reps, effort = 'easy') {
  await page.getByLabel('Load (lb)', { exact: true }).fill(String(lb));
  await page.getByLabel('Reps', { exact: true }).fill(String(reps));
  await page.getByLabel('Effort (optional)').selectOption(effort);
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
  await page.getByTestId('rest-panel').waitFor({ timeout: 15_000 });
}

async function readyEarly(page) {
  if ((await page.getByTestId('rest-panel').count()) === 0) return;
  await page.getByRole('button', { name: /End rest early/ }).click();
  await page.getByTestId('rest-panel').waitFor({ state: 'detached' });
}

async function finishEarlyConfirmed(page) {
  const direct = page.getByRole('button', { name: 'Finish early', exact: true });
  if (await direct.isVisible().catch(() => false)) await direct.click();
  else {
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Finish early' }).click();
  }
  await page.getByRole('alertdialog').waitFor();
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await page.getByText('Workout saved to history.').waitFor({ timeout: 25_000 });
  await page.waitForURL(`${base}/`);
}

// ---------------------------------------------------------------------------
// 1. Prepare synthetic history at two gyms with the same alias. The recording
//    session itself only uses ordinary UI controls for every visible action.
// ---------------------------------------------------------------------------
const prep = await browser.newContext(options());
const prepPage = await prep.newPage();
prepPage.setDefaultTimeout(30_000);
await prepPage.clock.install({ time: PREP_DAY });
const prepUserId = await signup(prepPage, 'p7-video-prep');
const gyms = await api(prepPage, prepUserId, 'GET', '/api/gyms');
const myGymId = gyms.activeGymId;
const riverside = await api(prepPage, prepUserId, 'POST', '/api/gyms', {
  name: 'Riverside',
  makeActive: false,
});
await api(prepPage, prepUserId, 'POST', `/api/gyms/${riverside.id}/activate`);
await prepPage.reload();
await prepPage.getByTestId('today-week-summary').waitFor();
await prepPage.waitForFunction(
  () =>
    document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'Riverside',
);
await startWorkout(prepPage);
await saveMachine(prepPage, { alias: 'Near window', seat: '4', pins: '50, 55, 60' });
await logSet(prepPage, 50, 12, 'easy');
await readyEarly(prepPage);
await logSet(prepPage, 50, 12, 'easy');
await readyEarly(prepPage);
await finishEarlyConfirmed(prepPage);

// Same alias in the other gym is a separate physical unit with its own load.
await api(prepPage, prepUserId, 'POST', `/api/gyms/${myGymId}/activate`);
await prepPage.reload();
await prepPage.getByTestId('today-week-summary').waitFor();
await prepPage.waitForFunction(
  () =>
    document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'My gym',
);
await startWorkout(prepPage);
await saveMachine(prepPage, { alias: 'Near window', seat: '1', pins: '30, 40, 50' });
await logSet(prepPage, 40, 10, 'unknown');
await readyEarly(prepPage);
await finishEarlyConfirmed(prepPage);

// Return to Riverside for the recorded returning session.
await api(prepPage, prepUserId, 'POST', `/api/gyms/${riverside.id}/activate`);
await prepPage.reload();
await prepPage.getByTestId('today-week-summary').waitFor();
await prepPage.waitForFunction(
  () =>
    document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'Riverside',
);
const storage = await prep.storageState();
await prep.close();

// ---------------------------------------------------------------------------
// 2. Record the real production UI at 390x844.
// ---------------------------------------------------------------------------
const rawDir = path.join(out, 'raw');
const context = await browser.newContext(
  options({
    storageState: storage,
    recordVideo: { dir: rawDir, size: { width: 390, height: 844 } },
  }),
);
const createdAt = Date.now();
const page = await context.newPage();
page.setDefaultTimeout(30_000);
await page.clock.install({ time: RECORD_DAY });
const errors = [];
page.on('pageerror', (e) => {
  if (!/serviceWorker|waiting/.test(e.message)) errors.push(e.message);
});
const timeline = [];
let t0 = 0;
function mark(text, hold) {
  const at = Number(((Date.now() - t0) / 1000).toFixed(2));
  timeline.push({ at, text, hold });
  console.log(`${at.toFixed(2)}s (+${(hold / 1000).toFixed(1)}s) ${text}`);
  return page.waitForTimeout(hold);
}
function cuesFromTimeline() {
  return timeline.map((entry, index) => {
    const next = timeline[index + 1];
    const end = next ? Math.min(entry.at + entry.hold / 1000, next.at - 0.12) : entry.at + entry.hold / 1000;
    return { start: entry.at, end: Math.max(entry.at + 0.6, end), text: entry.text };
  });
}
function srtTime(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
}
function srtFromCues(cues) {
  return (
    cues
      .map(
        (cue, index) =>
          `${index + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}\n`,
      )
      .join('\n')
  );
}

let videoPath;
let totalSeconds;
try {
  await page.goto(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor({ timeout: 20_000 });
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({
    content:
      '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}',
  });
  t0 = Date.now();

  // 1. Today — machine-first, optional cardio separate.
  await mark(
    `Repnotch 0.6.0-beta.1 · production build ${buildShort} · real app, synthetic account. Today starts with the machine; cardio is optional.`,
    3300,
  );

  // 2. Exact machine identification + known real next pin.
  await page.getByRole('button', { name: /Start machine workout/ }).click();
  await page.locator('#station-heading').waitFor();
  await page.getByText('Near window').first().waitFor();
  await page.getByText(/Try 55 lb/).first().waitFor();
  await mark(
    'Riverside · Near window: exact gym + equipment, saved Seat 4 and real pins 50/55/60. Next real pin 55 lb is prefilled with its reason.',
    5000,
  );
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  const chooser = page.getByRole('dialog');
  await chooser.getByRole('group', { name: 'Choose this exact machine' }).waitFor();
  await mark(
    'Choose the exact physical unit — gym + equipment ID, not the alias. The same alias in another gym never shares setup or load.',
    2700,
  );
  await page.keyboard.press('Escape');
  await chooser.waitFor({ state: 'detached' });
  await page.locator('#station-heading').waitFor();

  // 3. One-tap log + rest from absolute deadline.
  await page.getByRole('button', { name: /Log set 1 of 2/ }).click();
  await page.getByTestId('rest-panel').waitFor({ timeout: 15_000 });
  await mark(
    'One tap logs the prefilled 55 lb × 12 set. Rest follows an absolute deadline; no set is ever logged automatically.',
    4200,
  );
  await readyEarly(page);
  await page.locator('#station-heading').waitFor();

  // 4. Do later / Undo, then correct the earlier unsubmitted set by stable ID.
  await page.getByRole('button', { name: 'Do later', exact: true }).click();
  await page.getByText(/moved to the end of today’s plan/).waitFor();
  await page.locator('#station-heading').filter({ hasText: 'Chest press' }).waitFor();
  await mark(
    'Do later moves the busy station behind remaining work with one-tap Undo — no sets lost.',
    2400,
  );
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.locator('#station-heading').filter({ hasText: 'Leg press' }).waitFor();
  await page.getByRole('button', { name: /Recorded sets \(1\)/ }).click();
  const recorded = page.getByRole('dialog');
  await recorded.getByRole('button', { name: /^Edit / }).first().click();
  await recorded.getByRole('heading', { name: /Edit set/ }).waitFor();
  await recorded.getByLabel('Load (lb)').fill('56');
  await recorded.getByLabel('Reps', { exact: true }).fill('11');
  await recorded.getByLabel('Effort (optional)').selectOption('hard');
  await mark(
    'Recorded sets correct the earlier unsubmitted set by stable ID: load, reps and effort only.',
    2300,
  );
  await recorded.getByRole('button', { name: 'Save set' }).click();
  await recorded.getByText('Set corrected on this device.').waitFor();
  await page.keyboard.press('Escape');
  await recorded.waitFor({ state: 'detached' });
  await page.locator('#station-heading').waitFor();

  // 5. Partial finish — explicit confirmation, server-confirmed once.
  await page.getByRole('button', { name: 'Finish early', exact: true }).click();
  await page.getByRole('alertdialog').waitFor();
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await page.getByText('Workout saved to history.').waitFor({ timeout: 25_000 });
  await page.waitForURL(`${base}/`);
  await page.getByRole('heading', { name: 'Partial workout recorded' }).waitFor();
  await mark(
    'Finish early asks explicitly; the partial workout is saved once and confirmed on the server — not a draft.',
    3900,
  );

  // 6. Optional cardio: four equal tiles, blank values, actual bike 12 min.
  await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
  const cardio = page.getByRole('dialog');
  await cardio
    .getByRole('button', { name: /^Stationary bike/ })
    .waitFor();
  await mark(
    'Optional cardio gives walk, treadmill, stationary bike and elliptical equal priority. Nothing is preselected.',
    2700,
  );
  await cardio.getByRole('button', { name: /^Stationary bike/ }).click();
  await cardio.getByLabel('Duration (minutes)').waitFor();
  await mark(
    'Blank actual values: duration and distance are empty, and no clock or distance is invented.',
    1900,
  );
  await cardio.getByLabel('Duration (minutes)').fill('12');
  await cardio.getByRole('button', { name: 'Save cardio', exact: true }).click();
  await cardio.waitFor({ state: 'detached' });
  const cardioRegion = page.getByRole('region', { name: 'Optional cardio' });
  await cardioRegion.getByRole('listitem').first().waitFor({ timeout: 15_000 });
  await cardioRegion.getByText(/No distance recorded/).first().waitFor();
  await mark(
    '12 actual minutes on the bike with no measured distance: saved honestly as No distance recorded, never zero.',
    2800,
  );

  // 7. History: typed machine loads; date-only cardio has no invented clock.
  await page.goto(`${base}/history`);
  await page.getByRole('heading', { name: 'History', level: 1 }).waitFor();
  const day22 = page.getByRole('button', { name: /22.*workouts?/i });
  if (await day22.count()) await day22.first().click();
  await page.locator('a[href^="/history/"]').first().waitFor();
  await mark(
    'History keeps typed machine loads — and date-only cardio says Time not recorded, never a fabricated clock.',
    2700,
  );
  await page
    .locator('a[href^="/history/"]')
    .filter({ hasText: /^Stationary bike/ })
    .first()
    .click();
  await page.getByRole('heading', { name: 'Stationary bike', level: 1 }).waitFor();
  await page.getByTestId('cardio-session-detail').waitFor();
  await mark(
    'Cardio detail: 12:00, No distance recorded, Manual entry, Date only · no start time recorded — no fake strength metrics.',
    3100,
  );

  // 8. Progress by exact gym + equipment, never merged across gyms.
  await page.goto(`${base}/progress`);
  await page.getByRole('heading', { name: 'Progress by machine' }).waitFor();
  await page.getByTestId('machine-progress-detail').waitFor();
  await page.getByTestId('machine-progress-detail').getByText('Riverside', { exact: true }).first().waitFor();
  await mark(
    'Progress groups by exact gym + equipment: Riverside Near window shows only its own typed loads; unknown stays table-only.',
    2700,
  );
  await page.goto(`${base}/`);
  await page.getByTestId('today-week-summary').waitFor();
  await page.getByRole('combobox', { name: 'Gym', exact: true }).selectOption(myGymId);
  await page.waitForFunction(
    () =>
      document.querySelector('select[aria-label="Gym"] option:checked')?.textContent === 'My gym',
    { timeout: 15_000 },
  );
  await page.goto(`${base}/progress`);
  await page.getByRole('heading', { name: 'Progress by machine' }).waitFor();
  await page.getByTestId('machine-progress-detail').waitFor();
  await page.getByTestId('machine-progress-detail').getByText('My gym', { exact: true }).first().waitFor();
  await mark(
    'Switching to My gym shows its own Near window with only its 40 lb history. Labels never merge different physical units.',
    2600,
  );

  // 9. Closing: release URLs and honest limitations.
  await page.goto(`${base}/more`);
  await page.getByRole('heading', { name: 'More', level: 1 }).waitFor();
  await mark(
    'v0.6.0-beta.1 · qadanm.github.io/repnotch/ · /about/ · GitHub qadanm/repnotch. Beta: physical iPhone, VoiceOver, real gym visits, HealthKit, camera QR and Watch runtime remain unverified.',
    4300,
  );

  totalSeconds = Number(((Date.now() - t0) / 1000).toFixed(2));
  const video = page.video();
  await page.close();
  videoPath = await video.path();
  await context.close();
  await browser.close();
  const savedVideo = path.join(out, 'walkthrough-raw.webm');
  fs.copyFileSync(videoPath, savedVideo);
  const cues = cuesFromTimeline();
  const srt = srtFromCues(cues);
  fs.writeFileSync(path.join(out, 'captions.srt'), srt);
  fs.writeFileSync(
    path.join(out, 'timeline.json'),
    JSON.stringify(
      {
        base,
        buildSha,
        recordedAt: new Date().toISOString(),
        leadSeconds: Number(((t0 - createdAt) / 1000).toFixed(2)),
        totalSeconds,
        viewport: '390x844',
        locale: 'en-US',
        timezone: 'America/Los_Angeles',
        fixture: 'synthetic two-gym account; Riverside 50 lb×12×2 + My gym 40 lb×10; real UI actions only',
        cues,
        marks: timeline,
        pageErrors: errors,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`RAW ${savedVideo} total=${totalSeconds}s lead=${((t0 - createdAt) / 1000).toFixed(2)}s`);

  // Encode H.264 25 fps with a little head/tail trim so captions align to t0.
  const lead = Math.max(0, Number(((t0 - createdAt) / 1000).toFixed(2)) - 0.15);
  const ffmpeg = process.env.FFMPEG ?? '/opt/homebrew/bin/ffmpeg';
  const mp4 = path.join(out, 'walkthrough.mp4');
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-ss',
      String(lead),
      '-i',
      savedVideo,
      '-t',
      String(totalSeconds + 0.4),
      '-vf',
      'fps=25',
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-an',
      mp4,
    ],
    { stdio: 'pipe' },
  );
  fs.copyFileSync(mp4, path.join(out, 'repnotch-phase7-walkthrough.mp4'));
  fs.copyFileSync(path.join(out, 'captions.srt'), path.join(out, 'repnotch-phase7-walkthrough.srt'));
  console.log(`MP4 ${path.join(out, 'repnotch-phase7-walkthrough.mp4')}`);
  if (errors.length) {
    console.error('PAGE ERRORS', errors);
    process.exitCode = 1;
  }
} finally {
  await browser.close().catch(() => {});
}
