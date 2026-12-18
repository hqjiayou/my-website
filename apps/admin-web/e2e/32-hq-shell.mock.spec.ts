import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * #299 G3-A 共用殼量測：單左欄、主區寬單調、頂欄切換器保留子頁、390 無橫向溢出。
 * mock API；量測對象為 studio-main 外框（G1：1440 主區 1220、1280 主區 1060）。
 */
test.describe('HQ shared shell', () => {
  test('1440 main >= 1100 with a single left rail; 1280 main > 1024 main', async ({ page }) => {
    await loginWithMocks(page)

    const mainWidth = async () =>
      Math.round((await page.getByTestId('studio-main').boundingBox())?.width ?? 0)

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Demo Agent' })).toBeVisible({ timeout: 20_000 })
    expect(await mainWidth()).toBeGreaterThanOrEqual(1100)
    // 左欄列數 = 1：只有全局側欄，無 Studio Agent 面板、無側欄置頂列表、無常駐右欄
    await expect(page.locator('#admin-sidebar')).toHaveCount(1)
    await expect(page.getByTestId('studio-agent-panel')).toHaveCount(0)
    await expect(page.locator('[data-sidebar-agents]')).toHaveCount(0)
    await expect(page.getByTestId('studio-playground-surface')).toBeHidden()

    await page.setViewportSize({ width: 1280, height: 800 })
    const width1280 = await mainWidth()
    await page.setViewportSize({ width: 1024, height: 768 })
    const width1024 = await mainWidth()
    expect(width1280).toBeGreaterThan(width1024)
  })

  test('topbar switcher searches by code and preserves the current subpage', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent/runs')
    await expect(page.getByTestId('agent-switcher-trigger')).toBeVisible({ timeout: 20_000 })

    await page.getByTestId('agent-switcher-trigger').click()
    const search = page.getByTestId('agent-switcher-search')
    await expect(search).toBeFocused()
    await search.fill('other')
    await expect(page.locator('[data-agent-switcher-option="43"]')).toBeVisible()
    await page.keyboard.press('Enter')
    await page.waitForURL('**/agent/43/agent/runs')
    await expect(page.getByRole('heading', { name: 'Other Agent' })).toBeVisible()
  })

  test('switcher keeps only view/panel/cap, drops evidence params of the old agent', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    // 證據深鏈（會話 id + 失敗消息）切 Agent 後不得帶過去
    await page.goto('/agent/42/agent/runs?id=201&messageId=9001&report=7&lesson=3')
    await expect(page.getByTestId('agent-switcher-trigger')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('agent-switcher-trigger').click()
    await page.getByTestId('agent-switcher-search').fill('other')
    await page.locator('[data-agent-switcher-option="43"]').click()
    await page.waitForURL('**/agent/43/agent/runs')
    expect(new URL(page.url()).search).toBe('')

    // 語義參數 view/panel 保留，lesson 丟棄
    await page.goto('/agent/43/agent?view=playground&panel=probe&lesson=3')
    await expect(page.getByTestId('agent-switcher-trigger')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('agent-switcher-trigger').click()
    await page.getByTestId('agent-switcher-search').fill('demo')
    await page.locator('[data-agent-switcher-option="42"]').click()
    await page.waitForURL('**/agent/42/agent?view=playground&panel=probe')
  })

  test('390: drawer nav touch targets >= 44 and no horizontal overflow', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Demo Agent' })).toBeVisible({ timeout: 20_000 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true)

    // 切換器下拉在 390 不被視口裁切（右對齊 + max-w calc）
    await page.getByTestId('agent-switcher-trigger').click()
    const dropdown = page.getByTestId('agent-switcher-dropdown')
    await expect(dropdown).toBeVisible()
    const dropdownBox = (await dropdown.boundingBox())!
    expect(dropdownBox.x).toBeGreaterThanOrEqual(0)
    expect(dropdownBox.x + dropdownBox.width).toBeLessThanOrEqual(390)
    await page.keyboard.press('Escape')
    await expect(dropdown).toHaveCount(0)

    // 打開抽屜導航，首個導航項觸控高 ≥44
    await page.locator('header').first().getByRole('button').first().click()
    const firstNav = page.locator('#admin-sidebar .admin-nav-item').first()
    await expect(firstNav).toBeVisible()
    const box = (await firstNav.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true)
  })

  test('cap drawer dirty: history back changing cap is blocked until confirmed', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    await page.goto('/agent/42/agent?cap=tools')
    const panel = page.getByTestId('studio-capability-panel')
    await expect(panel).toBeVisible({ timeout: 20_000 })

    // MCP 模式改一格 → 抽屜 dirty（保存欄出現）
    await panel.getByRole('radio', { name: /Off This/ }).click()
    await expect(panel.getByTestId('settings-save-bar')).toHaveCount(1)
    await expect(page.getByTestId('studio-publish')).toBeDisabled()

    // 點 Build 頁籤摘 cap（卸載抽屜）被守衛攔截：確認框出現、URL 與編輯都還在
    await page.goBack()
    const guard = page.getByRole('dialog', { name: 'Unsaved changes', exact: true })
    await expect(guard).toBeVisible()
    await expect(page).toHaveURL(/[?&]cap=tools/)
    await guard.getByRole('button', { name: 'Keep editing' }).click()
    await expect(guard).toHaveCount(0)
    await expect(page).toHaveURL(/[?&]cap=tools/)
    await expect(panel.getByTestId('settings-save-bar')).toHaveCount(1)

    // 再次點 Build 並確認放棄 → cap 變化放行、抽屜卸載
    await page.goBack()
    await expect(guard).toBeVisible()
    await guard.getByRole('button', { name: 'Discard and leave' }).click()
    await expect(page).not.toHaveURL(/[?&]cap=/)
    await expect(panel).toHaveCount(0)
  })

  test('playground wide tab: probe sub-tab reachable, build draft surface hidden not unmounted', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent?view=playground&panel=probe')
    await expect(page.locator('[data-probe-bench]')).toBeVisible({ timeout: 20_000 })
    const benchBox = (await page.locator('[data-probe-bench]').boundingBox())!
    // 探針脫離 368 窄欄：寬面容器內 ≥600
    expect(benchBox.width).toBeGreaterThanOrEqual(600)
    await page.locator('[data-rail-tab="chat"]').click()
    await expect(page.getByTestId('studio-playground-surface').getByPlaceholder('Preview message…')).toBeVisible()
  })
})
