import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * #299 批三 B（§9-11/#12）：ModelPicker 真切主用、DataTable 錯誤保留數據、
 * 模型頁切 tab 不重彈添加窗、鏈鍵盤排序目標、spec 完整複製、異模式明示。
 */
test.describe('HQ model picker / table / channel misc', () => {
  test('ModelPicker selecting an entry switches that mode primary and reads back', async ({ page }) => {
    await loginWithMocks(page)
    const puts: Array<{ url: string; body: unknown }> = []
    page.on('request', (request) => {
      if (request.method() === 'PUT' && /\/ai\/chain\/(KEY|CLI)$/.test(request.url())) {
        puts.push({ url: request.url(), body: request.postDataJSON() })
      }
    })
    await page.goto('/agent/42/agent')
    await expect(page.getByTestId('model-capsule-cli')).toContainText('Not configured')

    await page.getByTestId('studio-model-picker-trigger').click()
    const popover = page.getByTestId('studio-model-picker-popover')
    await expect(popover).toContainText('Selecting sets that mode')
    await popover.getByRole('button', { name: /gpt-test-cli/ }).click()

    await expect(page.getByTestId('model-capsule-cli')).toContainText('gpt-test-cli')
    expect(puts).toHaveLength(1)
    expect(puts[0].url).toMatch(/\/ai\/chain\/CLI$/)
    expect(puts[0].body).toEqual({ entryIds: [2] })
    // 選擇本身不再打開管理抽屜丟上下文。
    await expect(page).not.toHaveURL(/[?&]cap=models/)
  })

  test('DataTable keeps existing rows with an error banner when refresh fails', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent')
    const table = page.locator('table.admin-data-table-v5')
    await expect(table.getByRole('link', { name: 'Demo Agent' })).toBeVisible()

    await page.route('**/admin/agents**', (route) =>
      route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({ code: 502, message: 'Bad Gateway' }),
      }),
    )
    await page.getByRole('button', { name: 'Refresh' }).click()

    await expect(page.getByTestId('data-table-error-banner')).toBeVisible()
    await expect(page.getByTestId('data-table-error-banner').getByRole('button', { name: 'Retry' })).toBeVisible()
    await expect(table.getByRole('link', { name: 'Demo Agent' })).toBeVisible()
  })

  test('model page tab switches do not reopen add dialogs', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/ai/model-entries?tab=channels')
    await page.getByRole('button', { name: 'Add API channel' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.getByRole('tab', { name: 'Chain templates' }).click()
    await expect(page.getByRole('button', { name: 'New template' })).toBeVisible()
    await page.getByRole('button', { name: 'New template' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.getByRole('tab', { name: 'Proxy service' }).click()
    await expect(page.getByRole('heading', { name: 'Proxy status' })).toBeVisible()
    await page.getByRole('tab', { name: 'Connections & models' }).click()
    await expect(page.getByRole('button', { name: 'Add API channel' })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.getByRole('tab', { name: 'Chain templates' }).click()
    await expect(page.getByRole('button', { name: 'New template' })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('chain keyboard reorder only from the row itself; spec copy keeps full prefix', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await loginWithMocks(page)
    await page.route('**/admin/agents/42/ai/chain', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: { agentId: 42, keyEntryIds: [1, 3], cliEntryIds: [2] },
        }),
      }),
    )
    await page.goto('/agent/42/agent?cap=models')
    const panel = page.getByTestId('studio-capability-panel')

    // CLI 成員：顯示短 id，複製完整 spec（含協議/路由前綴）。
    await panel.getByRole('button', { name: 'Copy openai:codex-oauth/gpt-test-cli' }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(
      'openai:codex-oauth/gpt-test-cli',
    )

    await panel.getByRole('tab', { name: /KEY/ }).click()
    const firstRow = panel.getByLabel('Chain member 1: Mock Model')
    await expect(firstRow).toContainText('Mock Model')

    // 焦點在行內按鈕時方向鍵不排序。
    await firstRow.getByRole('button', { name: 'Move down' }).focus()
    await page.keyboard.press('ArrowDown')
    await expect(panel.getByLabel('Chain member 1: Mock Model')).toBeVisible()

    // 焦點在行本身時才排序。
    await firstRow.focus()
    await page.keyboard.press('ArrowDown')
    await expect(panel.getByLabel('Chain member 1: Disabled Model')).toBeVisible()
  })

  test('wrong-mode chain members and template drops are named before save/load', async ({ page }) => {
    await loginWithMocks(page)
    await page.route('**/admin/agents/42/ai/chain', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: { agentId: 42, keyEntryIds: [2], cliEntryIds: [] },
        }),
      }),
    )
    await page.route('**/admin/ai/chain-presets', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: [{ id: 7, name: 'Mixed template', entryIds: [1, 2, 99], version: 1 }],
        }),
      }),
    )
    await page.goto('/agent/42/agent?cap=models')
    const panel = page.getByTestId('studio-capability-panel')
    await panel.getByRole('tab', { name: /KEY/ }).click()
    await expect(panel.getByText(/not KEY mode and would be rejected/)).toContainText('gpt-test-cli (CLI)')

    await panel.getByText('Chain template').last().click()
    await panel.getByLabel('Chain template').last().click()
    await page.getByRole('option', { name: /Mixed template/ }).click()
    await panel.getByRole('button', { name: 'Load template' }).last().click()
    const dialog = page.getByRole('dialog', { name: 'Load chain template' })
    await expect(dialog).toContainText('will not be copied in')
    await expect(dialog).toContainText('gpt-test-cli (CLI)')
    await expect(dialog).toContainText('#99')
  })

  test('missing-member verdict waits for the catalog to load', async ({ page }) => {
    await loginWithMocks(page)
    let releaseEntries!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseEntries = resolve
    })
    await page.route('**/admin/ai/model-entries', async (route) => {
      await gate
      await route.fallback()
    })
    await page.goto('/agent/42/agent?cap=models')
    const panel = page.getByTestId('studio-capability-panel')
    await panel.getByRole('tab', { name: /KEY/ }).click()
    await expect(panel.getByText(/missing member/)).toHaveCount(0)
    releaseEntries()
    await expect(panel.getByText('Mock Model')).toBeVisible()
    await expect(panel.getByText(/missing member/)).toHaveCount(0)
  })
})
