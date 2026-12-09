import { defineConfig, devices } from '@playwright/test'

/**
 * Design V3 Gate 2 截图专用：
 *   pnpm run build && pnpm test:e2e:gate2-shots
 *
 * 约定：
 * - 必须用**当前 commit** 的 `dist`（先 build，再 preview）；CI 禁止复用旧 preview。
 * - 截图写到 tmp/design-v3/after；每张旁写 *.meta.json（commit/viewport/theme/locale）。
 * - 矩阵：浅色 1440 / 深色 1440 / 浅色 1024 / 浅色 390。
 */
const reuseExistingServer = !process.env.CI

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/gate2-v3-shots.mock.spec.ts'],
  timeout: 600_000,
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
    reuseExistingServer,
    timeout: 120_000,
  },
})
