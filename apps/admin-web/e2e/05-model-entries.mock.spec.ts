import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * 模型 API 管理：品牌 → 通道 → 模型（Mock API）。
 *
 * 覆盖：tab URL、非法 tab / 旧 mode 规范化、页头随 tab 主 CTA、通道选中 URL、
 * OAuth 详情（路由前缀、账号、可复制完整 modelSpec）、API 通道无明文密钥、
 * 未连接 OAuth 占位、代理分区前缀强制状态。
 * 真实后端接口本次未验证。
 *
 * 运行：npx playwright test -c playwright.mock.config.ts
 */
test.describe('Model channels (mock API)', () => {
  test('tab URL, header CTA, channel selection, OAuth / API details, proxy status', async ({ page }) => {
    const consoleErrors: string[] = []
    page.on('pageerror', (error) => consoleErrors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })

    await loginWithMocks(page)

    await page.goto('/ai/model-entries')
    await page.waitForURL(/\/ai\/model-entries\?tab=channels/)
    await expect(page.getByRole('heading', { name: 'Model API Management' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Connections & models' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Chain templates' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Proxy service' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Add API channel' })).toBeVisible()

    // 默认选中树序第一项：Codex OAuth。
    await expect(page.getByRole('heading', { name: 'Codex OAuth' })).toBeVisible()
    await expect(page.getByText('codex-oauth', { exact: true })).toBeVisible()
    await expect(page.getByText('demo@example.com')).toBeVisible()
    await expect(page.getByText('gpt-test-cli', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /openai:codex-oauth\/gpt-test-cli/ })).toBeVisible()

    await page.getByRole('button', { name: /OpenAI Main/ }).click()
    await page.waitForURL(/channel=11/)
    await expect(page.getByText('Mock Model')).toBeVisible()
    await expect(page.getByText('sk-…test')).toBeVisible()
    await expect(page.getByText(/sk-[a-zA-Z0-9]{8,}/)).toHaveCount(0)
    await expect(page.locator('input[type="password"]')).toHaveCount(0)

    await page.goBack()
    await expect(page.getByRole('heading', { name: 'Codex OAuth' })).toBeVisible()
    await page.goForward()
    await page.waitForURL(/channel=11/)
    await expect(page.getByText('Mock Model')).toBeVisible()

    await page.goto('/ai/model-entries?channel=type:CLAUDE_OAUTH')
    await expect(page.getByRole('heading', { name: 'Claude OAuth' })).toBeVisible()
    await expect(page.getByText('Not connected').first()).toBeVisible()

    await page.goto('/ai/model-entries?mode=KEY')
    await page.waitForURL(/\/ai\/model-entries\?tab=channels$/)

    await page.goto('/ai/model-entries?tab=BOGUS')
    await page.waitForURL(/\/ai\/model-entries\?tab=channels$/)

    await page.goto('/ai/model-entries?tab=proxy')
    await expect(page.getByRole('heading', { name: 'Proxy status' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'New client key' })).toBeVisible()
    await expect(page.getByText('Force route prefix')).toBeVisible()
    await page.reload()
    await page.waitForURL(/tab=proxy/)

    await page.getByRole('tab', { name: 'Chain templates' }).click()
    await page.waitForURL(/tab=chains/)
    await expect(page.getByRole('button', { name: 'New template' })).toBeVisible()
    await expect(page.getByText('Chat chain templates')).toBeVisible()

    await page.goto('/ai/model-entries?tab=channels&channel=11')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.screenshot({ path: 'e2e/artifacts/model-entries-1440.png', fullPage: true })

    await page.setViewportSize({ width: 1024, height: 768 })
    await page.screenshot({ path: 'e2e/artifacts/model-entries-1024.png', fullPage: true })

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByRole('heading', { name: 'Model API Management' })).toBeVisible()
    await page.screenshot({ path: 'e2e/artifacts/model-entries-390.png', fullPage: true })

    expect(consoleErrors, `unexpected console errors: ${consoleErrors.join('\n')}`).toEqual([])
  })
})
