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
})
