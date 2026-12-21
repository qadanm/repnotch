import { test, expect } from '@playwright/test';

// Upstream exercise frames are no longer distributed (data/exercise-media.json
// lists the removed files and their digests). The app must render neutral
// equipment guidance with no broken images, the old media URLs must stay
// unreachable, and protected pages still require a session.

const RETIRED_FRAME = '/exercise-media/free-exercise-db/Barbell_Bench_Press_-_Medium_Grip/0.jpg';

test.describe('exercise media removal', () => {
  test('retired frames are gone and not cached by the image optimizer', async ({ request }) => {
    const direct = await request.get(RETIRED_FRAME, { maxRedirects: 0 });
    expect(direct.status()).toBe(404);
    const optimized = await request.get(
      `/_next/image?url=${encodeURIComponent(RETIRED_FRAME)}&w=384&q=75`,
      { maxRedirects: 0 },
    );
    expect(optimized.status()).toBe(400);
  });

  test('pages still require a session', async ({ request }) => {
    const res = await request.get('/programs', { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()['location']).toContain('/login');
  });

  test('catalog and exercise viewer use neutral setup guidance, not shared images', async ({
    page,
  }) => {
    const frameRequests: string[] = [];
    await page.setExtraHTTPHeaders({
      'x-forwarded-for': `10.${223 + Math.floor(Math.random() * 20)}.${1 + Math.floor(Math.random() * 200)}.${1 + Math.floor(Math.random() * 200)}`,
    });
    page.on('request', (request) => {
      if (request.url().includes('/exercise-media/')) frameRequests.push(request.url());
    });
    const email = `e2e-media-${Date.now()}@test.dev`;
    await page.goto('/signup');
    await page.getByLabel('Name').fill('Media E2E');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('supersecret');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL('/');
    await page.goto('/exercises');
    const bench = page.getByRole('button', { name: 'View technique for Barbell bench press' });
    await expect(bench).toBeVisible();
    await expect(page.locator('img[src*="/exercise-media/"]')).toHaveCount(0);
    await bench.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Setup notes' })).toBeVisible();
    await expect(dialog.getByText(/No shared demonstration image/)).toBeVisible();
    await expect(dialog.locator('img')).toHaveCount(0);
    await dialog.getByRole('link', { name: /Search Wikimedia Commons/ }).waitFor();
    await page.keyboard.press('Escape');
    expect(frameRequests).toEqual([]);
  });
});
