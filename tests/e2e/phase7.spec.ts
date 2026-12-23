import { expect, test, type Page } from '@playwright/test';

// A fresh client IP per test keeps synthetic signups out of the shared per-IP
// registration rate-limit bucket across repeated runs and engines.
test.beforeEach(async ({ context }) => {
  const ip = `10.${111 + Math.floor(Math.random() * 90)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`;
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': ip });
});

function uniqueEmail(prefix = 'phase7') {
  return `e2e-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.dev`;
}

async function signup(page: Page, name = 'Synthetic Phase 7') {
  const email = uniqueEmail();
  await page.goto('/signup');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('supersecret');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(window.localStorage.getItem('gymcoach-signed-in-account'))),
    )
    .toBeTruthy();
  return email;
}

async function finishEarly(page: Page) {
  const direct = page.getByRole('button', { name: 'Finish early', exact: true });
  if (await direct.isVisible().catch(() => false)) await direct.click();
  else {
    await page.getByRole('button', { name: 'Plan', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Finish early' }).click();
  }
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.getByRole('button', { name: 'Save partial workout' }).click();
  await expect(page.getByText('Workout saved to history.')).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL('/');
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
}

test.describe('Phase 7 history, timezone and responsive integrity', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('date-only cardio has no invented clock and machine history aligns with the viewer zone', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.clock.install({ time: new Date('2026-12-22T18:00:00.000Z') });
    await signup(page);

    // Optional date-only cardio with blank distance and no start time.
    await page.getByRole('button', { name: 'Add cardio', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /^Walk/ }).click();
    await dialog.getByLabel('Duration (minutes)').fill('12');
    await dialog.getByRole('button', { name: 'Save cardio', exact: true }).click();
    await expect(dialog).toBeHidden();
    const recent = page.getByRole('region', { name: 'Optional cardio' });
    await expect(recent.getByRole('listitem')).toHaveCount(1, { timeout: 15_000 });
    await expect(recent.getByRole('listitem').first()).toContainText('12:00');
    await expect(recent.getByRole('listitem').first()).toContainText('No distance recorded');

    // One machine set recorded at 10:00 local (18:00 server UTC).
    await page.getByRole('button', { name: 'Start machine workout', exact: true }).click();
    await expect(page.locator('#station-heading')).toHaveText('Leg press');
    await page.getByRole('button', { name: 'Choose machine', exact: true }).click();
    const details = page.getByRole('dialog');
    await details.getByLabel('Machine label (optional)').fill('1');
    await details.getByLabel('Seat position').fill('4');
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/machines/setup') && r.status() === 200,
    );
    await details.getByRole('button', { name: 'Save details' }).click();
    await saved;
    await expect(details).toBeHidden();
    await page.getByLabel('Load (lb)', { exact: true }).fill('50');
    await page.getByLabel('Reps', { exact: true }).fill('10');
    await page.getByRole('button', { name: /Log set 1 of 2/ }).click();
    await expect(page.getByTestId('rest-panel')).toBeVisible();
    await page.getByRole('button', { name: /End rest early/ }).click();
    await finishEarly(page);
    await expect(page.getByRole('link', { name: 'View session' })).toBeVisible();
    await page.getByRole('link', { name: 'View session' }).click();
    await expect(page.getByRole('heading', { name: 'Machine workout', level: 1 })).toBeVisible();
    await expect(page).toHaveURL((url) => url.searchParams.get('tz') === 'America/Los_Angeles');
    // Viewer zone (America/Los_Angeles) time badge, not the UTC server clock.
    const machineHeader = (await page.locator('main').innerText()).slice(0, 700);
    expect(machineHeader).toMatch(/10:00/);
    expect(machineHeader).not.toMatch(/06:00|18:00/);
    await expect(page.getByTestId('machine-session-detail')).toContainText('50 lb');

    // History index: date-only cardio says Time not recorded; machine row uses
    // machine-specific title and sets/machine summary, never generic volume.
    await page.goto('/history');
    await expect(page.getByRole('heading', { name: 'History', level: 1 })).toBeVisible();
    await expect(page).toHaveURL((url) => url.searchParams.get('tz') === 'America/Los_Angeles');
    const day = page.getByRole('button', { name: /22.*2 workouts/i });
    if (await day.count()) await day.click();
    const list = page.locator('main');
    await expect(list).toContainText('Time not recorded');
    await expect(list).toContainText('Partial machine workout');
    await expect(list).not.toContainText('Free session');
    await expect(list).not.toContainText(/272 kg|kg vol/i);

    // Date-only cardio detail keeps local date and no fabricated start time.
    await page.locator('a[href^="/history/"]').filter({ hasText: /^Walk/ }).first().click();
    await expect(page.getByRole('heading', { name: 'Walk', level: 1 })).toBeVisible();
    const cardioDetail = page.getByTestId('cardio-session-detail');
    await expect(cardioDetail).toContainText('12:00');
    await expect(cardioDetail).toContainText('No distance recorded');
    await expect(cardioDetail).toContainText('Date only · no start time recorded');
    await expect(cardioDetail).toContainText('Manual entry');
    await expect(cardioDetail).not.toContainText(/\b(AM|PM)\b/);
    await expect(cardioDetail).not.toContainText('1RM');
  });

  test('settings reflows without horizontal overflow at 320, 390 and 430', async ({ page }) => {
    await signup(page);
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/settings');
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `settings overflow at ${width}px`).toBeLessThanOrEqual(1);
      const choose = page.getByRole('button', { name: /Choose Strong CSV file/ });
      await expect(choose).toBeVisible();
      const box = await choose.boundingBox();
      expect(box).toBeTruthy();
      expect(box!.x + box!.width, `choose button right edge at ${width}px`).toBeLessThanOrEqual(
        width + 1,
      );
    }
  });

  test('timezone boundary renders Today and Progress without hydration page errors', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    // 03:30 UTC on Dec 23 is still Dec 22 in Los Angeles: the exact day
    // boundary where server UTC and browser local dates diverge.
    await page.clock.install({ time: new Date('2026-12-23T03:30:00.000Z') });
    const errors: string[] = [];
    let currentRoute = 'signup';
    page.on('pageerror', (error) => errors.push(`pageerror @ ${currentRoute}: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error' && /hydrat|418|did not match/i.test(message.text())) {
        errors.push(`console @ ${currentRoute}: ${message.text()}`);
      }
    });
    await signup(page);
    // Let the first signed-in render and its route prefetches finish before
    // the next full navigation. Keep the error listeners active throughout.
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    for (const route of ['/progress', '/more', '/history', '/settings', '/']) {
      currentRoute = route;
      await page.goto(route);
      await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
      await page.waitForTimeout(250);
    }
    expect(errors).toEqual([]);
  });
});
