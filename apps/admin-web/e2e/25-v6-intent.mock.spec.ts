import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * V6 意圖命令層 v1：白名單解析 + diff 預覽 + 執行/undo + 補全 chips + 不可逆確認 + 審計。
 * mock：Demo Agent temperature 0.2；經驗待審 1 條。
 */
test.describe('V6 intent bar', () => {
  test('temperature intent: diff preview, Enter executes, undo toast', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('Demo Agent temperature 0.3')
    const card = page.locator('[data-intent-card="temperature"]')
    await expect(card).toBeVisible()
    await expect(card).toContainText('0.2 → 0.3')
    await input.press('Enter')
    await expect(page.getByText(/Executed/)).toBeVisible()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByText('Undone')).toBeVisible()

    // 審計尾欄留痕
    await page.getByTestId('command-menu-trigger').click()
    await expect(page.locator('[data-intent-audit]')).toContainText('temperature')
  })

  test('missing agent slot offers chips that fill the slot', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('temperature 0.5')
    await expect(page.locator('[data-intent-missing]')).toBeVisible()
    await page.getByTestId('command-menu').getByRole('button', { name: 'Demo Agent' }).click()
    await expect(page.locator('[data-intent-card="temperature"]')).toContainText('0.2 → 0.5')
  })

  test('unparseable intent degrades honestly, jump list still there', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    await page.getByTestId('command-menu').getByRole('combobox').fill('approve lesson zzzqqq')
    await expect(page.locator('[data-intent-not-understood]')).toBeVisible()
    await expect(page.locator('[data-intent-card]')).toHaveCount(0)
  })

  test('publish is irreversible: Enter opens confirm, cancel keeps panel', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('publish Demo Agent')
    await expect(page.locator('[data-intent-card="publish"]')).toBeVisible()
    await input.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    await expect(page.locator('[data-intent-card="publish"]')).toBeVisible()
  })

  // Issue #297 UoW-2：intent 發布與正規入口同口徑——預覽綁定 live 前置條件，
  // 執行請求帶 expectedLiveRevisionNo（mock 從未發布 → 0），預覽明示發布已保存工作副本。
  test('publish intent carries expectedLiveRevisionNo from preview', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('publish Demo Agent')
    const card = page.locator('[data-intent-card="publish"]')
    await expect(card).toContainText('never published')
    await expect(card).toContainText('unsaved edits are not included')
    await input.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    const publishRequest = page.waitForRequest(
      (request) =>
        request.method() === 'POST' && /\/ai\/published-revisions$/.test(new URL(request.url()).pathname),
    )
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Execute' }).click()
    const request = await publishRequest
    expect(request.postDataJSON()).toEqual({ expectedLiveRevisionNo: 0 })
    await expect(page.getByText(/Executed.*publish r1/)).toBeVisible()
  })

  // Issue #297 UoW-2：409 前置過期（別處已發布）誠實報錯、不盲目重試覆蓋。
  test('publish intent 409 stale live reports error without overwriting', async ({ page }) => {
    await loginWithMocks(page)
    let publishPosts = 0
    await page.route(/\/ai\/published-revisions$/, async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback()
        return
      }
      publishPosts += 1
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 1005,
          message: 'common.error.conflict',
          data: { currentLiveRevisionNo: 3 },
        }),
      })
    })
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('publish Demo Agent')
    await expect(page.locator('[data-intent-card="publish"]')).toContainText('never published')
    await input.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Execute' }).click()
    await expect(page.locator('[data-intent-card="publish"]')).toContainText(
      'changed elsewhere (now r3); nothing was overwritten',
    )
    await expect(page.getByText(/Executed.*publish/)).toHaveCount(0)
    expect(publishPosts).toBe(1)
  })
})
