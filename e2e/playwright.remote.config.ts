import { defineConfig, devices } from '@playwright/test';

// Runs the journeys against an already-deployed site (no local web servers).
// Usage: E2E_BASE_URL=https://serein-studio.netlify.app playwright test --config=playwright.remote.config.ts
export default defineConfig({
  testDir: './tests',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'https://serein-studio.netlify.app',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
});
