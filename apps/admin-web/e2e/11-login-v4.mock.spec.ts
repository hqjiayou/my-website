import { expect, test, type Page } from '@playwright/test'

import { installAgentConsoleMocks } from './mockApi'

/** V4 FE-1g：登录页按 V4 亮色重做（像素海洋场景保留），认证行为不变。 */
async function openLogin(page: Page, width: number, height: number) {
  await page.addInitScript(() => {
    window.localStorage.setItem('admin-web.locale', 'en-US')
    window.localStorage.removeItem('admin_access_token')
  })
  await installAgentConsoleMocks(page)
  await page.setViewportSize({ width, height })
  await page.goto('/login')
  await expect(page.getByTestId('login-card')).toBeVisible({ timeout: 20_000 })
}

async function box(page: Page, selector: string) {
  const b = await page.locator(selector).first().boundingBox()
  if (!b) throw new Error('no box for ' + selector)
  return b
}

test.describe('Login V4 (FE-1g)', () => {
  test('card uses V4 tokens; fields, icon buttons, remember and submit are >= 44px', async ({ page }) => {
    await openLogin(page, 1440, 900)
    const submit = page.locator('button[type="submit"]')
    // 亮色 V4 墨色主按钮
    expect(await submit.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(28, 29, 31)')
    expect((await box(page, '#username')).height).toBeGreaterThanOrEqual(44)
    expect((await box(page, '#password')).height).toBeGreaterThanOrEqual(44)
    expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    const remember = page.getByText('Remember username').locator('xpath=..')
    expect((await remember.boundingBox())!.height).toBeGreaterThanOrEqual(44)

    await page.locator('#password').fill('secret')
    for (const name of ['Clear password', 'Show password']) {
      const b = (await page.getByRole('button', { name }).boundingBox())!
      expect(b.width).toBeGreaterThanOrEqual(44)
      expect(b.height).toBeGreaterThanOrEqual(44)
    }
    // 像素海洋场景仍在（品牌元素）
    await expect(page.locator('.login-pixel-ocean')).toHaveCount(1)
    await page.locator('#password').fill('')
    await page.screenshot({ path: 'e2e/artifacts/login-v4-1440.png' })
  })

  test('keyboard focus is visible on fields and submit', async ({ page }) => {
    await openLogin(page, 1440, 900)
    await page.locator('#username').fill('')
    await page.locator('#username').focus()
    await page.keyboard.press('Tab')
    const focused = page.locator(':focus')
    const ring = await focused.evaluate((el) => {
      const s = getComputedStyle(el)
      return el.matches(':focus-visible') && (s.outlineStyle !== 'none' || s.boxShadow !== 'none')
    })
    expect(ring).toBe(true)
    await page.locator('button[type="submit"]').focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const submitRing = await page
      .locator('button[type="submit"]')
      .evaluate((el) => {
        const s = getComputedStyle(el)
        return s.outlineStyle !== 'none' || s.boxShadow !== 'none'
      })
    expect(submitRing).toBe(true)
  })

  test('validation messages are shown and sign-in still calls the login API and lands on /agent', async ({ page }) => {
    await openLogin(page, 390, 844)
    await page.locator('#username').fill('')
    await page.locator('button[type="submit"]').click()
    await expect(page.locator('#username')).toHaveAttribute('aria-invalid', 'true')
    const card = (await page.getByTestId('login-card').boundingBox())!
    expect(card.x).toBeGreaterThanOrEqual(0)
    expect(card.x + card.width).toBeLessThanOrEqual(390)
    await page.screenshot({ path: 'e2e/artifacts/login-v4-390.png' })

    const loginRequest = page.waitForRequest((r) => r.url().includes('/auth/admin/login') && r.method() === 'POST')
    await page.locator('#username').fill('admin')
    await page.locator('#password').fill('admin-pass')
    await page.locator('button[type="submit"]').click()
    const req = await loginRequest
    expect(req.postDataJSON()).toEqual({ username: 'admin', password: 'admin-pass' })
    await page.waitForURL('**/agent')
  })
})
