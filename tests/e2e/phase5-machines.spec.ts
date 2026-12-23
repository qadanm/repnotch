import { expect, test, type Page } from '@playwright/test';

// These Phase 5 identity/walk flows use deterministic route interception; real
// service-worker cache/offline behavior is covered in phase5-privacy.spec.ts.
// Blocking the worker avoids a first-load update reload racing a dialog.
test.use({ serviceWorkers: 'block', extraHTTPHeaders: { 'x-forwarded-for': '10.111.8.8' } });

function uniqueEmail(prefix = 'phase5-machines') {
  return `e2e-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.dev`;
}

async function signup(page: Page) {
  const email = uniqueEmail();
  await page.goto('/signup');
  await page.getByLabel('Name').fill('Synthetic Phase 5');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  // Full-navigation signup renders Today before client hydration; wait for the
  // shell mount effect so the first click reaches the React handler.
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(window.localStorage.getItem('gymcoach-signed-in-account'))),
    )
    .toBeTruthy();
  return email;
}

async function startFromTrain(page: Page) {
  await page.goto('/machines');
  await page
    .getByRole('button', { name: /Start full body|Start another full body|Open full body plan/ })
    .click();
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
}

async function saveSetup(page: Page, values: { alias?: string; seat?: string }) {
  const choose = page.getByRole('button', { name: 'Choose machine', exact: true });
  if ((await choose.count()) > 0) await choose.first().click();
  else await page.getByRole('button', { name: 'Details', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  if (values.alias !== undefined) await dialog.getByLabel('Alias (optional)').fill(values.alias);
  if (values.seat !== undefined) await dialog.getByLabel('Seat position').fill(values.seat);
  const saved = page.waitForResponse(
    (res) =>
      res.url().endsWith('/api/machines/setup') &&
      res.request().method() === 'POST' &&
      res.status() === 200,
    { timeout: 15_000 },
  );
  await dialog.getByRole('button', { name: 'Save details' }).click();
  await saved;
  await expect(dialog).toBeHidden();
}

async function logOneSet(page: Page, lb: string, reps: string) {
  await page.getByLabel('Load (lb)', { exact: true }).fill(lb);
  await page.getByLabel('Reps', { exact: true }).fill(reps);
  await page.getByLabel('Effort (optional)').selectOption('unknown');
  await page.getByRole('button', { name: /Log set [12] of 2/ }).click();
  await expect(page.getByTestId('rest-panel')).toBeVisible();
}

async function finishEarly(page: Page) {
  const direct = page.getByRole('button', { name: 'Finish early', exact: true });
  if (await direct.isVisible().catch(() => false)) {
    await direct.click();
  } else {
    // On focused rest the secondary finish action lives in the Plan sheet.
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Finish early' }).click();
  }
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
}

test('physical identity: two gyms sharing one alias stay isolated; switching gym during a draft only affects the next workout', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signup(page);
  const accountId = await page.evaluate(
    () => window.localStorage.getItem('gymcoach-signed-in-account') ?? '',
  );
  const gymRes = await page.request.post('/api/gyms', {
    headers: { 'x-account': accountId },
    data: { name: 'Riverside', makeActive: false },
  });
  expect(gymRes.ok()).toBeTruthy();

  // Before hydration the native select can otherwise accept a change that
  // has no listener and never reaches the server. Check the actual SSR form.
  const initial = await page.request.get('/');
  expect(initial.ok()).toBeTruthy();
  expect(
    await page.evaluate(
      (html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        return doc.querySelector<HTMLSelectElement>('select[aria-label="Gym"]')?.disabled;
      },
      await initial.text(),
    ),
  ).toBe(true);
  await page.reload();
  const gymSelect = page.getByRole('combobox', { name: 'Gym', exact: true });
  await expect(gymSelect).toBeEnabled();
  await expect(gymSelect.locator('option')).toHaveText(['My gym', 'Riverside']);
  await gymSelect.selectOption({ label: 'Riverside' });
  await expect
    .poll(
      async () =>
        page
          .getByRole('combobox', { name: 'Gym', exact: true })
          .locator('option:checked')
          .textContent(),
      {
        timeout: 15_000,
      },
    )
    .toBe('Riverside');

  // Start a draft at Riverside and capture the same human alias.
  await startFromTrain(page);
  await saveSetup(page, { alias: 'Near window', seat: '4' });
  await expect(page.getByText('Riverside · Setup')).toBeVisible();
  await expect(page.getByText('Near window').first()).toBeVisible();
  await logOneSet(page, '70', '10');
  await page.getByRole('button', { name: /End rest early/ }).click();
  await page.getByRole('link', { name: 'Exit', exact: true }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Resume workout', exact: true })).toBeVisible();

  // Switching gym on Today while this draft is active asks for confirmation
  // and applies only to the NEXT workout; the draft stays frozen at Riverside.
  const todayGym = page.getByRole('combobox', { name: 'Gym', exact: true });
  const myGymValue = await todayGym.locator('option', { hasText: 'My gym' }).getAttribute('value');
  await todayGym.selectOption(myGymValue ?? '');
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toBeVisible();
  await expect(
    confirm.getByRole('heading', { name: 'Use this gym for your next workout?' }),
  ).toBeVisible();
  await confirm.getByRole('button', { name: 'Use for next workout' }).click();
  await expect(confirm).toBeHidden();
  await expect
    .poll(
      async () =>
        page
          .getByRole('combobox', { name: 'Gym', exact: true })
          .locator('option:checked')
          .textContent(),
      {
        timeout: 15_000,
      },
    )
    .toBe('My gym');

  // Resuming still loads Riverside's frozen machine identity, seat and load,
  // never My gym's (currently empty) equipment context.
  await page.getByRole('link', { name: 'Resume workout', exact: true }).click();
  await expect(page).toHaveURL(/\/machines$/);
  await expect(page.locator('#station-heading')).toHaveText('Leg press');
  await expect(page.getByText('Riverside · Setup')).toBeVisible();
  await expect(page.getByText(/Seat 4/).first()).toBeVisible();
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('70');
  await finishEarly(page);

  // Next workout uses the newly selected gym with the SAME alias on a distinct
  // physical equipment row.
  await startFromTrain(page);
  await expect(page.getByText('My gym · Setup')).toBeVisible();
  await saveSetup(page, { alias: 'Near window', seat: '1' });
  await logOneSet(page, '40', '12');
  await finishEarly(page);

  // Progress at My gym shows only its own physical equipment and load.
  await page.goto('/progress');
  const selector = page.getByRole('combobox', { name: 'Machine', exact: true });
  await expect(selector.locator('option')).toHaveText(['Near window · My gym · 1 set']);
  const detail = page.getByTestId('machine-progress-detail');
  await expect(detail.getByRole('table', { name: 'Recorded sets on Near window' })).toContainText(
    '40 lb',
  );
  await expect(detail).not.toContainText('70 lb');

  // Switching the active gym back to Riverside shows only Riverside history.
  await page.goto('/');
  const homeGym = page.getByRole('combobox', { name: 'Gym', exact: true });
  const riversideValue = await homeGym
    .locator('option', { hasText: 'Riverside' })
    .getAttribute('value');
  await homeGym.selectOption(riversideValue ?? '');
  await expect
    .poll(
      async () =>
        page
          .getByRole('combobox', { name: 'Gym', exact: true })
          .locator('option:checked')
          .textContent(),
      {
        timeout: 15_000,
      },
    )
    .toBe('Riverside');
  await page.goto('/progress');
  const riversideSelector = page.getByRole('combobox', { name: 'Machine', exact: true });
  await expect(riversideSelector.locator('option')).toHaveText(['Near window · Riverside · 1 set']);
  const riversideDetail = page.getByTestId('machine-progress-detail');
  await expect(
    riversideDetail.getByRole('table', { name: 'Recorded sets on Near window' }),
  ).toContainText('70 lb');
  await expect(riversideDetail).not.toContainText('40 lb');
});

test('physical identity: unidentified gear is explicit, starts with blank load and is grouped separately from exact machines', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signup(page);
  await startFromTrain(page);
  await expect(page.getByText('No machine identified')).toBeVisible();
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Choose machine', exact: true })).toBeVisible();

  // Explicit "use without identifying" keeps the load blank and never invents
  // an exact-machine suggestion or pin.
  await page.getByRole('button', { name: 'Use without identifying', exact: true }).click();
  // The explicit-unknown mutation is async in IndexedDB; the action disappears
  // once applied (and its blank entry reset completed) before we type load.
  await expect(
    page.getByRole('button', { name: 'Use without identifying', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText('No machine identified')).toBeVisible();
  await expect(page.getByLabel('Load (lb)', { exact: true })).toHaveValue('');
  await page.getByLabel('Load (lb)', { exact: true }).fill('42.5');
  await page.getByLabel('Reps', { exact: true }).fill('10');
  await page.getByLabel('Effort (optional)').selectOption('unknown');
  await page.getByRole('button', { name: /Log set 1 of 2/ }).click();
  await expect(page.getByTestId('rest-panel')).toBeVisible();

  const liftRequest = page.waitForRequest(
    (req) => req.url().endsWith('/api/machines') && req.method() === 'POST',
  );
  await finishEarly(page);
  const body = JSON.parse((await liftRequest).postData() ?? '{}') as {
    version?: number;
    gymId?: string;
    generation?: number;
    sets?: Array<{ equipmentId?: string | null; equipmentLabel?: string; load?: unknown }>;
  };
  expect(body.version).toBe(2);
  expect(body.gymId).toBeTruthy();
  expect(body.generation).toBe(1);
  expect(body.sets?.[0]?.equipmentId).toBeNull();
  expect(body.sets?.[0]?.equipmentLabel).toBe('Unidentified machine');
  // The decimal was edited by the user after the field was blank, so the exact
  // typed load metadata is preserved alongside canonical lb.
  expect(body.sets?.[0]?.load).toEqual({ value: '42.5', unit: 'lb' });

  await page.goto('/progress');
  const selector = page.getByRole('combobox', { name: 'Machine', exact: true });
  await expect(selector.locator('option')).toHaveText([
    'Unrecognized equipment · Leg press · 1 set (unknown identity)',
  ]);
  const detail = page.getByTestId('machine-progress-detail');
  await expect(detail).toHaveAttribute('data-machine-key', 'unknown:Leg press');
  await expect(
    detail.getByRole('table', { name: /Recorded sets on Unrecognized equipment/ }),
  ).toContainText('42.5 lb');
  await expect(
    page.getByRole('img', { name: /Recorded load on Unrecognized equipment.*over time/ }),
  ).toHaveCount(0);
});

test('cardio dialog: blank defaults, local IDB commit before flush, pending vs confirmed and typed backup', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signup(page);
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();

  let releaseFetch: (() => void) | null = null;
  const held = new Promise<void>((resolve) => {
    releaseFetch = resolve;
  });
  let walkRequests = 0;
  await page.route('**/api/machines', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    let parsed: { kind?: string; activity?: string } | null = null;
    try {
      parsed = JSON.parse(request.postData() ?? '{}') as { kind?: string; activity?: string };
    } catch {
      parsed = null;
    }
    if (parsed?.kind === 'cardio' && parsed.activity === 'walk') {
      walkRequests += 1;
      await held;
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Synthetic offline cardio' }),
      });
    }
    return route.continue();
  });

  const cardio = page.getByRole('region', { name: 'Optional cardio' });
  await cardio.getByRole('button', { name: 'Add cardio', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /^Walk/ }).click();
  await expect(dialog.getByLabel('Duration (minutes)')).toHaveValue('');
  await expect(dialog.getByLabel('Distance (optional)')).toHaveValue('');
  await expect(dialog.getByRole('button', { name: 'Save cardio', exact: true })).toBeDisabled();
  await dialog.getByLabel('Unit').selectOption('mi');
  await dialog.getByLabel('Distance (optional)').fill('0.5');
  await dialog.getByLabel('Duration (minutes)').fill('10');
  const clickedAt = Date.now();
  await dialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
  // Local IndexedDB commit closes the dialog before the held network flush.
  await expect(dialog).toBeHidden({ timeout: 1500 });
  expect(Date.now() - clickedAt).toBeLessThan(1500);
  await expect.poll(() => walkRequests, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
  await expect(cardio.getByText('1 activity waiting to sync')).toBeVisible();
  await expect(page.getByText(/\/ 1 mi today/)).toHaveCount(0);
  expect(releaseFetch).toBeTruthy();
  releaseFetch!();
  // The failed flush leaves the immutable cardio operation queued, never
  // counted as confirmed.
  await expect(page.getByTestId('sync-status')).toContainText(/waiting to sync/, {
    timeout: 15_000,
  });
  await expect(cardio.getByText('1 activity waiting to sync')).toBeVisible();

  const outbox = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('GymCoachDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rows = await new Promise<Array<{ kind: string; status: string; body: string }>>(
      (resolve, reject) => {
        const tx = db.transaction('machineOutbox', 'readonly');
        const request = tx.objectStore('machineOutbox').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      },
    );
    db.close();
    return rows;
  });
  const queuedWalk = outbox.find((row) => row.kind === 'cardio');
  expect(queuedWalk).toBeTruthy();
  expect(['queued', 'syncing', 'action-required']).toContain(queuedWalk!.status);
  const queuedBody = JSON.parse(queuedWalk!.body) as Record<string, unknown>;
  expect(queuedBody).toMatchObject({
    version: 3,
    kind: 'cardio',
    activity: 'walk',
    durationSec: 600,
    distance: { value: 0.5, unit: 'mi' },
    generation: 1,
  });
  expect(typeof queuedBody.localDate).toBe('string');
  expect(typeof queuedBody.zone).toBe('string');

  // Reconnect after the short retry backoff: the queued operation flushes once
  // with the same immutable body and becomes confirmed.
  await page.unroute('**/api/machines');
  await page.waitForTimeout(2300);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(cardio.getByRole('listitem').filter({ hasText: '0.5 mi' }).first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText('1 activity waiting to sync')).toHaveCount(0);
  const backup = (await (await page.request.get('/api/backup')).json()) as {
    sessions: Array<{
      sets: Array<{
        exerciseName: string | null;
        cardioActivity: string | null;
        enteredDistance: string | null;
        enteredDistanceUnit: string | null;
        durationSec: number | null;
      }>;
    }>;
  };
  const walks = backup.sessions.filter((session) =>
    session.sets.some((set) => set.exerciseName === 'Walking'),
  );
  expect(walks).toHaveLength(1);
  expect(walks[0]!.sets[0]).toMatchObject({
    cardioActivity: 'walk',
    enteredDistance: '0.5',
    enteredDistanceUnit: 'mi',
    durationSec: 600,
  });
  // The recorded set appears in machine/cardio history with typed distance and
  // source/precision labels, not generic strength metrics.
  await page.goto('/history');
  await page.locator('a[href^="/history/"]').first().click();
  await expect(page.getByRole('heading', { name: 'Walk', level: 1 })).toBeVisible();
  const detail = page.getByTestId('cardio-session-detail');
  await expect(detail).toContainText('Walk');
  await expect(detail).toContainText('10:00');
  await expect(detail).toContainText('0.5 mi');
  await expect(detail).toContainText('Manual entry');
  await expect(detail).toContainText('Date only · no start time recorded');
  await expect(detail).not.toContainText('1RM');
});
