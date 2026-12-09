import { defineConfig, devices } from '@playwright/test'

/** Design V3 Gate 2 截图专用：pnpm exec playwright test -c playwright.gate2-shots.config.ts */
export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/gate2-v3-shots.mock.spec.ts'],
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4173',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
