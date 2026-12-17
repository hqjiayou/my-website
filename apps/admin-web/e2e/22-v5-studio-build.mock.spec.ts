import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

test.describe('Phase 3 Build tab V5 document editor & capability linkage', () => {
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

  test('LobeHub capability chips, prompt-tool unbound warning, and single-drawer view switching', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')

    // 1. LobeHub capability chips show bound names directly on Build
    await expect(page.getByTestId('studio-cap-tools-chips')).toContainText('MCP inherit')
    await expect(page.getByTestId('studio-cap-knowledge-chips')).toBeVisible()
    const kbChipsText = await page.getByTestId('studio-cap-knowledge-chips').innerText()
    expect(kbChipsText.trim().length).toBeGreaterThan(0)

    // 2. Prompt-tool linkage strip shows bound capabilities and flags unbound skill mentions
    const strip = page.getByTestId('studio-prompt-tools-strip')
    await expect(strip).toBeVisible()
    await expect(page.getByTestId('studio-prompt-unbound-warning')).toHaveCount(0)

    const editor = page.locator('.cm-content').first()
    await editor.click()
    await page.keyboard.type(' Please use orchestration and @billing-helper.')
    const warning = page.getByTestId('studio-prompt-unbound-warning')
    await expect(warning).toBeVisible()
    await expect(warning).toContainText('orchestration')
    await expect(warning).toContainText('billing-helper')

    // Clicking "Bind now" opens tools drawer directly (single dialog, no stacking)
    await warning.getByRole('button', { name: 'Bind now' }).click()
    await expect(page).toHaveURL(/[?&]cap=tools/)
    await expect(page.getByRole('dialog')).toHaveCount(1)

    // 3. Single-drawer view switching inside the same drawer
    const switcher = page.getByTestId('studio-cap-switcher')
    await expect(switcher).toBeVisible()
    await switcher.getByRole('tab', { name: 'Knowledge' }).click()
    await expect(page).toHaveURL(/[?&]cap=knowledge/)
    await expect(page.getByRole('dialog')).toHaveCount(1)

    await switcher.getByRole('tab', { name: 'Tools / Skills / MCP' }).click()
    await expect(page).toHaveURL(/[?&]cap=tools/)
    await expect(page.getByRole('dialog')).toHaveCount(1)

    // 4. Tools drawer: empty skills explanation + CTA, single SettingsSaveBar on edit, localized StatusTag
    const panel = page.getByTestId('studio-capability-panel')
    await expect(panel.getByTestId('studio-skills-empty')).toBeVisible()
    await expect(panel.getByTestId('settings-save-bar')).toHaveCount(0)
    await expect(panel.getByText('Ready').first()).toBeVisible()

    // Change MCP mode -> single SettingsSaveBar appears inside tools drawer
    const radios = panel.locator('input[type="radio"]')
    const radioCount = await radios.count()
    for (let i = 0; i < radioCount; i++) {
      if (!(await radios.nth(i).isChecked())) {
        await radios.nth(i).check({ force: true })
        break
      }
    }
    await expect(panel.getByTestId('settings-save-bar')).toHaveCount(1)
    await panel.getByTestId('settings-save-bar').getByRole('button', { name: 'Discard' }).click()
    await expect(panel.getByTestId('settings-save-bar')).toHaveCount(0)
  })

  test('tools drawer shows shared ErrorState when MCP selection endpoint returns 502', async ({ page }) => {
    await loginWithMocks(page)
    await page.route('**/mcp-selection', (route) =>
      route.fulfill({
        status: 502,
        contentType: 'application/json',
        body: JSON.stringify({ code: 502, message: 'Bad Gateway' }),
      }),
    )
    await page.goto('/agent/42/agent?cap=tools')
    const panel = page.getByTestId('studio-capability-panel')
    await expect(panel.getByRole('alert').first()).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Retry' }).first()).toBeVisible()
  })


  test('ModelPicker capsule shows provider icon, supports searchable keyboard popover, and CapabilityChips cover all rows', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')

    // 1. ModelPicker capsule shows inferred OpenAI provider icon for openai:gpt-test
    const keyCapsule = page.getByTestId('model-capsule-key')
    await expect(keyCapsule).toBeVisible()
    await expect(keyCapsule.locator('[data-provider="openai"]')).toBeVisible()

    // 2. ModelPicker popover opens, filters by query, supports ArrowDown & Escape, and opens models drawer
    const trigger = page.getByTestId('studio-model-picker-trigger')
    await expect(trigger).toBeVisible()
    await trigger.click()
    const popover = page.getByTestId('studio-model-picker-popover')
    await expect(popover).toBeVisible()
    await expect(popover.getByRole('listbox')).toBeVisible()
    await popover.getByRole('textbox').fill('Mock')
    await expect(popover.getByRole('option').first()).toContainText('Mock Model')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)

    await trigger.click()
    await page.getByTestId('studio-model-picker-popover').getByRole('button', { name: /Manage model chain/ }).click()
    await expect(page).toHaveURL(/[?&]cap=models/)
    await page.keyboard.press('Escape')

    // 3. Consistent CapabilityChips across Tools, Knowledge (+ files), and Memory
    await expect(page.getByTestId('studio-cap-tools-chips')).toBeVisible()
    await expect(page.getByTestId('studio-cap-knowledge-chips')).toBeVisible()
    await expect(page.getByTestId('studio-cap-memory-chips')).toContainText('On')

    // 4. ResourcePickerDrawer opens cleanly from Tools drawer empty CTA with search input & no native controls
    await page.goto('/agent/42/agent?cap=tools')
    await page.getByTestId('studio-skills-empty').getByRole('button', { name: 'Choose from catalog' }).click()
    const picker = page.getByRole('dialog', { name: 'Select agent default skills' })
    await expect(picker).toBeVisible()
    await picker.getByRole('textbox').fill('orchestration')
    await expect(picker.getByRole('checkbox', { name: 'orchestration' })).toBeVisible()
  })


  test('regex metacharacter skill IDs do not crash and invalid temperature disables Save button', async ({ page }) => {
    await loginWithMocks(page)
    await page.route('**/admin/ai/skills', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            skills: [
              { id: 'web.search', version: '1.0', description: 'Search web' },
              { id: 'ops+run(v2)', version: '2.0', description: 'Ops runner' },
            ],
          },
        }),
      }),
    )
    await page.goto('/agent/42/agent')
    const editor = page.locator('.cm-content').first()
    await expect(editor).toBeVisible()
    await editor.click()
    await page.keyboard.type(' Call web.search and ops+run(v2) when needed.')
    const warning = page.getByTestId('studio-prompt-unbound-warning')
    await expect(warning).toBeVisible()
    await expect(warning).toContainText('web.search')
    await expect(warning).toContainText('ops+run(v2)')

    // Invalid temperature keeps SettingsSaveBar visible (for Discard) while disabling primary Save
    const tempInput = page.getByTestId('studio-temperature-row').locator('input[id^="prompt-temp-"]')
    await tempInput.fill('9')
    await expect(page.getByTestId('studio-temperature-row').getByRole('alert')).toBeVisible()
    const saveBar = page.getByTestId('settings-save-bar')
    await expect(saveBar).toBeVisible()
    await expect(saveBar.getByTestId('settings-save')).toBeDisabled()
  })

  test('switching capability drawer tabs while dirty prompts before discarding edits', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent?cap=tools')
    const panel = page.getByTestId('studio-capability-panel')
    await expect(panel).toBeVisible()

    // Make MCP mode dirty
    const radios = panel.locator('input[type="radio"]')
    const n = await radios.count()
    for (let i = 0; i < n; i++) {
      if (!(await radios.nth(i).isChecked())) {
        await radios.nth(i).check({ force: true })
        break
      }
    }
    await expect(panel.getByTestId('settings-save-bar')).toBeVisible()

    // Click Knowledge tab -> dirty confirm dialog appears
    const switcher = page.getByTestId('studio-cap-switcher')
    await switcher.getByRole('tab', { name: 'Knowledge' }).click()
    const confirmDialog = page.getByRole('dialog', { name: 'Unsaved changes' })
    await expect(confirmDialog).toBeVisible()

    // Cancel -> stays on tools with unsaved bar intact
    await confirmDialog.getByRole('button', { name: 'Keep editing' }).click()
    await expect(page).toHaveURL(/[?&]cap=tools/)
    await expect(panel.getByTestId('settings-save-bar')).toBeVisible()

    // Confirm -> switches to knowledge
    await switcher.getByRole('tab', { name: 'Knowledge' }).click()
    await page.getByRole('dialog', { name: 'Unsaved changes' }).getByRole('button', { name: 'Discard and leave' }).click()
    await expect(page).toHaveURL(/[?&]cap=knowledge/)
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
