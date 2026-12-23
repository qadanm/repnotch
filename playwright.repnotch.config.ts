import { defineConfig, devices } from '@playwright/test';

// Focused verification matrix for the Repnotch flows (Today, pin selector,
// circuit recovery, walks, weekly loads, upgrade/export and media removal).
// Chromium and WebKit both run against a production build; WebKit emulation is
// not a physical iPhone. The main playwright.config.ts stays Chromium-only for
// the upstream suite, and playwright.machines.config.ts covers Phase 1's
// Machine Day matrix on both engines.

const PORT = 3031;
const KEEP_ALIVE_MS = 60 * 60 * 1000;
const TEST_DB =
  process.env.E2E_DATABASE_URL ??
  'postgresql://gymcoach_test:gymcoach_test@localhost:5434/gymcoach_test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: [
    'repnotch.spec.ts',
    'exercise-media.spec.ts',
    'phase5-privacy.spec.ts',
    'phase7.spec.ts',
  ],
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  timeout: 90_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  webServer: {
    command: `DATABASE_URL='${TEST_DB}' JWT_SECRET='e2e-test-secret-at-least-32-characters' LLM_PROVIDER='demo' SESSION_COOKIE_SECURE='false' next start -p ${PORT} --keepAliveTimeout ${KEEP_ALIVE_MS}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
