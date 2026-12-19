import { defineConfig, devices } from '@playwright/test'

/**
 * Mock API 浏览器冒烟：不依赖 docker E2E 栈。
 * 先 `npm run build`，再：
 *   npx playwright test -c playwright.mock.config.ts
 */
export default defineConfig({
  testDir: './e2e',
  testMatch: [
    '**/04-agent-console-v2.mock.spec.ts',
    '**/05-model-entries.mock.spec.ts',
    '**/06-agent-config-pr4.mock.spec.ts',
    '**/07-agent-config-pr41.mock.spec.ts',
    '**/08-agent-debug-pr5.mock.spec.ts',
    '**/09-prompt-reliability.mock.spec.ts',
    '**/10-agent-debug-reliability.mock.spec.ts',
    '**/11-login-v4.mock.spec.ts',
    '**/12-v5-list-template.mock.spec.ts',
    '**/13-v5-settings-template.mock.spec.ts',
    '**/14-v5-mobile.mock.spec.ts',
    '**/15-v5-review-item6.mock.spec.ts',
    '**/16-v5-rereview-dirty.mock.spec.ts',
    '**/17-v5-rereview-savebar.mock.spec.ts',
    '**/18-v5-rereview-p2p3.mock.spec.ts',
    '**/19-v5-workbench.mock.spec.ts',
    '**/20-v5-usage.mock.spec.ts',
    '**/21-v5-harness-lab.mock.spec.ts',
    '**/22-v5-studio-build.mock.spec.ts',
    '**/23-v5-qa-assertions.mock.spec.ts',
    '**/24-v6-inbox.mock.spec.ts',
    '**/25-v6-intent.mock.spec.ts',
    '**/26-v6-probe.mock.spec.ts',
    '**/27-v6-facets.mock.spec.ts',
    '**/28-v6-tool-modes.mock.spec.ts',
    '**/29-v6-version-diff-fields.mock.spec.ts',
    '**/30-hq-model-picker-table.mock.spec.ts',
    '**/30-ia-legacy-routes.mock.spec.ts',
    '**/31-hq-agents-build-versions.mock.spec.ts',
    '**/32-hq-shell.mock.spec.ts',
    '**/33-hq-platform-pages.mock.spec.ts',
    '**/34-hq-g4-pages.mock.spec.ts',
    '**/35-settings-layout.mock.spec.ts',
  ],
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // vite preview 偶发 dynamic import chunk 拉取失败；本地与 CI 各给 1 次重试。
  retries: 1,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173',
    // 重建后若仍 reuse 旧 preview，会命中错误 hash 的 chunk（Failed to fetch dynamically imported module）。
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
