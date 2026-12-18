import { expect, test, type Page } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * #299 G4-B 其餘頁推廣：Runs 全寬關鍵列、推廣頁密度（行 44 / 控件 32）、390 整頁不橫向溢出。
 * mock API；量測為外框尺寸與列存在性，不以像素差當設計通過。
 */
async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const el = document.documentElement
    return el.scrollWidth - el.clientWidth
  })
  expect(overflow).toBeLessThanOrEqual(0)
}

test.describe('HQ G4-B pages', () => {
  test('runs full width keeps agent/status/duration/model columns', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent/runs')

    const workbench = page.getByTestId('studio-runs-workbench')
    await expect(workbench.locator('tbody tr[data-row-key="101"]')).toBeVisible({ timeout: 20_000 })
    for (const header of ['Agent', 'Last run', 'Duration', 'Model', 'Source', 'User', 'Created']) {
      await expect(workbench.getByRole('columnheader', { name: header, exact: true })).toBeVisible()
    }
    // mock 最近一輪：101 completed / 1.2 s / gpt-test-cli；102 error / 700 ms / mock-model
    await expect(workbench.locator('[data-run-status="completed"]')).toBeVisible()
    await expect(workbench.locator('[data-run-status="error"]')).toBeVisible()
    await expect(workbench.getByText('1.2 s')).toBeVisible()
    await expect(workbench.getByText('700 ms')).toBeVisible()
    await expect(workbench.getByText('gpt-test-cli')).toBeVisible()
    await expect(workbench.getByText('Demo Agent').first()).toBeVisible()

    // comfortable 行高 44（40–48 檔內）
    const rowHeight = await workbench
      .locator('tbody tr[data-row-key="101"]')
      .evaluate((el) => Math.round(el.getBoundingClientRect().height))
    expect(rowHeight).toBeGreaterThanOrEqual(40)
    expect(rowHeight).toBeLessThanOrEqual(48)
  })

  test('runs failed deep link still highlights the failed turn', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent/runs?id=102&view=trace&messageId=12')
    const highlighted = page.locator('[data-testid="runs-trace-turn"][data-highlighted="true"]')
    await expect(highlighted).toBeVisible({ timeout: 20_000 })
    await expect(highlighted).toHaveAttribute('data-message-id', '12')
  })

  test('390: conversations/files/users/roles/menus have no page horizontal overflow', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })

    for (const path of ['/ai/conversations', '/operation/files', '/system/users', '/system/roles', '/system/menus']) {
      await page.goto(path)
      await page.waitForLoadState('domcontentloaded')
      // 等表格/卡片掛載後再量，避免空殼假通過
      await expect(page.locator('table.admin-data-table, .admin-table-shell').first()).toBeVisible({
        timeout: 20_000,
      })
      await expectNoHorizontalOverflow(page)
    }
  })

  test('390: runs cards stack without page horizontal overflow', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/agent/42/agent/runs')
    await expect(page.getByTestId('studio-runs-workbench').getByText(/Preview debug session/).filter({ visible: true }).first()).toBeVisible({
      timeout: 20_000,
    })
    await expectNoHorizontalOverflow(page)
  })
})
