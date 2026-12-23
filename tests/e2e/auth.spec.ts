import { test, expect } from '@playwright/test';

// Each spec file registers through the app's real per-IP rate limit
// (register:<ip>, 5 per 60s). A dedicated client IP per file keeps UI signups
// out of the shared default bucket so back-to-back runs stay green (issue #292).
test.use({ extraHTTPHeaders: { 'x-forwarded-for': '10.111.1.1' } });

// Auth flow does not require an LLM key, only a migrated database.
test('a new user can sign up, log out and sign back in', async ({ page }) => {
  const email = `e2e-${Date.now()}@test.dev`;
  const password = 'supersecret';

  // Sign up
  await page.goto('/signup');
  await page.getByLabel('Name').fill('E2E User');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');
  // Wait until the client shell has hydrated (SyncBootstrap records the account
  // in localStorage in its mount effect) before clicking a client-only button.
  await expect
    .poll(() => page.evaluate(() => Boolean(localStorage.getItem('gymcoach-signed-in-account'))))
    .toBeTruthy();

  // Log out (the logout control lives in the app shell)
  await page.getByRole('button', { name: /log ?out|sign ?out/i }).click();
  await expect(page).toHaveURL(/\/login$/);
  // Full-navigation logout reloads the login document; wait for scripts/
  // hydration before submitting so the React handler (not a native POST) runs.
  await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});

  // Sign back in
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/');
});
