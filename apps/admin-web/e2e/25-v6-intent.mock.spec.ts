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

  test('IME composing Enter does not execute intent', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('Demo Agent temperature 0.3')
    await expect(page.locator('[data-intent-card="temperature"]')).toBeVisible()
    // 組字中 Enter（isComposing）只選詞，不執行（自查 P1-5）
    await input.evaluate((el) => {
      el.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
      )
    })
    await expect(page.getByText(/Executed/)).toHaveCount(0)
    await expect(page.getByTestId('command-menu')).toBeVisible()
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
    for (const q of ['不要发布 Demo Agent', '别批准 Weather API 经验', 'do not publish Demo Agent', 'never approve lesson', '不发布 Demo Agent', '先不发布 Demo Agent', '不用发布 Demo Agent', '暂不发布 Demo Agent', 'Demo Agent 公開しない', 'Demo Agent 公開しないで']) {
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
    // 等默認焦點真落到「取消」再按第二次 Enter（焦點是定時器，搶跑會把 Enter 送回命令框重觸發）
    await expect(
      page.getByTestId('confirm-dialog').getByRole('button', { name: /Cancel|取消|キャンセル/ }),
    ).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    expect(approvePosts).toBe(0)
    await expect(page.getByText(/Executed/)).toHaveCount(0)
  })

  // 多意圖拒絕拆分，不只執行第一個。
  test('multi-action commands are refused, nothing executes', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    for (const q of ['暂停 Demo Agent 并发布 Demo Agent', 'pause Demo Agent and publish Demo Agent', 'Demo Agent temperature 0.3 同时发布', '暫停 Demo Agent 發布 Demo Agent']) {
      await input.fill(q)
      await expect(page.locator('[data-intent-multi]')).toBeVisible()
      await expect(page.locator('[data-intent-card]')).toHaveCount(0)
    }
    await input.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    await expect(page.getByText(/Executed/)).toHaveCount(0)
  })

  // Cmd-K 發布與頂欄同口徑：該 Agent 有未保存修改時攔截，不開確認框、不發請求。
  test('publish intent is blocked while the agent has unsaved edits', async ({ page }) => {
    let publishPosts = 0
    await loginWithMocks(page)
    await page.route(/\/ai\/published-revisions$/, async (route) => {
      if (route.request().method() === 'POST') publishPosts += 1
      await route.fallback()
    })
    await page.goto('/agent/42/agent')
    const promptBox = page.locator('.cm-content').first()
    await expect(promptBox).toBeVisible()
    await promptBox.click()
    await page.keyboard.type(' dirty edit')
    await expect(page.getByText('Draft · unsaved')).toBeVisible()
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('publish Demo Agent')
    await expect(page.locator('[data-intent-card="publish"]')).toBeVisible()
    await input.press('Enter')
    await expect(page.locator('[data-intent-card="publish"]')).toContainText('unsaved edits')
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    expect(publishPosts).toBe(0)
  })

  // 確認框打開時凍結前置條件：確認期間 live 變了也只用凍結值，409 不重試。
  test('publish intent uses frozen precondition from confirm open', async ({ page }) => {
    let liveRevisionNo: number | null = null
    let publishPosts = 0
    let publishBody: unknown = null
    await loginWithMocks(page)
    await page.route(/\/ai\/working-copy-snapshot$/, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: { contentHash: 'h', liveContentHash: null, liveRevisionNo, unpublishedChanges: true, snapshot: {} },
        }),
      })
    })
    await page.route(/\/ai\/published-revisions$/, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      publishPosts += 1
      publishBody = route.request().postDataJSON()
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ code: 1005, message: 'common.error.conflict', data: { currentLiveRevisionNo: 5 } }),
      })
    })
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('publish Demo Agent')
    await expect(page.locator('[data-intent-card="publish"]')).toContainText('never published')
    await input.press('Enter')
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    liveRevisionNo = 5
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Execute' }).click()
    await expect(page.locator('[data-intent-card="publish"]')).toContainText('changed elsewhere (now r5)')
    expect(publishBody).toEqual({ expectedLiveRevisionNo: 0 })
    expect(publishPosts).toBe(1)
  })

  // 批准不可假撤銷：無 Undo 入口，明示不可回待審。
  test('approve intent offers no fake undo', async ({ page }) => {
    await loginWithMocks(page)
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('approve Weather API rate limit lesson')
    await expect(page.locator('[data-intent-card="lesson"]')).toBeVisible()
    await input.press('Enter')
    await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Execute' }).click()
    await expect(page.getByText(/approval cannot be undone back to pending/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  })

  // Temperature undo 只回溫度：期間 prompt 被改，undo 不整表回寫覆蓋。
  test('temperature undo merges current prompt instead of overwriting it', async ({ page }) => {
    const putBodies: Array<Record<string, unknown>> = []
    let promptChangedElsewhere = false
    await loginWithMocks(page)
    await page.route(/\/ai\/prompt$/, async (route) => {
      if (route.request().method() === 'PUT') {
        putBodies.push(route.request().postDataJSON() as Record<string, unknown>)
        return route.fallback()
      }
      if (promptChangedElsewhere && route.request().method() === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            message: 'ok',
            data: { agentId: 42, systemPrompt: 'changed elsewhere', temperature: 0.3, defaultSkillIds: ['weather'] },
          }),
        })
      }
      return route.fallback()
    })
    await page.getByTestId('command-menu-trigger').click()
    const input = page.getByTestId('command-menu').getByRole('combobox')
    await input.fill('Demo Agent temperature 0.3')
    await expect(page.locator('[data-intent-card="temperature"]')).toContainText('0.2 → 0.3')
    await input.press('Enter')
    await expect(page.getByText(/Executed/)).toBeVisible()
    promptChangedElsewhere = true
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByText('Undone')).toBeVisible()
    const undoBody = putBodies[putBodies.length - 1]
    expect(undoBody.systemPrompt).toBe('changed elsewhere')
    expect(undoBody.temperature).toBe(0.2)
    expect(undoBody.defaultSkillIds).toEqual(['weather'])
  })

  // 頂欄發布：workingCopy 載入失敗時禁用並明示，不省略前置條件。
  test('header publish disabled when working copy fails to load', async ({ page }) => {
    await loginWithMocks(page)
    await page.route(/\/ai\/working-copy-snapshot$/, async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ code: 50001, message: 'mock: snapshot failed', data: null }),
      })
    })
    await page.goto('/agent/42/agent')
    const publish = page.getByTestId('studio-publish')
    await expect(publish).toBeDisabled()
    await expect(publish).toHaveAttribute('title', /Could not load the live revision/)
  })
})
