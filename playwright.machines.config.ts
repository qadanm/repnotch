import { defineConfig, devices } from '@playwright/test';

// Focused Playwright config for the Machine Day verification matrix. It adds
// WebKit (Safari's engine, the closest automated approximation of an iPhone
// browser) next to Chromium; a phone-sized emulation is not a physical iPhone.
// The main playwright.config.ts stays Chromium-only for the upstream suite.

const PORT = 3031;
const KEEP_ALIVE_MS = 60 * 60 * 1000;
const TEST_DB =
  process.env.E2E_DATABASE_URL ??
  'postgresql://gymcoach_test:gymcoach_test@localhost:5434/gymcoach_test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: ['machines.spec.ts', 'phase5-machines.spec.ts'],
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  webServer: {
    // Test server is plain http://localhost (no TLS): WebKit does not store a
    // Secure session cookie over http, so disable that flag for this test
    // harness only. Production and the self-host docs keep secure cookies on
    // HTTPS (see SETUP / docs for private HTTPS iPhone access).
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
