import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:5179',
    headless: true,
    viewport: { width: 1280, height: 1000 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --port 5179 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:5179',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
