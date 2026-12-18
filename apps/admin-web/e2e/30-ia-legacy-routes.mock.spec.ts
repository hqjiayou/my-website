import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * #299 批三 D：Prompt 单入口旧址重定向 + 已下线占位旧址说明页。
 * mock API；不证明服务端契约。
 */
test.describe('IA legacy routes', () => {
  test('legacy /ai/prompts redirects to prompt single entry agent tab, preserving query', async ({
    page,
  }) => {
    await loginWithMocks(page)

    await page.goto('/ai/prompts?agent=42&from=bookmark')
    await expect(page).toHaveURL(/\/ai\/prompt-templates\?/)
    const url = new URL(page.url())
    expect(url.searchParams.get('tab')).toBe('agent-prompt')
    expect(url.searchParams.get('agent')).toBe('42')
    expect(url.searchParams.get('from')).toBe('bookmark')

    await expect(page.getByRole('tab', { name: 'Prompt settings' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(page.getByRole('heading', { name: 'Prompt settings' })).toBeVisible()

    // 单入口内切回模板分頁，功能不丢。
    await page.getByRole('tab', { name: 'Prompt templates' }).click()
    await expect(page.getByRole('heading', { name: 'Prompt templates' })).toBeVisible()
    expect(new URL(page.url()).searchParams.get('tab')).toBeNull()
  })

  test('retired placeholder paths render explanation pages instead of 404', async ({ page }) => {
    await loginWithMocks(page)

    const cases = [
      { path: '/config/params', heading: 'Parameters', destination: '/ai/settings' },
      { path: '/analytics', heading: 'Analytics', destination: '/ai/usage' },
      { path: '/system', heading: 'System settings', destination: '/system/users' },
      { path: '/developer', heading: 'Developer Options', destination: '/agent' },
    ] as const

    for (const item of cases) {
      await page.goto(item.path)
      await expect(page).toHaveURL(new RegExp(`${item.path}$`))
      await expect(page.getByRole('heading', { name: item.heading })).toBeVisible()
      await expect(page.getByText(/has been retired/)).toBeVisible()
      await expect(page.locator(`a[href="${item.destination}"]`).first()).toBeVisible()
      await expect(page.locator('a[href="/inbox"]').first()).toBeVisible()
    }
  })
})
