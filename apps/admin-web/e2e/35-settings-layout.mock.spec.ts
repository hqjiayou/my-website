import { expect, test, type Page } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * 設置頁佈局（2026-12-19）：Agent 設置與 AI 設置左對齊全寬（與 Build/平台頁同一容器口徑，
 * 不再居中窄欄）；AI 設置分區 tablist ≥1024 為左欄導航 + 右欄內容，窄屏堆疊。
 * mock API；量測外框幾何，不以像素差當設計通過。
 */
async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const el = document.documentElement
    return el.scrollWidth - el.clientWidth
  })
  expect(overflow).toBeLessThanOrEqual(0)
}

test.describe('settings layout full width', () => {
  test('1440: AI settings uses full main width, section nav left of content', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/ai/settings')

    const shell = page.getByTestId('settings-page')
    await expect(shell).toBeVisible({ timeout: 20_000 })
    const box = await shell.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(1100)
    await expectNoHorizontalOverflow(page)

    // 分區頁籤（owner 工作區改版）存在時須為左欄直排、內容在其右側
    // 只認頂層分區導航（settings-scroll 直系子層的 tablist），卡內嵌套 tablist 不算
    const tablist = shell.locator('[data-testid="settings-scroll"] > div > [role="tablist"]')
    if ((await tablist.count()) > 0) {
      const navBox = await tablist.boundingBox()
      const firstTab = await tablist.getByRole('tab').first().boundingBox()
      const secondTab = await tablist.getByRole('tab').nth(1).boundingBox()
      expect(navBox?.width ?? 0).toBeLessThanOrEqual(320)
      // 直排：第二個頁籤在第一個下方
      expect((secondTab?.y ?? 0)).toBeGreaterThan((firstTab?.y ?? 0) + (firstTab?.height ?? 0) - 1)
      // 右欄內容起點在導航右側
      const contentX = await shell.evaluate((el) => {
        const scroll = el.querySelector('[data-testid="settings-scroll"] > div')
        const content = scroll?.querySelector(':scope > :not([role="tablist"])')
        return content?.getBoundingClientRect().x ?? 0
      })
      expect(contentX).toBeGreaterThan((navBox?.x ?? 0) + (navBox?.width ?? 0))
    }
  })

  test('1440: agent settings uses full main width with right rail', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent/settings')

    const root = page.getByTestId('agent-settings')
    await expect(root).toBeVisible({ timeout: 20_000 })
    const box = await root.boundingBox()
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(1100)
    await expectNoHorizontalOverflow(page)
  })

  test('390: AI/agent settings stack without horizontal overflow', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })

    await page.goto('/ai/settings')
    await expect(page.getByTestId('settings-page')).toBeVisible({ timeout: 20_000 })
    await expectNoHorizontalOverflow(page)

    await page.goto('/agent/42/agent/settings')
    await expect(page.getByTestId('agent-settings')).toBeVisible({ timeout: 20_000 })
    await expectNoHorizontalOverflow(page)
  })
})
