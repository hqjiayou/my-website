import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

import { installAgentConsoleMocks, loginWithMocks } from '../mockApi'

/**
 * V4 FE-5b：关键 V4 页面的像素基线（Studio Build / Runs / Versions、Agents 列表、登录 1440 + 390）。
 * 字体由本文件注入（e2e/visual/fonts），不依赖系统字体；动画关闭、时间固定。
 */
const FONT_DIR = path.resolve('e2e/visual/fonts')
const FIXED_TIME = new Date('2026-12-16T03:00:00Z')

const FONT_CSS = [
  ...[400, 500, 600, 700].map(
    (w) =>
      "@font-face{font-family:'Inter';font-style:normal;font-weight:" +
      w +
      ";font-display:block;src:url('/__visual-fonts/inter-latin-" +
      w +
      ".woff2') format('woff2');}",
  ),
  ...[400, 500].map(
    (w) =>
      "@font-face{font-family:'VisualMono';font-style:normal;font-weight:" +
      w +
      ";font-display:block;src:url('/__visual-fonts/jetbrains-mono-latin-" +
      w +
      ".woff2') format('woff2');}",
  ),
  "html,body{font-family:'Inter',sans-serif !important;}",
  ".font-mono,code,pre,kbd,samp{font-family:'VisualMono',monospace !important;}",
  '*,*::before,*::after{animation:none !important;transition:none !important;caret-color:transparent !important;}',
].join('\n')

async function prepare(page: Page, width: number, height: number) {
  await page.route('**/__visual-fonts/*', async (route) => {
    const name = path.basename(new URL(route.request().url()).pathname)
    await route.fulfill({ status: 200, contentType: 'font/woff2', body: fs.readFileSync(path.join(FONT_DIR, name)) })
  })
  await page.clock.setFixedTime(FIXED_TIME)
  await page.addInitScript((css) => {
    window.localStorage.setItem('admin-web.locale', 'en-US')
    window.localStorage.setItem(
      'admin-web.preferences',
      JSON.stringify({
        themeMode: 'light',
        fontSize: 'medium',
        pageDensity: 'default',
        primaryColor: 'purple',
        sidebarCollapsed: false,
        locale: 'en-US',
      }),
    )
    const mount = () => {
      if (!document.head || document.querySelector('[data-visual-fonts]')) return
      const style = document.createElement('style')
      style.setAttribute('data-visual-fonts', '1')
      style.textContent = css
      document.head.appendChild(style)
    }
    mount()
    document.addEventListener('DOMContentLoaded', mount)
  }, FONT_CSS)
  await page.setViewportSize({ width, height })
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(Array.from(document.fonts).map((f) => (f.status === 'unloaded' ? f.load() : f.loaded)))
  })
  await page.mouse.move(0, 0)
}

const STUDIO = '/agent/42/agent'

test.describe('V4 visual baseline', () => {
  for (const vp of [
    { id: '1440', width: 1440, height: 900 },
    { id: '390', width: 390, height: 844 },
  ]) {
    test('login ' + vp.id, async ({ page }) => {
      await prepare(page, vp.width, vp.height)
      await installAgentConsoleMocks(page)
      await page.goto('/login')
      await expect(page.getByTestId('login-card')).toBeVisible()
      await settle(page)
      await expect(page).toHaveScreenshot('login-' + vp.id + '.png')
    })
  }

  test('agents list 1440', async ({ page }) => {
    await prepare(page, 1440, 900)
    await loginWithMocks(page)
    await expect(page.getByRole('heading', { name: 'Agents' })).toBeVisible()
    await expect(page.getByTestId('agents-list').getByText('Demo Agent')).toBeVisible()
    await settle(page)
    await expect(page).toHaveScreenshot('agents-1440.png')
  })

  test('studio build / runs / versions 1440', async ({ page }) => {
    await prepare(page, 1440, 900)
    await loginWithMocks(page)
    await page.goto(STUDIO)
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    await expect(page.getByTestId('studio-publish')).toBeVisible()
    await settle(page)
    await expect(page).toHaveScreenshot('studio-build-1440.png')

    await page.goto(STUDIO + '/runs')
    await page.waitForURL('**/agent/42/agent/runs')
    // 阶段 2.1 / 2.2：Studio Runs 改为 V5 DataTable
    await expect(page.getByRole('row', { name: /Preview debug session/ })).toBeVisible()
    await settle(page)
    await expect(page).toHaveScreenshot('studio-runs-1440.png')

    await page.goto(STUDIO + '/versions')
    await expect(page.getByTestId('studio-version-current')).toBeVisible()
    await settle(page)
    await expect(page).toHaveScreenshot('studio-versions-1440.png')
  })

  test('studio build 390', async ({ page }) => {
    await prepare(page, 390, 844)
    await loginWithMocks(page)
    await page.goto(STUDIO)
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    await settle(page)
    await expect(page).toHaveScreenshot('studio-build-390.png')
  })
})
