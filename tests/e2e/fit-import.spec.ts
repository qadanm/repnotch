import { test, expect } from '@playwright/test';

// FIT cardio import (issues #249, #253): switch the settings import section to
// FIT, upload MULTIPLE binary FIT files at once, check the aggregated dry-run
// preview, confirm the batch, and find both imported cardio sessions in history.
//
// Real FIT files from the official Garmin SDK (same fixtures as the unit tests):
// a run (5 km, HR 150/175, 2026-03-15) and a ride (20 km, no HR, 2025-12-01).
const RUN_FIT_B64 =
  'DgLYUlkAAAAuRklUmYtAAAAAAAUAAQIBAoQCAoQEBIYDBIwABP8AAAAQKRlE0gQAAEEAABIACP0EhgIEhgUBAgcEhggEhgkEhhABAhEBAgHsLhlEECkZRAFg4xYAYOMWACChBwCWr/Jq';
const BIKE_FIT_B64 =
  'DgLYUkoAAAAuRklU2JJAAAAAAAUAAQIBAoQCAoQEBIYDBIwABP8AAAD4949DCQAAAEEAABIABf0EhgIEhgUBAggEhgkEhgEIBpBD+PePQwKA7jYAgIQeAIKV';
// A run carrying record samples -> a session with an HR-over-time track (#254).
const RECORDS_FIT_B64 =
  'DgLYUqwAAAAuRklUVvBAAAAAAAUAAQIBAoQCAoQEBIYDBIwABP8AAADgRTtEBwAAAEEAABQABP0EhgUEhgMBAgYChAHgRTtEAAAAAIzkDAEcRjtEIE4AAJHkDAFYRjtEQJwAAJbkDAGURjtEYOoAAJvkDAHQRjtEgDgBAKDkDAEMRztEoIYBAKXkDEIAABIAB/0EhgIEhgUBAggEhgkEhhABAhEBAgJIRztE4EU7RAFAfgUAoIYBAJalo+o=';

test('a lifter can import multiple FIT activities at once', async ({ page }) => {
  const registerRes = await page.request.post('/api/auth/register', {
    headers: { 'x-forwarded-for': '10.111.0.15' },
    data: {
      displayName: 'FIT E2E',
      email: `e2e-fit-${Date.now()}@test.dev`,
      password: 'supersecret',
    },
  });
  expect(registerRes.ok()).toBeTruthy();

  await page.goto('/settings');
  await expect(page.getByText('Import from Strong')).toBeVisible();

  // Switch the source to FIT: the copy flips to the cardio activity import.
  await page.getByLabel('Source app').click();
  await page.getByRole('option', { name: 'FIT file' }).click();
  await expect(page.getByText('Import a FIT activity')).toBeVisible();

  // Upload three binary files at once: the aggregated dry-run preview appears.
  await page.locator('input[type="file"][accept^=".fit"]').setInputFiles([
    {
      name: 'run.fit',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(RUN_FIT_B64, 'base64'),
    },
    {
      name: 'ride.fit',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(BIKE_FIT_B64, 'base64'),
    },
    {
      name: 'run-hr.fit',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(RECORDS_FIT_B64, 'base64'),
    },
  ]);

  const preview = page.getByTestId('import-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('3 activities to import');
  await expect(preview).toContainText('Biking on');

  // Confirm the batch, then find the sessions in the history.
  await page.getByRole('button', { name: /import 3 sessions/i }).click();
  await expect(page.getByTestId('import-preview')).not.toBeVisible();

  await page.goto('/history?month=2026-03&day=2026-03-15');
  await expect(page.getByRole('heading', { name: /March 15, 2026/i })).toBeVisible();
  await expect(page.getByText('Running')).toBeVisible();

  // The ride fixture starts at 2025-12-01T07:30:00Z. History groups sessions
  // by the browser's local calendar day, so compute that local date instead of
  // assuming UTC (in America/Los_Angeles the ride belongs to Nov 30, not Dec 1).
  const rideLocal = await page.evaluate(() => {
    const date = new Date('2025-12-01T07:30:00.000Z');
    const pad = (value: number) => String(value).padStart(2, '0');
    const month = `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
    const day = `${month}-${pad(date.getDate())}`;
    const label = new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
    return { month, day, label };
  });
  await page.goto(`/history?month=${rideLocal.month}&day=${rideLocal.day}`);
  await expect(
    page.getByRole('heading', { name: new RegExp(rideLocal.label.replace(',', '\\,'), 'i') }),
  ).toBeVisible();
  await expect(page.getByText('Cycling')).toBeVisible();

  // The records run starts at 2026-04-10T06:00:00Z, which is still April 9 in
  // America/Los_Angeles (PDT). History groups by the browser's local calendar
  // day, so compute that local date rather than assuming the UTC day.
  const runLocal = await page.evaluate(() => {
    const date = new Date('2026-04-10T06:00:00.000Z');
    const pad = (value: number) => String(value).padStart(2, '0');
    const month = `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
    const day = `${month}-${pad(date.getDate())}`;
    return { month, day };
  });
  await page.goto(`/history?month=${runLocal.month}&day=${runLocal.day}`);
  await page.getByRole('link', { name: /Running/ }).click();
  await expect(page.getByRole('heading', { name: 'Running' })).toBeVisible();
  await expect(page.getByTestId('activity-track-chart')).toBeVisible();
});
