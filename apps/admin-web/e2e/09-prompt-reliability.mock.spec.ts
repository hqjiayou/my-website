import { expect, test, type Page } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * Prompt 工作台可靠性（CodeMirror + React）：保存中继续编辑、失败恢复、
 * 模板套用、写操作互斥、超长中段插入、主题切换保文档。
 *
 * 运行：npx playwright test -c playwright.mock.config.ts e2e/09-prompt-reliability.mock.spec.ts
 * 需先 `npm run build`（preview 提供静态资源）。
 */

async function openPromptWorkspace(page: Page) {
  await page.goto('/agent/42/agent/config/prompt')
  await expect(page.getByRole('heading', { name: /System Prompt|系统提示/i })).toBeVisible()
  const promptBox = page.locator('.cm-content').first()
  await expect(promptBox).toBeVisible()
  return promptBox
}

async function replacePromptText(page: Page, promptBox: ReturnType<Page['locator']>, text: string) {
  await promptBox.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(text)
}

test.describe('Prompt reliability (mock API)', () => {
  test('continue editing during slow save keeps draft B after success', async ({ page }) => {
    await loginWithMocks(page, { promptWriteDelayMs: 1200 })
    const promptBox = await openPromptWorkspace(page)

    await replacePromptText(page, promptBox, 'Save snapshot A')
    await expect(page.getByRole('button', { name: 'Discard changes' })).toBeVisible()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible()

    // 保存中编辑器仍可改；Apply 写操作互斥禁用。
    await expect(page.getByRole('button', { name: 'Apply' })).toBeDisabled()
    await promptBox.click()
    await page.keyboard.press('End')
    await page.keyboard.type(' → continued as B')
    await expect(promptBox).toContainText('Save snapshot A → continued as B')

    await expect(page.getByRole('button', { name: 'Saving…' })).toBeHidden({ timeout: 10_000 })
    await expect(page.getByText('Prompt settings saved')).toBeVisible()
    // 服务端已是 A，但草稿 B 保留 → 仍 dirty；写锁已释放。
    await expect(page.getByRole('button', { name: 'Discard changes' })).toBeVisible()
    await expect(promptBox).toContainText('Save snapshot A → continued as B')
    {
      // V4/Linear 自定义下拉（替代原生 select）：点开后选 listbox 里的选项
      await page.getByLabel('Template', { exact: true }).click()
      await page.getByRole('listbox').getByRole('option', { name: 'Support template', exact: true }).click()
    }
    await expect(page.getByRole('button', { name: 'Apply' })).toBeEnabled()
  })

  test('save failure keeps draft and allows retry', async ({ page }) => {
    await loginWithMocks(page, { promptPutFailOnce: true })
    const promptBox = await openPromptWorkspace(page)

    await replacePromptText(page, promptBox, 'Will fail once then succeed')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('mock: prompt save failed')).toBeVisible()
    await expect(promptBox).toContainText('Will fail once then succeed')
    await expect(page.getByRole('button', { name: 'Discard changes' })).toBeVisible()

    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Prompt settings saved')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Discard changes' })).toBeHidden()
    await expect(promptBox).toContainText('Will fail once then succeed')
  })

  test('load template replaces editor and blocks concurrent save', async ({ page }) => {
    await loginWithMocks(page, { promptWriteDelayMs: 1000 })
    const promptBox = await openPromptWorkspace(page)

    await replacePromptText(page, promptBox, 'Local draft before template')
    {
      // V4/Linear 自定义下拉（替代原生 select）：点开后选 listbox 里的选项
      await page.getByLabel('Template', { exact: true }).click()
      await page.getByRole('listbox').getByRole('option', { name: 'Support template', exact: true }).click()
    }
    await page.getByRole('button', { name: 'Apply' }).click()
    const confirm = page.getByRole('dialog').filter({ hasText: 'Apply template' })
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button', { name: 'Overwrite' }).click()

    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
    await expect(promptBox).toHaveAttribute('contenteditable', 'false')

    await expect(page.getByText('Template applied (local copy updated)')).toBeVisible({
      timeout: 10_000,
    })
    await expect(promptBox).toContainText('Copied from template.')
    await expect(promptBox).not.toContainText('Local draft before template')
    await expect(page.getByRole('button', { name: 'Discard changes' })).toBeHidden()
    await expect(promptBox).toHaveAttribute('contenteditable', 'true')
  })

  test('mid-document long paste truncates insert without slicing document tail', async ({ page }) => {
    await loginWithMocks(page)
    const promptBox = await openPromptWorkspace(page)

    await replacePromptText(page, promptBox, 'HEAD--TAIL')
    // 光标移到 HEAD|TAIL 之间（选中 "--" 再删后粘贴更稳：定位到中间）。
    await promptBox.click()
    await page.keyboard.press('Home')
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('ArrowRight')
    }
    // 文档 "HEAD--TAIL"：从索引 4 起是 "--TAIL"；先删 "--" 再插入超长串。
    await page.keyboard.press('Delete')
    await page.keyboard.press('Delete')
    // insertText 走同一套 transactionFilter（非剪贴板权限依赖）。
    await page.keyboard.insertText('X'.repeat(8100))

    await expect(promptBox).toContainText('HEAD')
    await expect(promptBox).toContainText('TAIL')
    const charStatus = page.getByRole('status').filter({ hasText: /\/ 8000/ })
    await expect(charStatus).toContainText('8000 / 8000')
    const body = (await promptBox.innerText()).replace(/\n/g, '')
    expect(body.startsWith('HEAD')).toBeTruthy()
    expect(body.endsWith('TAIL')).toBeTruthy()
    expect(body.length).toBe(8000)
  })

  test('theme switch keeps CodeMirror document', async ({ page }) => {
    await loginWithMocks(page)
    const promptBox = await openPromptWorkspace(page)

    await replacePromptText(page, promptBox, 'Keep me across theme switch')
    // Agent Studio 全屏隐藏全局顶栏（含外观入口）；themeMode 默认 system，用系统配色切换触发同一条 SystemThemeSync 路径。
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(page.locator('html')).toHaveClass(/dark/)

    await expect(promptBox).toContainText('Keep me across theme switch')
    await expect(page.getByRole('button', { name: 'Discard changes' })).toBeVisible()
  })
})

