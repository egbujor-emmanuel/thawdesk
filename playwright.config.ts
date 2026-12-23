import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/** Drives the built site against Stellar's test network. Uses the Chrome already on the machine. */
export default defineConfig({
  testDir: 'e2e',
  // Each step is a real transaction, about 5 seconds, and new accounts take up to 45.
  timeout: 300_000,
  expect: { timeout: 60_000 },
  // Every test makes its own accounts, so they can run side by side.
  fullyParallel: true,
  workers: 4,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: { ...devices['Desktop Chrome'], channel: 'chrome', baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: { command: `npm run preview -w @thawdesk/web -- --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: false },
});
