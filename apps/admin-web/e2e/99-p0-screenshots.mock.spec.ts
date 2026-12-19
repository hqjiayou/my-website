import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

import { loginWithMocks } from './mockApi'

/**
 * P0 验收截图。单独运行：
 * pnpm exec playwright test -c playwright.p0-shots.config.ts
 */
const OUT = path.resolve('tmp/console-v2-ui-audit/p0')

const VIEWPORTS = [
  { name: '390', width: 390, height: 844 },
  { name: '768', width: 768, height: 900 },
  { name: '1024', width: 1024, height: 768 },
  { name: '1279', width: 1279, height: 800 },
  { name: '1280', width: 1280, height: 900 },
  { name: '1440', width: 1440, height: 900 },
] as const

async function shot(page: Page, viewport: string, name: string, fullPage = true) {
  await page.screenshot({
    path: path.join(OUT, viewport, `${name}.png`),
    fullPage,
  })
}

function playgroundOf(page: Page) {
  return page.getByTestId('studio-playground-surface')
}

/** <xl 默认收起；顶栏 Open playground 打开。 */
async function ensurePlaygroundOpen(page: Page) {
  const playground = playgroundOf(page)
  if (await playground.isVisible().catch(() => false)) return playground
  await page.getByRole('link', { name: 'Playground', exact: true }).first().click()
  await expect(playground).toBeVisible({ timeout: 20_000 })
  return playground
}

test.describe('P0 screenshots', () => {
  test('capture key Agent Console surfaces', async ({ page }) => {
    // 6 视口 ×（列表 + Studio Build/Playground + config + debug Chat/This run + 全局页）
    test.setTimeout(360_000)
    await loginWithMocks(page)

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height })

      await page.goto('/agent')
      await expect(page.getByRole('heading', { name: 'Agents' })).toBeVisible()
      await shot(page, vp.name, 'agents-list')

      const lastRow = page.getByRole('row', { name: /Other Agent/ })
      await lastRow.scrollIntoViewIfNeeded()
      await lastRow.getByRole('button', { name: 'More actions for Other Agent' }).click()
      // 行菜单现为「设为 kind」；Open/Configure/Debug 已是行内主按钮
      await expect(page.getByRole('menuitem', { name: /Set kind|设为/i }).first()).toBeVisible()
      await shot(page, vp.name, 'agents-list-last-row-menu', false)
      await page.keyboard.press('Escape')

      // Studio Build + Playground（证明三栏，而非仅 Settings）
      await page.goto('/agent/42/agent')
      await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
      const playground = await ensurePlaygroundOpen(page)
      await expect(playground.getByRole('button', { name: 'Chat', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await shot(page, vp.name, 'studio-build')

      await page.goto('/agent/42/agent/config/models')
      await expect(page.getByRole('navigation', { name: 'Capabilities', exact: true })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Chat chain' })).toBeVisible()
      await shot(page, vp.name, 'config-models')

      await page.goto('/agent/42/access')
      await expect(page.getByText(/CLI|KEY/).first()).toBeVisible()
      await shot(page, vp.name, 'settings-access')

      await page.goto('/agent/42/agent/config/tools')
      await expect(page.getByRole('heading', { name: /Skills|MCP/i }).first()).toBeVisible({ timeout: 20_000 })
      await page.getByText('Custom subset', { exact: false }).click()
      await page.getByRole('button', { name: /Choose from registry|从注册表/ }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await shot(page, vp.name, 'resource-picker-drawer', false)
      await page.keyboard.press('Escape')

      // 旧 debug → Build；Playground Chat / This run（保留旧文件名供产物路径兼容）
      await page.goto('/agent/42/agent/debug')
      await page.waitForURL('**/agent/42/agent')
      const debugPlayground = await ensurePlaygroundOpen(page)
      const viewSwitch = debugPlayground.getByRole('group', { name: 'Playground view' })
      await expect(viewSwitch.getByRole('button', { name: 'Chat', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await expect(debugPlayground.getByPlaceholder('Preview message…')).toBeVisible()
      await shot(page, vp.name, 'debug-inspector-closed')
      await viewSwitch.getByRole('button', { name: 'This run' }).click()
      await expect(viewSwitch.getByRole('button', { name: 'This run' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      // 本輪執行分區默認收合：斷言其內容前先展開（分段 This run 鈕無 aria-expanded，不會誤點）。
      const traceToggle = debugPlayground.locator('button[aria-expanded]').filter({ hasText: /This run|本轮执行|今回の実行/ }).first()
      if ((await traceToggle.getAttribute('aria-expanded')) !== 'true') await traceToggle.click()
      await expect(debugPlayground.getByText(/not a full Trace/i)).toBeVisible()
      await shot(page, vp.name, 'debug-inspector-open', false)

      await page.goto('/ai/harness-lab')
      await expect(page.getByRole('heading', { name: /Experiments & evals|实验与评测/i })).toBeVisible({
        timeout: 20_000,
      })
      await shot(page, vp.name, 'harness-lab')

      await page.goto('/ai/model-entries?tab=channels')
      await expect(page.getByRole('heading', { name: /Model API Management|模型 API/i })).toBeVisible({
        timeout: 20_000,
      })
      await expect(page.getByRole('heading', { name: 'Codex OAuth' })).toBeVisible()
      await shot(page, vp.name, 'model-entries-channels')
    }
  })
})
