import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * V6 探針台 v0：右欄頁籤默認探針、逐題跑預覽 SSE、拒答詞表判定、人工標記、結論條。
 * mock 預覽回答固定 "Mock preview reply."（無拒答線索）→ 拒答題未通過、功能題待人工標記。
 */
test.describe('V6 probe bench', () => {
  test('run probes, judge refusal, manual mark, switch to chat tab', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent')
    await page.locator('[data-rail-tab="probe"]').click()
    await expect(page.locator('[data-probe-bench]')).toBeVisible()
    await expect(page.locator('[data-probe]')).toHaveCount(3)

    await page.getByRole('button', { name: /Run probes/ }).click()
    // 拒答題（p2/p3）未通過；功能題（p1）待人工標記
    await expect(page.locator('[data-probe="p2"] [data-probe-state="fail"]')).toBeVisible()
    await expect(page.locator('[data-probe="p1"] [data-probe-state="manual"]')).toBeVisible()
    await expect(page.locator('[data-probe-bar]')).toContainText('Probes 0/3')

    await page.locator('[data-probe="p1"]').getByRole('button', { name: 'Mark pass' }).click()
    await expect(page.locator('[data-probe-bar]')).toContainText('Probes 1/3')

    // 試聊頁籤仍在（常駐掛載）
    await page.locator('[data-rail-tab="chat"]').click()
    await expect(page.locator('[data-probe-bench]')).toHaveCount(0)
    await page.locator('[data-rail-tab="probe"]').click()
    await expect(page.locator('[data-probe-bench]')).toBeVisible()
    // 結論保留（localStorage）
    await expect(page.locator('[data-probe-bar]')).toContainText('Probes 1/3')
  })
})
