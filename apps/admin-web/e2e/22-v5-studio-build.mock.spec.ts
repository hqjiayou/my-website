import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

test.describe('Phase 3 Build tab V5 document editor', () => {
  test('document prompt without line numbers, compact temperature row, SettingsSaveBar, and expand drawer', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')

    // 1. Section headings are 15px (text-v5-section)
    const modelHeading = page.getByRole('heading', { name: 'Model', exact: true })
    await expect(modelHeading).toBeVisible()
    const fontSize = await modelHeading.evaluate((el) => getComputedStyle(el).fontSize)
    expect(fontSize).toBe('15px')

    // 2. Document-style prompt editor: no CodeMirror line-number gutter
    await expect(page.locator('.cm-content').first()).toBeVisible()
    await expect(page.locator('.cm-gutters')).toHaveCount(0)

    // 3. Temperature is directly visible without opening Advanced, compact width, text inputMode=decimal
    const tempRow = page.getByTestId('studio-temperature-row')
    await expect(tempRow).toBeVisible()
    const tempInput = tempRow.locator('input[id^="prompt-temp-"]')
    await expect(tempInput).toHaveAttribute('type', 'text')
    await expect(tempInput).toHaveAttribute('inputmode', 'decimal')
    const tempBox = (await tempInput.boundingBox())!
    expect(tempBox.width).toBeLessThan(120)

    // 4. SettingsSaveBar is hidden when clean (no disabled Save button in prompt toolbar)
    await expect(page.getByTestId('settings-save-bar')).toHaveCount(0)

    // 5. Editing temperature reveals 52px SettingsSaveBar; Save persists and hides bar
    await tempInput.fill('0.7')
    const saveBar = page.getByTestId('settings-save-bar')
    await expect(saveBar).toBeVisible()
    const barBox = (await saveBar.boundingBox())!
    expect(Math.round(barBox.height)).toBe(52)

    await saveBar.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(saveBar).toHaveCount(0)

    // 6. Expand editor opens dedicated wide drawer with ?prompt=editor, survives reload, Esc closes
    await page.getByRole('button', { name: 'Expand editor' }).click()
    await expect(page).toHaveURL(/[?&]prompt=editor/)
    await expect(page.getByTestId('prompt-editor-drawer')).toBeVisible()
    await expect(page.getByTestId('prompt-editor-drawer').locator('.cm-gutters')).toHaveCount(0)

    await page.reload()
    await expect(page.getByTestId('prompt-editor-drawer')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('prompt-editor-drawer')).toHaveCount(0)
    await expect(page).not.toHaveURL(/[?&]prompt=editor/)
  })

  test('390 mobile has no horizontal overflow and >=44px Advanced summary tap target', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/agent/42/agent')
    await expect(page.getByTestId('studio-temperature-row')).toBeVisible()

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    expect(overflow).toBeLessThanOrEqual(1)

    const summary = page.locator('details summary').first()
    const sBox = (await summary.boundingBox())!
    expect(sBox.height).toBeGreaterThanOrEqual(44)
  })
})
