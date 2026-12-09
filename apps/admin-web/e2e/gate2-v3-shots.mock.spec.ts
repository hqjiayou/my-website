import { expect, test, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { loginWithMocks } from './mockApi'

/** Design V3 Gate 2：四试点 × 视口/主题矩阵（mock）；等业务就绪后再拍。 */
const OUT = path.resolve('tmp/design-v3/after')
const LOCALE = 'en-US' as const
const DENSITY = 'default' as const

type ThemeMode = 'light' | 'dark'
type ShotSpec = {
  id: string
  theme: ThemeMode
  viewport: { width: number; height: number }
}

const MATRIX: ShotSpec[] = [
  { id: 'light-1440', theme: 'light', viewport: { width: 1440, height: 900 } },
  { id: 'dark-1440', theme: 'dark', viewport: { width: 1440, height: 900 } },
  { id: 'light-1024', theme: 'light', viewport: { width: 1024, height: 768 } },
  { id: 'light-390', theme: 'light', viewport: { width: 390, height: 844 } },
]

function gitCommitShort(): string {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function ensureOutDir() {
  fs.mkdirSync(OUT, { recursive: true })
}

function writeShotMeta(shot: string, extra: Record<string, unknown> = {}) {
  const meta = {
    shot,
    commit: gitCommitShort(),
    locale: LOCALE,
    density: DENSITY,
    capturedAt: new Date().toISOString(),
    fixture: 'e2e/mockApi.ts + previewSseMock',
    ...extra,
  }
  fs.writeFileSync(path.join(OUT, `${shot}.meta.json`), `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
}

async function pinPrefs(page: Page, theme: ThemeMode) {
  await page.addInitScript(
    ({ themeMode, locale, prefsKey, density }) => {
      window.localStorage.setItem('admin-web.locale', locale)
      window.localStorage.setItem(
        prefsKey,
        JSON.stringify({
          themeMode,
          fontSize: 'medium',
          pageDensity: density,
          primaryColor: 'purple',
          sidebarCollapsed: false,
          locale,
        }),
      )
    },
    { themeMode: theme, locale: LOCALE, prefsKey: 'admin-web.preferences', density: DENSITY },
  )
}

async function waitAgentsReady(page: Page) {
  await expect(page.getByRole('heading', { name: 'Agents' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('link', { name: 'Demo Agent' })).toBeVisible()
  await expect(page.getByText('demo-agent')).toBeVisible()
  await expect(page.locator('table tbody tr').first()).toBeVisible()
}

async function waitPromptReady(page: Page) {
  await expect(page.getByRole('heading', { name: /System Prompt|Prompt/i }).first()).toBeVisible({
    timeout: 20_000,
  })
  const editor = page.getByRole('textbox', { name: /System Prompt/i })
  await expect(editor).toBeVisible()
  await expect(editor).toContainText(/You are a helpful assistant/)
}

async function waitDebugReady(page: Page) {
  const inspectorToggle = page.getByRole('button', {
    name: /Close debug parameters|关闭调试|Open debug parameters|打开调试/,
  }).first()
  await expect(inspectorToggle).toBeVisible({ timeout: 20_000 })
  const heading = page.getByRole('heading', { name: /Debug parameters|调试参数/i }).first()
  if ((await heading.count()) === 0) {
    await page.getByRole('button', { name: /Open debug parameters|打开调试/ }).first().click()
  }
  await expect(heading).toBeVisible()
  await expect(
    page.getByText(/Applies only to the current turns|仅作用于本预览|测试已保存配置|saved config/i).first(),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /API key|API Key|KEY/i }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /CLI/i }).first()).toBeVisible()
  await expect(page.getByText(/Skills applied|已应用技能|已应用 skills/i).first()).toBeVisible()
  await expect(page.getByText(/This run|本轮执行|Requested model|请求模型/i).first()).toBeVisible()
}

/** 发送一条预览消息，等待助手回文（mock SSE）。 */
async function seedDebugTurn(page: Page) {
  const composer = page.getByRole('textbox', { name: /Preview message|预览|消息/i }).or(page.locator('textarea')).first()
  await expect(composer).toBeVisible({ timeout: 15_000 })
  await composer.fill('Gate2 visual seed: cite knowledge briefly.')
  await page.getByRole('button', { name: /Send|发送/i }).first().click()
  await expect(page.getByText(/Gate2 visual seed|helpful|knowledge|Mock|assistant/i).first()).toBeVisible({
    timeout: 20_000,
  })
}

async function waitModelsReady(page: Page) {
  await expect(page.getByRole('heading', { name: /Model API Management|模型 API/i })).toBeVisible({
    timeout: 20_000,
  })
  await expect(page.getByRole('heading', { name: 'Codex OAuth' })).toBeVisible()
  await expect(page.getByText('gpt-test-cli', { exact: true })).toBeVisible()
  await expect(page.getByText('codex-oauth', { exact: true })).toBeVisible()
}

async function captureMatrixCell(page: Page, spec: ShotSpec) {
  const prefix = spec.id
  await page.setViewportSize(spec.viewport)

  await page.goto('/agent')
  await waitAgentsReady(page)
  writeShotMeta(`${prefix}-agents`, {
    route: '/agent',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: 'agent-list>=1',
  })
  await page.screenshot({ path: path.join(OUT, `${prefix}-agents.png`), fullPage: false })

  await page.goto('/agent/42/agent/config/prompt')
  await waitPromptReady(page)
  writeShotMeta(`${prefix}-prompt`, {
    route: '/agent/42/agent/config/prompt',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: 'prompt-editor-content',
  })
  await page.screenshot({ path: path.join(OUT, `${prefix}-prompt.png`), fullPage: false })

  await page.goto('/agent/42/agent/debug')
  await waitDebugReady(page)
  if (spec.id === 'light-1440') {
    await seedDebugTurn(page)
  }
  writeShotMeta(`${prefix}-debug`, {
    route: '/agent/42/agent/debug',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: spec.id === 'light-1440' ? 'inspector+seeded-turn' : 'inspector-contract-fields',
  })
  await page.screenshot({ path: path.join(OUT, `${prefix}-debug.png`), fullPage: false })

  await page.goto('/ai/model-entries?tab=channels')
  await waitModelsReady(page)
  writeShotMeta(`${prefix}-models`, {
    route: '/ai/model-entries?tab=channels',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: 'channel-tree+detail',
  })
  await page.screenshot({ path: path.join(OUT, `${prefix}-models.png`), fullPage: false })
}

test('Gate 2 V3 pilot screenshot matrix', async ({ page }) => {
  test.setTimeout(300_000)
  ensureOutDir()

  for (const spec of MATRIX) {
    await pinPrefs(page, spec.theme)
    await loginWithMocks(page)
    await captureMatrixCell(page, spec)
  }

  // 兼容旧路径：浅色 1440 主验收副本
  for (const name of ['agents', 'prompt', 'debug', 'models'] as const) {
    const src = path.join(OUT, `light-1440-${name}.png`)
    const dest = path.join(OUT, `${name}.png`)
    if (fs.existsSync(src)) fs.copyFileSync(src, dest)
  }

  writeShotMeta('matrix', {
    route: 'matrix',
    ready: 'full-matrix',
    matrix: Object.fromEntries(MATRIX.map((s) => [s.id, 'done'])),
    commit: gitCommitShort(),
  })
})
