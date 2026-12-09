import { defineConfig, devices } from '@playwright/test'

/**
 * Design V3 Gate 2 截图专用：
 *   pnpm exec playwright test -c playwright.gate2-shots.config.ts
 *
 * 约定：
 * - 先 `pnpm run build`，再用 preview 静态服
 * - 截图写到 tmp/design-v3/after；每张旁写 *.meta.json（commit/viewport/theme/locale）
 * - 浅色 1440 为矩阵入口；深色 / 1024 / 390 待骨架扩矩阵时再开
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/gate2-v3-shots.mock.spec.ts'],
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'tmp/design-v3/after/gate2-report.json' }]],
  outputDir: 'tmp/design-v3/after/test-results',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
    locale: 'en-US',
    trace: 'off',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