test.describe('FE-4d: FormDialog unsaved draft guard', () => {
  test('pristine dialog closes directly; dirty dialog asks before Esc / overlay discard', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/ai/prompt-templates')

    const editor = page.getByRole('dialog', { name: 'New prompt template' })
    const confirm = page.getByRole('dialog', { name: 'Unsaved changes' })

    // 未改动：Esc 直接关闭，不弹确认。
    await page.getByRole('button', { name: 'New template' }).first().click()
    await expect(editor).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    await expect(confirm).toHaveCount(0)

    // 改动后 Esc：弹确认，"继续编辑"保留草稿。
    await page.getByRole('button', { name: 'New template' }).first().click()
    await editor.getByLabel('Name').fill('draft name')
    await page.keyboard.press('Escape')
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button', { name: 'Keep editing' }).click()
    await expect(confirm).toHaveCount(0)
    await expect(editor.getByLabel('Name')).toHaveValue('draft name')

    // 改回原值即不再 dirty：Esc 直接关。
    await editor.getByLabel('Name').fill('')
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    await expect(confirm).toHaveCount(0)

    // 点遮罩（抽屉左侧空白）：确认后"放弃并离开"关闭。
    await page.getByRole('button', { name: 'New template' }).first().click()
    await editor.getByLabel('Name').fill('another draft')
    await page.mouse.click(40, 300)
    await expect(confirm).toBeVisible()
    await confirm.getByRole('button', { name: 'Discard and leave' }).click()
    await expect(confirm).toHaveCount(0)
    await expect(editor).toHaveCount(0)
  })
})

test.describe('Prompt V4 search bar (mock API)', () => {
  test('find button opens the V4 search bar; count, toggles, replace row, Esc', async ({ page }, testInfo) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent')
    const promptBox = page.locator('.cm-content').first()
    await expect(promptBox).toBeVisible()
    await promptBox.click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('\nHelpful helper helps.')

    await page.getByRole('button', { name: /^Find$|^查找$|^検索$/ }).first().click()
    const bar = page.getByTestId('prompt-search-bar')
    await expect(bar).toBeVisible()
    // 默认的 CodeMirror 面板不再出现
    await expect(page.locator('.cm-search')).toHaveCount(0)
    const input = bar.locator('input[main-field]')
    await expect(input).toBeFocused()

    await input.fill('help')
    const count = bar.locator('.cm-v4-search-count')
    await expect(count).toHaveText(/^1\/\d+$/)
    const total = Number((await count.textContent())!.split('/')[1])
    expect(total).toBeGreaterThan(1)
    await page.keyboard.press('Enter')
    await expect(count).toHaveText(`2/${total}`)
    await page.keyboard.press('Shift+Enter')
    await expect(count).toHaveText(`1/${total}`)

    const matchCase = bar.locator('[data-option=caseSensitive]')
    await matchCase.click()
    await expect(matchCase).toHaveAttribute('aria-pressed', 'true')

    await expect(bar.locator('.cm-v4-search-replace')).toBeHidden()
    await bar.locator('button.cm-v4-search-expand').click()
    await expect(bar.locator('.cm-v4-search-replace')).toBeVisible()
    await expect(bar.getByRole('button', { name: /^(Replace all|全部替换|すべて置換)$/ })).toBeVisible()

    await input.fill('no-such-text-xyz')
    await expect(count).toHaveText(/No results|无结果|結果なし/)

    await input.fill('help')
    await testInfo.attach('prompt-search-bar', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })

    await input.focus()
    await page.keyboard.press('Escape')
    await expect(bar).toHaveCount(0)
    await expect(promptBox).toBeFocused()

    await page.keyboard.press('ControlOrMeta+f')
    await expect(bar).toBeVisible()
  })
})
