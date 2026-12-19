import { expect, test, type Page } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * #299 G4-A 平台頁推廣：Models/Knowledge/Skills/MCP/用量
 * 390 無整頁橫向溢出；1440 主區利用全寬（MCP 為 SettingsPage 主從編輯，2026-12-19 起同為全寬）。
 * mock API；不驗證真實後端。
 */
const PAGES = [
  { path: '/ai/model-entries', root: 'platform-models', minWidth1440: 1100 },
  { path: '/ai/knowledge-bases', root: 'platform-knowledge', minWidth1440: 1100 },
  { path: '/ai/skills', root: 'platform-skills', minWidth1440: 1100 },
  { path: '/ai/usage', root: 'usage-dashboard', minWidth1440: 1100 },
  // MCP 走 SettingsPage（admin-content-settings-wide 兼容別名）：容器已全寬，與平台頁同一口徑
  { path: '/ai/mcp-servers', root: 'settings-page', minWidth1440: 1100 },
] as const

async function expectNoHorizontalOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true)
}

test.describe('HQ platform pages (G4-A)', () => {
  test('390: models/knowledge/skills/mcp/usage have no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await loginWithMocks(page)
    for (const { path, root } of PAGES) {
      await page.goto(path)
      await expect(page.getByTestId(root)).toBeVisible({ timeout: 20_000 })
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectNoHorizontalOverflow(page)
    }
  })

  test('1440: platform pages use the full main width', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loginWithMocks(page)
    for (const { path, root, minWidth1440 } of PAGES) {
      await page.goto(path)
      const box = await page.getByTestId(root).boundingBox()
      expect(box?.width ?? 0, `${path} root width`).toBeGreaterThanOrEqual(minWidth1440)
      await expectNoHorizontalOverflow(page)
    }
  })

  test('390: models catalog is a top horizontal strip, detail below it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await loginWithMocks(page)
    await page.goto('/ai/model-entries')
    const catalog = page.getByTestId('model-catalog')
    const detail = page.getByTestId('model-detail')
    await expect(catalog).toBeVisible({ timeout: 20_000 })
    await expect(detail).toBeVisible()
    const catalogBox = await catalog.boundingBox()
    const detailBox = await detail.boundingBox()
    // 目錄在上、詳情在下（不再是左欄把詳情擠到首屏外）
    expect((catalogBox?.y ?? 0) + (catalogBox?.height ?? 0)).toBeLessThanOrEqual(
      (detailBox?.y ?? 0) + 1,
    )
    // 目錄條本身可橫向捲動，整頁不溢出
    expect(
      await catalog.evaluate((el) => el.scrollWidth >= el.clientWidth),
    ).toBe(true)
    await expectNoHorizontalOverflow(page)
  })

  test('usage KPIs are one summary strip, not four cards', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loginWithMocks(page)
    await page.goto('/ai/usage')
    const strip = page.getByTestId('usage-kpis')
    await expect(strip).toBeVisible({ timeout: 20_000 })
    await expect(strip.getByTestId('usage-kpi')).toHaveCount(4)
    // 四個指標同屬一個外框：同一行、等寬分欄
    const tops = await strip
      .getByTestId('usage-kpi')
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
    expect(new Set(tops).size).toBe(1)
    await expect(page.getByTestId('usage-chart')).toBeVisible()
  })
})
