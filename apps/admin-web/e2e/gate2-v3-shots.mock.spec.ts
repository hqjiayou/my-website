import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { loginWithMocks } from './mockApi'

/** Design V3 Gate 2：四试点 × 视口/主题矩阵（mock）；独立 Context；等业务就绪后再拍。 */
const OUT = path.resolve('tmp/design-v3/after')
const LOCALE = 'en-US' as const
const DENSITY = 'default' as const
const ASSISTANT_REPLY = 'Mock preview reply.'
const LG_MIN = 1024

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

function gitCommitFull(): string {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return process.env.GITHUB_SHA ?? 'unknown'
  }
}

function ensureOutDir() {
  fs.mkdirSync(OUT, { recursive: true })
}

function writeShotMeta(shot: string, extra: Record<string, unknown> = {}) {
  const meta = {
    shot,
    commit: gitCommitShort(),
    commitFull: gitCommitFull(),
    githubSha: process.env.GITHUB_SHA ?? null,
    githubRunId: process.env.GITHUB_RUN_ID ?? null,
    locale: LOCALE,
    density: DENSITY,
    capturedAt: new Date().toISOString(),
    fixture: 'e2e/mockApi.ts + previewSseMock',
    ...extra,
  }
  fs.writeFileSync(path.join(OUT, `${shot}.meta.json`), `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
}

function writeBuildIdentity() {
  const identity = {
    commit: gitCommitShort(),
    commitFull: gitCommitFull(),
    githubSha: process.env.GITHUB_SHA ?? null,
    githubRef: process.env.GITHUB_REF ?? null,
    githubRunId: process.env.GITHUB_RUN_ID ?? null,
    githubRunAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
    nodeVersion: process.version,
    capturedAt: new Date().toISOString(),
    outDir: OUT,
    matrix: MATRIX.map((s) => s.id),
    fixture: 'e2e/mockApi.ts + previewSseMock',
  }
  fs.writeFileSync(path.join(OUT, 'build-identity.json'), `${JSON.stringify(identity, null, 2)}\n`, 'utf8')
}

/** 截图前关掉动画/过渡，避免闪帧。 */
async function disableAnimations(context: BrowserContext) {
  await context.addInitScript(() => {
    const style = document.createElement('style')
    style.setAttribute('data-gate2-no-anim', '1')
    style.textContent = `
      *, *::before, *::after {
        animation: none !important;
        animation-duration: 0s !important;
        transition: none !important;
        caret-color: transparent !important;
        scroll-behavior: auto !important;
      }
    `
    const mount = () => {
      if (document.documentElement && !document.querySelector('[data-gate2-no-anim]')) {
        document.documentElement.appendChild(style)
      }
    }
    mount()
    document.addEventListener('DOMContentLoaded', mount)
  })
}

async function pinPrefs(context: BrowserContext, theme: ThemeMode) {
  await context.addInitScript(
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

async function assertThemeLocaleViewport(page: Page, spec: ShotSpec) {
  const viewport = page.viewportSize()
  expect(viewport?.width).toBe(spec.viewport.width)
  expect(viewport?.height).toBe(spec.viewport.height)

  const state = await page.evaluate(() => ({
    dark: document.documentElement.classList.contains('dark'),
    themeMode: document.documentElement.dataset.themeMode ?? null,
    locale: window.localStorage.getItem('admin-web.locale'),
  }))
  expect(state.themeMode).toBe(spec.theme)
  expect(state.dark).toBe(spec.theme === 'dark')
  expect(state.locale).toBe(LOCALE)

  // lg+ 侧栏常驻（aria-label 来自 en-US layout）；窄屏抽屉默认关闭，只验 locale
  if (spec.viewport.width >= LG_MIN) {
    await expect(page.locator('#admin-sidebar')).toBeVisible()
    await expect(page.locator('#admin-sidebar')).toContainText('Agent Console')
  }
}

/**
 * lg+ 可测壳几何：侧栏 220 / 顶栏 52 / 工作面 margin 8 / radius 9。
 * 窄屏侧栏为抽屉，不做桌面壳断言。
 */
async function assertShellGeometry(page: Page, viewportWidth: number) {
  if (viewportWidth < LG_MIN) return

  const metrics = await page.evaluate(() => {
    const sidebar = document.getElementById('admin-sidebar')
    const shell = document.querySelector('.admin-workspace-shell') as HTMLElement | null
    const header = shell?.querySelector('header') as HTMLElement | null
    const headerInner = header?.firstElementChild as HTMLElement | null
    const sidebarRect = sidebar?.getBoundingClientRect()
    const headerRect = (headerInner ?? header)?.getBoundingClientRect()
    const shellStyle = shell ? getComputedStyle(shell) : null
    return {
      sidebarWidth: sidebarRect ? Math.round(sidebarRect.width) : null,
      headerHeight: headerRect ? Math.round(headerRect.height) : null,
      marginTop: shellStyle ? Math.round(parseFloat(shellStyle.marginTop) || 0) : null,
      marginRight: shellStyle ? Math.round(parseFloat(shellStyle.marginRight) || 0) : null,
      radius: shellStyle ? Math.round(parseFloat(shellStyle.borderTopRightRadius) || 0) : null,
    }
  })

  expect(metrics.sidebarWidth, 'sidebar width').toBe(220)
  expect(metrics.headerHeight, 'header height').toBe(52)
  expect(metrics.marginTop, 'workspace margin-top').toBe(8)
  expect(metrics.marginRight, 'workspace margin-right').toBe(8)
  expect(metrics.radius, 'workspace radius').toBe(9)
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
  const inspectorToggle = page
    .getByRole('button', {
      name: /Close debug parameters|关闭调试|Open debug parameters|打开调试/,
    })
    .first()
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

/** 宽屏 aside 隐式 complementary；窄于 xl 时 Inspector 为 role=dialog。 */
function debugInspector(page: Page) {
  return page
    .getByRole('dialog', { name: /Debug parameters|调试参数/i })
    .or(page.getByRole('complementary', { name: /Debug parameters|调试参数/i }))
}

/**
 * 发送预览并等到本轮完成：助手正文 + Completed + tool + citation + usage。
 * 禁止用用户消息 / Mock Admin 等宽松正则冒充就绪。
 */
async function seedDebugTurn(page: Page) {
  // 窄屏 Inspector 默认模态抽屉会 inert 聊天区；先关再发，发完再开验 DONE
  const modal = page.getByRole('dialog', { name: /Debug parameters|调试参数/i })
  if (await modal.isVisible().catch(() => false)) {
    await modal.getByRole('button', { name: /Close debug parameters|关闭调试/ }).first().click()
    await expect(modal).toHaveCount(0)
  }

  const composer = page.getByPlaceholder('Preview message…')
  await expect(composer).toBeVisible({ timeout: 15_000 })
  await expect(composer).toBeEnabled()
  await composer.fill('Gate2 visual seed: cite knowledge briefly.')
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeEnabled()
  await send.click()

  // 助手正文：mockApi 固定 SSE 文本（勿用用户消息 / Mock Admin 冒充就绪）
  await expect(page.getByText(ASSISTANT_REPLY, { exact: true })).toBeVisible({ timeout: 20_000 })

  const inspector = debugInspector(page)
  if (!(await inspector.first().isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /Open debug parameters|打开调试/ }).first().click()
  }
  await expect(inspector.first()).toBeVisible({ timeout: 10_000 })

  // DONE → Inspector「This run」状态 Completed（勿与 Todo 同文案撞 strict）
  await expect(
    inspector
      .first()
      .locator('p')
      .filter({ hasText: /^Status|^状态/ })
      .getByText('Completed', { exact: true }),
  ).toBeVisible({ timeout: 15_000 })
  // tool round
  await expect(inspector.first().getByText('kb_search', { exact: true })).toBeVisible()
  // citations 渲染为「[1] Mock Doc」整段
  await expect(inspector.first().getByText(/\[1\]\s*Mock Doc/)).toBeVisible()
  // usage（AiRunUsageLine）
  await expect(inspector.first().getByText(/1 model requests · 1 tool calls · tokens in 8 \/ out 12/)).toBeVisible()
  // Todo 契约：大写 COMPLETED → 已翻译文案
  await expect(inspector.first().getByText('mock step')).toBeVisible()
  await expect(
    inspector.first().locator('span.bg-success-muted').filter({ hasText: 'Completed' }),
  ).toBeVisible()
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
  await assertThemeLocaleViewport(page, spec)
  await assertShellGeometry(page, spec.viewport.width)
  writeShotMeta(`${prefix}-agents`, {
    route: '/agent',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: 'agent-list>=1',
  })
  await page.screenshot({ path: path.join(OUT, `${prefix}-agents.png`), fullPage: false })

  await page.goto('/agent/42/agent/config/prompt')
  await waitPromptReady(page)
  await assertThemeLocaleViewport(page, spec)
  await assertShellGeometry(page, spec.viewport.width)
  writeShotMeta(`${prefix}-prompt`, {
    route: '/agent/42/agent/config/prompt',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: 'prompt-editor-content',
  })
  await page.screenshot({ path: path.join(OUT, `${prefix}-prompt.png`), fullPage: false })

  await page.goto('/agent/42/agent/debug')
  await waitDebugReady(page)
  await seedDebugTurn(page)
  await assertThemeLocaleViewport(page, spec)
  await assertShellGeometry(page, spec.viewport.width)
  writeShotMeta(`${prefix}-debug`, {
    route: '/agent/42/agent/debug',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: 'assistant+DONE+tools+citations+usage',
  })
  await page.screenshot({ path: path.join(OUT, `${prefix}-debug.png`), fullPage: false })

  await page.goto('/ai/model-entries?tab=channels')
  await waitModelsReady(page)
  await assertThemeLocaleViewport(page, spec)
  await assertShellGeometry(page, spec.viewport.width)
  writeShotMeta(`${prefix}-models`, {
    route: '/ai/model-entries?tab=channels',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: 'channel-tree+detail',
  })
  await page.screenshot({ path: path.join(OUT, `${prefix}-models.png`), fullPage: false })
}

async function openMatrixContext(browser: Browser, spec: ShotSpec): Promise<BrowserContext> {
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:4173',
    viewport: spec.viewport,
    colorScheme: spec.theme,
    locale: LOCALE,
    // 每单元独立存储，避免 theme/mock/session 串扰
    storageState: undefined,
  })
  await disableAnimations(context)
  await pinPrefs(context, spec.theme)
  return context
}

test('Gate 2 V3 pilot screenshot matrix', async ({ browser }) => {
  test.setTimeout(600_000)
  ensureOutDir()
  writeBuildIdentity()

  for (const spec of MATRIX) {
    const context = await openMatrixContext(browser, spec)
    const page = await context.newPage()
    try {
      await loginWithMocks(page)
      await captureMatrixCell(page, spec)
    } finally {
      await context.close()
    }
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
