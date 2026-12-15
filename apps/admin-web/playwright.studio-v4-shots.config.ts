import { defineConfig, devices } from '@playwright/test'

/**
 * Agent Studio V4 截图矩阵（FE-5a）：
 *   pnpm run build && pnpm test:e2e:studio-v4-shots
 *
 * 约定（沿用 Gate 2）：
 * - 必须用**当前 commit** 的 `dist`（先 build，再 preview）；CI 禁止复用旧 preview。
 * - 截图写到 tmp/design-v4/studio；每张旁写 *.meta.json（commit/viewport/theme/locale）。
 * - 矩阵：浅色 1440 / 浅色 390 / 深色 1440（深色沿用 V3 值，V4 稿无暗色）。
 * - 只截图、不做像素比对（仓库无 toHaveScreenshot 基线）；只在“业务就绪”断言失败时才让 CI 变红。
 */
const reuseExistingServer = !process.env.CI

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/studio-v4-shots.mock.spec.ts'],
  timeout: 600_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'tmp/design-v4/studio/studio-v4-report.json' }]],
  outputDir: 'tmp/design-v4/studio/test-results',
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
