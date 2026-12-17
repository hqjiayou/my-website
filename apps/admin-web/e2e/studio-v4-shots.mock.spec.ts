import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { loginWithMocks } from './mockApi'

/**
 * Agent Studio V4 截图矩阵（mock）：Build / Runs / Versions（含工作副本展开）/ 账户菜单 / 外观抽屉
 * × 浅色 1440 / 浅色 390 / 深色 1440。每个 cell 独立 Context；等业务就绪后再拍。
 * 深色沿用 V3 值（V4 稿无暗色，待 FE-2a 重新设计后再换）。
 */
const OUT = path.resolve('tmp/design-v4/studio')
const LOCALE = 'en-US' as const
const STUDIO_ROOT = '/agent/42/agent'

type ThemeMode = 'light' | 'dark'
type ShotSpec = { id: string; theme: ThemeMode; viewport: { width: number; height: number } }

const MATRIX: ShotSpec[] = [
  { id: 'light-1440', theme: 'light', viewport: { width: 1440, height: 900 } },
  { id: 'light-390', theme: 'light', viewport: { width: 390, height: 844 } },
  { id: 'dark-1440', theme: 'dark', viewport: { width: 1440, height: 900 } },
]

function git(args: string, fallback: string): string {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8' }).trim()
  } catch {
    return fallback
  }
}

function writeShotMeta(shot: string, extra: Record<string, unknown>) {
  const meta = {
    shot,
    commit: git('rev-parse --short HEAD', 'unknown'),
    commitFull: git('rev-parse HEAD', process.env.GITHUB_SHA ?? 'unknown'),
    githubSha: process.env.GITHUB_SHA ?? null,
    githubRunId: process.env.GITHUB_RUN_ID ?? null,
    locale: LOCALE,
    capturedAt: new Date().toISOString(),
    fixture: 'e2e/mockApi.ts + previewSseMock',
    ...extra,
  }
  fs.writeFileSync(path.join(OUT, `${shot}.meta.json`), `${JSON.stringify(meta, null, 2)}\n`, 'utf8')
}

async function prepareContext(context: BrowserContext, theme: ThemeMode) {
  await context.addInitScript(
    ({ themeMode, locale }) => {
      window.localStorage.setItem('admin-web.locale', locale)
      window.localStorage.setItem(
        'admin-web.preferences',
        JSON.stringify({
          themeMode,
          fontSize: 'medium',
          pageDensity: 'default',
          primaryColor: 'purple',
          sidebarCollapsed: false,
          locale,
        }),
      )
      // 截图前关掉动画/过渡，避免闪帧。
      const style = document.createElement('style')
      style.setAttribute('data-studio-v4-no-anim', '1')
      style.textContent =
        '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; scroll-behavior: auto !important; }'
      const mount = () => {
        if (document.documentElement && !document.querySelector('[data-studio-v4-no-anim]')) {
          document.documentElement.appendChild(style)
        }
      }
      mount()
      document.addEventListener('DOMContentLoaded', mount)
    },
    { themeMode: theme, locale: LOCALE },
  )
}

async function assertTheme(page: Page, spec: ShotSpec) {
  const viewport = page.viewportSize()
  expect(viewport?.width).toBe(spec.viewport.width)
  expect(viewport?.height).toBe(spec.viewport.height)
  await expect(page.locator('html')).toHaveAttribute('data-theme-mode', spec.theme)
  if (spec.theme === 'dark') await expect(page.locator('html')).toHaveClass(/dark/)
  else await expect(page.locator('html')).not.toHaveClass(/dark/)
  // Studio 必须在 V4 皮肤作用域内（浅色是中性墨色；深色仍为紫）。
  await expect(page.locator('.studio-skin-v4').first()).toBeVisible()
}

async function shoot(page: Page, spec: ShotSpec, name: string, route: string, ready: string) {
  const shot = `${spec.id}-${name}`
  await page.screenshot({ path: path.join(OUT, `${shot}.png`), fullPage: false })
  writeShotMeta(shot, { route, theme: spec.theme, viewport: spec.viewport, ready })
}

async function waitBuildReady(page: Page) {
  await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('studio-publish')).toBeVisible()
}

for (const spec of MATRIX) {
  test(`Studio V4 shots: ${spec.id}`, async ({ browser }) => {
    fs.mkdirSync(OUT, { recursive: true })
    const context = await browser.newContext({
      viewport: spec.viewport,
      colorScheme: spec.theme,
      locale: LOCALE,
    })
    await prepareContext(context, spec.theme)
    const page = await context.newPage()
    try {
      await loginWithMocks(page)

      // Build
      await page.goto(STUDIO_ROOT)
      await waitBuildReady(page)
      await assertTheme(page, spec)
      await shoot(page, spec, 'build', STUDIO_ROOT, 'instructions-heading+publish')

      // Runs
      await page.goto(`${STUDIO_ROOT}/runs`)
      await page.waitForURL('**/agent/42/agent/runs')
      await expect(page.getByTestId('studio-publish')).toBeVisible({ timeout: 20_000 })
      await assertTheme(page, spec)
      await shoot(page, spec, 'runs', `${STUDIO_ROOT}/runs`, 'publish-visible')

      // Versions：工作副本行 + 展开（尚未发布 → 明说没有可对比的 live）
      await page.goto(`${STUDIO_ROOT}/versions`)
      await page.waitForURL('**/agent/42/agent/versions')
      await expect(page.getByTestId('studio-version-current')).toBeVisible({ timeout: 20_000 })
      await assertTheme(page, spec)
      await shoot(page, spec, 'versions', `${STUDIO_ROOT}/versions`, 'studio-version-current')
      await page.getByTestId('studio-workingcopy-view').click()
      await expect(page.getByTestId('studio-workingcopy-nolive')).toBeVisible()
      await shoot(page, spec, 'versions-expanded', `${STUDIO_ROOT}/versions`, 'studio-workingcopy-nolive')

      // 账户菜单 + 外观抽屉（回到 Build，保证顶栏与 Playground 状态一致）
      await page.goto(STUDIO_ROOT)
      await waitBuildReady(page)
      await page.getByTestId('account-menu-trigger').click()
      // V5 单一外壳：Studio 用全局顶栏的账户菜单（触发器带用户名，菜单内不再重复）
      await expect(page.getByTestId('account-menu')).toBeVisible()
      await shoot(page, spec, 'account-menu', STUDIO_ROOT, 'account-menu')

      await page.getByTestId('account-menu-appearance').click()
      const drawer = page.getByRole('dialog', { name: 'Appearance & preferences' })
      await expect(drawer).toBeVisible()
      await shoot(page, spec, 'appearance-drawer', STUDIO_ROOT, 'appearance-dialog')
    } finally {
      await context.close()
    }
  })
}
