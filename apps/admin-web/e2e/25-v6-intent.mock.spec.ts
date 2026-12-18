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

  // Issue #298 UoW-3：否定句絕不解析為該動作（中英），不出現意圖卡。
  test('negated commands are refused, never parsed as the action', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    for (const q of ['不要发布 Demo Agent', '别批准 Weather API 经验', 'do not publish Demo Agent', 'never approve lesson']) {
      await input.fill(q)
      await expect(page.locator('[data-intent-negated]')).toBeVisible()
      await expect(page.locator('[data-intent-card]')).toHaveCount(0)
    }
    await input.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    await expect(page.getByText(/Executed/)).toHaveCount(0)
  })

  // Issue #298 UoW-3：temperature 嚴格校驗——負數不吞負號、科學計數/超範圍報錯不修正。
  test('temperature rejects negative, scientific and out-of-range values', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    for (const q of [
      'Demo Agent temperature -0.5',
      'Demo Agent temperature 1e-1',
      'Demo Agent temperature 2.5',
      'Demo Agent temperature 0.3.5',
    ]) {
      await input.fill(q)
      await expect(page.locator('[data-intent-invalid]')).toBeVisible()
      await expect(page.locator('[data-intent-card="temperature"]')).toHaveCount(0)
    }
    // 合法值仍可解析
    await input.fill('Demo Agent temperature 0.3')
    await expect(page.locator('[data-intent-card="temperature"]')).toContainText('0.2 → 0.3')
  })

  // Issue #298 UoW-3：多同名 preset 列候選澄清，不取第一個；點候選以 #id 精確指定。
  test('duplicate preset names ask to clarify instead of taking the first', async ({ page }) => {
    await loginWithMocks(page)
    await page.route(/\/admin\/ai\/chain-presets$/, async (route) => {
      if (route.request().method() !== 'GET') {
        await route.fallback()
        return
      }
      const preset = (id: number, entryIds: number[]) => ({
        id,
        name: 'fast-chain',
        purpose: 'CHAT',
        entryIds,
        version: 1,
        createdAt: '2026-12-18T00:00:00Z',
        updatedAt: '2026-12-18T00:00:00Z',
      })
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ code: 0, message: 'ok', data: [preset(11, [1]), preset(12, [2, 3])] }),
      })
    })
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('Demo Agent chain fast-chain')
    await expect(page.locator('[data-intent-ambiguous]')).toBeVisible()
    await expect(page.locator('[data-intent-card="chain-preset"]')).toHaveCount(0)
    await page.getByTestId('command-menu').getByRole('button', { name: /#12/ }).click()
    await expect(page.locator('[data-intent-card="chain-preset"]')).toContainText('fast-chain [2, 3]')
  })

  // Issue #298 UoW-3：批准類 Enter 只開確認框不直執行；確認框內再按 Enter 落在「取消」不執行。
  test('approve intent: Enter opens confirm only, second Enter does not execute', async ({ page }) => {
    let approvePosts = 0
    await loginWithMocks(page)
    await page.route(/\/experience-lessons\/\d+\/approve$/, async (route) => {
      approvePosts += 1
      await route.fallback()
    })
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('approve Weather API rate limit lesson')
    await expect(page.locator('[data-intent-card="lesson"]')).toBeVisible()
    await input.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    expect(approvePosts).toBe(0)
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    expect(approvePosts).toBe(0)
    await expect(page.getByText(/Executed/)).toHaveCount(0)
  })
})
