import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/** V6 分面（#295）：chip 由契约生成，点击循环并同步 URL。 */
test.describe('V6 conversation facets', () => {
  test('source and range chips cycle into URL', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent/runs')
    const source = page.locator('[data-facet="source"]')
    await expect(source).toBeVisible()
    await expect(source).toHaveAttribute('data-facet-backend', 'ready')
    await source.click()
    await expect(page).toHaveURL(/source=PORTAL/)
    await expect(source).toHaveAttribute('data-facet-active', 'PORTAL')
    await source.click()
    await expect(page).toHaveURL(/source=ADMIN_PREVIEW/)
    await source.click()
    await expect(page).not.toHaveURL(/source=/)

    const range = page.locator('[data-facet="timeRange"]')
    await range.click()
    await expect(page).toHaveURL(/range=today/)
    await range.click()
    await expect(page).toHaveURL(/range=7d/)
  })
})
