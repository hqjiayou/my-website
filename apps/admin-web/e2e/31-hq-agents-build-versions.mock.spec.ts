import { expect, test, type Page } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/** 頂欄 Publish 先開確認框（版本摘要+變更概要），確認才真發（自查 P1-1）。 */
async function publishViaConfirm(page: Page) {
  await page.getByTestId('studio-publish').click()
  const dialog = page.getByRole('dialog', { name: /Publish saved working copy/ })
  await expect(dialog).toBeVisible()
  await dialog.getByTestId('confirm-dialog-confirm').click()
}

/**
 * #299 G3-C：Agents 列表一行看懂 + Build 文檔流 + Versions 並排 Diff。
 * mock API；不證明服務端契約。主用模型名經既有 chain + 目錄接口解析。
 */
test.describe('HQ agents / build / versions (G3-C)', () => {
  test('agents list: identity, live version, primary model and attention in one row', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent')

    const identity = page.getByTestId('agent-identity-42')
    await expect(identity).toBeVisible()
    await expect(identity).toContainText('Demo Agent')
    await expect(identity).toContainText('demo-agent')
    await expect(identity).toContainText('AI only')

    await expect(page.getByTestId('agent-live-42')).toHaveText('r1')
    await expect(page.getByTestId('agent-live-42')).toHaveAttribute('data-state', 'live')

    const chain = page.getByTestId('agent-chain-42')
    await expect(chain).toContainText('KEY · Mock Model')
    await expect(chain).toContainText('CLI · Not configured')
    await expect(chain).not.toContainText('CLI 0')

    await expect(page.getByTestId('agent-attention-42')).toContainText(/lessons pending/)

    const rowHeight = await identity.evaluate((el) => el.closest('tr')?.getBoundingClientRect().height ?? 0)
    expect(rowHeight).toBeGreaterThanOrEqual(52)
    expect(rowHeight).toBeLessThanOrEqual(64)
  })

  test('build: 880 document flow, capabilities summary above the fold, parameters section', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    const doc = page.getByTestId('studio-build-doc')
    const docBox = await doc.boundingBox()
    expect(docBox).not.toBeNull()
    expect(docBox!.width).toBeLessThanOrEqual(880)

    const summary = page.getByTestId('build-capabilities-summary')
    await expect(summary).toBeVisible()
    await expect(summary).toContainText('Capabilities summary')
    const summaryBox = await summary.boundingBox()
    expect(summaryBox).not.toBeNull()
    expect(summaryBox!.y + summaryBox!.height).toBeLessThanOrEqual(900)

    await expect(page.getByText(/Saving writes the working copy only/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Parameters' })).toBeVisible()
    await expect(page.getByTestId('build-temperature-saved')).toBeVisible()
    await expect(page.getByTestId('build-capabilities')).toBeVisible()
  })

  test('versions: diff is side-by-side and pane has no 704 cap', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    const editor = page.locator('.cm-content').first()
    await expect(editor).toContainText('You are a helpful assistant.')

    // 頂欄 Publish 只開確認框：取消不發布（自查 P1-1）
    await page.getByTestId('studio-publish').click()
    const publishDialog = page.getByRole('dialog', { name: /Publish saved working copy/ })
    await expect(publishDialog).toBeVisible()
    await expect(publishDialog).toContainText(/Nothing is live yet/)
    await publishDialog.getByRole('button', { name: 'Cancel', exact: true }).last().click()
    await expect(publishDialog).toBeHidden()
    await expect(page.getByText(/Published as revision 1/)).toHaveCount(0)

    await publishViaConfirm(page)
    await expect(page.getByText(/Published as revision 1/)).toBeVisible()

    await editor.click()
    await page.keyboard.type(' side-by-side-marker')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)

    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')

    const pane = page.getByTestId('studio-versions-pane')
    await expect(pane).toBeVisible()
    const maxWidth = await pane.evaluate((el) => getComputedStyle(el).maxWidth)
    expect(maxWidth).toBe('none')

    await page.getByTestId('studio-workingcopy-view').click()
    const diff = page.getByTestId('studio-diff-side-by-side')
    await expect(diff).toBeVisible()
    await expect(diff).toContainText('side-by-side-marker')

    const left = diff.locator('[data-diff-side="left"]').first()
    const right = diff.locator('[data-diff-side="right"]').first()
    const leftBox = await left.boundingBox()
    const rightBox = await right.boundingBox()
    expect(leftBox).not.toBeNull()
    expect(rightBox).not.toBeNull()
    expect(rightBox!.x).toBeGreaterThan(leftBox!.x)
    expect(Math.abs(rightBox!.width - leftBox!.width)).toBeLessThanOrEqual(2)
  })

  test('versions 390: revision rows wrap, buttons >= 44, no horizontal overflow', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    await publishViaConfirm(page)
    await expect(page.getByText(/Published as revision 1/)).toBeVisible()

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/agent/42/agent/versions')
    const row = page.getByTestId('studio-version-published-1')
    await expect(row).toBeVisible()
    await expect(page.getByTestId('studio-version-current')).toBeVisible()

    for (const testId of ['studio-workingcopy-view', 'studio-version-view-1', 'studio-version-restore-1']) {
      const button = page.getByTestId(testId)
      await expect(button).toBeVisible()
      const box = (await button.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(390)
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true)
  })
})
