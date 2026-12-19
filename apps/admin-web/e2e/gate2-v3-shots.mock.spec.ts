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
/** Studio 右栏 Playground 在 xl（1280）以下为叠层，默认收起。 */
const PLAYGROUND_XL_MIN = 1280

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

/**
 * Agent Studio 全屏（无全局侧栏/顶栏）。
 * studioFullscreen：跳过 #admin-sidebar 可见性；壳几何另用 assertShellGeometry 的同旗。
 */
async function assertThemeLocaleViewport(
  page: Page,
  spec: ShotSpec,
  options: { studioFullscreen?: boolean } = {},
) {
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

  if (options.studioFullscreen) return

  // lg+ 侧栏常驻（aria-label 来自 en-US layout）；窄屏抽屉默认关闭，只验 locale
  if (spec.viewport.width >= LG_MIN) {
    await expect(page.locator('#admin-sidebar')).toBeVisible()
    await expect(page.locator('#admin-sidebar')).toContainText('Agent Studio')
  }
}

/**
 * lg+ 可测壳几何（V4 FE-1b 起）：侧栏 220 / 顶栏 44 / 工作面贴边 margin 0 / radius 0（V3 为 52 / 8 / 9）。
 * 窄屏侧栏为抽屉，不做桌面壳断言。Studio 全屏不走全局壳，直接跳过。
 */
async function assertShellGeometry(
  page: Page,
  viewportWidth: number,
  options: { studioFullscreen?: boolean } = {},
) {
  if (options.studioFullscreen || viewportWidth < LG_MIN) return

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
  expect(metrics.headerHeight, 'header height').toBe(48)
  expect(metrics.marginTop, 'workspace margin-top').toBe(0)
  expect(metrics.marginRight, 'workspace margin-right').toBe(0)
  expect(metrics.radius, 'workspace radius').toBe(0)
}

function playgroundOf(page: Page) {
  return page.getByTestId('studio-playground-surface')
}

/** <xl 默认收起 Playground；用顶栏 Open playground 打开。 */
async function ensurePlaygroundOpen(page: Page) {
  const playground = playgroundOf(page)
  if (await playground.isVisible().catch(() => false)) return playground

  await page.getByRole('link', { name: 'Playground', exact: true }).first().click()
  await expect(playground).toBeVisible({ timeout: 20_000 })
  return playground
}

async function waitAgentsReady(page: Page) {
  await expect(page.getByRole('heading', { name: 'Agents' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('agents-list').getByRole('link', { name: 'Demo Agent' })).toBeVisible()
  await expect(page.getByText('demo-agent')).toBeVisible()
  await expect(page.locator('table tbody tr').first()).toBeVisible()
}

/** Studio Build：Instructions + System Prompt 编辑器。 */
async function waitPromptReady(page: Page) {
  await expect(
    page.getByRole('heading', { name: /Instructions|System Prompt|Prompt/i }).first(),
  ).toBeVisible({ timeout: 20_000 })
  const editor = page.getByRole('textbox', { name: /System Prompt/i })
  await expect(editor).toBeVisible()
  await expect(editor).toContainText(/You are a helpful assistant/)
}

/**
 * 旧 /debug → Studio Build；右栏 Playground Chat 就绪。
 * 不再依赖 Open debug parameters / Debug parameters drawer。
 */
async function waitDebugReady(page: Page) {
  await page.waitForURL('**/agent/42/agent?view=playground', { timeout: 20_000 })
  const playground = await ensurePlaygroundOpen(page)
  await expect(playground.locator('[data-rail-tab="chat"]')).toBeVisible()
  await expect(playground.getByPlaceholder('Preview message…')).toBeVisible()
  await expect(playground.getByRole('button', { name: 'Send' })).toBeVisible()
}

/**
 * 发送预览并在 Playground「This run」中等到本轮完成：
 * 助手正文 + Completed + tool + citation + usage + 诚实非完整 Trace 说明。
 */
async function seedDebugTurn(page: Page) {
  const playground = await ensurePlaygroundOpen(page)
  const viewSwitch = playground.getByRole('group', { name: 'Playground view' })
  await viewSwitch.getByRole('button', { name: 'Chat', exact: true }).click()

  const composer = playground.getByPlaceholder('Preview message…')
  await expect(composer).toBeVisible({ timeout: 15_000 })
  await expect(composer).toBeEnabled()
  await composer.fill('Gate2 visual seed: cite knowledge briefly.')
  const send = playground.getByRole('button', { name: 'Send' })
  await expect(send).toBeEnabled()
  await send.click()

  await expect(playground.getByText(ASSISTANT_REPLY, { exact: true })).toBeVisible({ timeout: 20_000 })

  // 刀 3：Chat「View this run」切到本轮执行（非直接点分段）
  await playground.getByTestId('studio-view-this-run').click()
  await expect(viewSwitch.getByRole('button', { name: 'This run' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  // 本輪執行分區默認收合：斷言其內容前先展開（分段 This run 鈕無 aria-expanded，不會誤點）。
  const traceToggle = playground.locator('button[aria-expanded]').filter({ hasText: /This run|本轮执行|今回の実行/ }).first()
  if ((await traceToggle.getAttribute('aria-expanded')) !== 'true') await traceToggle.click()
  await expect(playground.getByText(/not a full Trace/i)).toBeVisible()
  await expect(playground.getByText(/No DONE\.trace spans|无 trace\.spans|PREPARE\/MODEL/i)).toBeVisible()

  // DONE → This run 内 Status Completed（勿与 Todo 同文案撞 strict）
  await expect(
    playground
      .locator('p')
      .filter({ hasText: /^Status|^状态/ })
      .getByText('Completed', { exact: true }),
  ).toBeVisible({ timeout: 15_000 })
  await expect(playground.getByText('kb_search', { exact: true })).toBeVisible()
  await expect(playground.getByText(/\[1\]\s*Mock Doc/)).toBeVisible()
  await expect(playground.getByText(/1 model requests · 1 tool calls · tokens in 8 \/ out 12/)).toBeVisible()
  await expect(playground.getByText('mock step')).toBeVisible()
  await expect(playground.locator('span.bg-success-muted').filter({ hasText: 'Completed' })).toBeVisible()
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

  // Studio Build（Instructions + Prompt 编辑器）；无全局侧栏/顶栏
  await page.goto('/agent/42/agent')
  await waitPromptReady(page)
  await assertThemeLocaleViewport(page, spec, { studioFullscreen: true })
  await assertShellGeometry(page, spec.viewport.width, { studioFullscreen: true })
  writeShotMeta(`${prefix}-prompt`, {
    route: '/agent/42/agent',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: 'studio-build-instructions+system-prompt',
  })
  await page.screenshot({ path: path.join(OUT, `${prefix}-prompt.png`), fullPage: false })

  // 旧 debug URL → redirect Build；Playground Chat 发一轮后切 This run
  await page.goto('/agent/42/agent/debug')
  await waitDebugReady(page)
  await seedDebugTurn(page)
  await assertThemeLocaleViewport(page, spec, { studioFullscreen: true })
  await assertShellGeometry(page, spec.viewport.width, { studioFullscreen: true })
  writeShotMeta(`${prefix}-debug`, {
    route: '/agent/42/agent (redirect from /debug)',
    theme: spec.theme,
    viewport: spec.viewport,
    ready: 'playground-this-run+assistant+DONE+tools+citations+usage',
    playgroundXlDefaultOpen: spec.viewport.width >= PLAYGROUND_XL_MIN,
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
