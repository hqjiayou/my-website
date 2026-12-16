import { defineConfig, devices } from '@playwright/test'

/**
 * V4 FE-5b：像素级视觉基线（toHaveScreenshot）。
 *   pnpm run build && pnpm test:e2e:visual            # 比对
 *   pnpm run build && pnpm test:e2e:visual -- --update-snapshots   # 有意改视觉时更新基线
 *
 * 确定性：
 * - 字体：测试内注入仓库自带的 Inter / JetBrains Mono（e2e/visual/fonts，OFL），不依赖系统字体；
 * - 动画 / 过渡 / 光标关闭，时间固定（page.clock），locale en-US，浅色；
 * - CI 在官方 Playwright 镜像（mcr.microsoft.com/playwright，版本与 @playwright/test 一致）里跑；
 * - 容差 maxDiffPixelRatio 0.01（抗锯齿抖动）。基线不带平台后缀，统一 Linux 渲染。
 */
export default defineConfig({
  testDir: './e2e/visual',
  testMatch: ['**/*.visual.spec.ts'],
  snapshotPathTemplate: 'e2e/visual/__screenshots__/{arg}{ext}',
  timeout: 120_000,
  expect: {
    timeout: 20_000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled', caret: 'hide', scale: 'css' },
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'tmp/visual/test-results',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4173',
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'UTC',
    deviceScaleFactor: 1,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
