import { expect, test, type Page } from '@playwright/test'

import { loginWithMocks } from './mockApi'


/** 注入 P0 失敗 + 預設 P1 經驗 + P2 評測不可比，湊齊 master-detail 三類事項。 */
async function injectMixedQueue(page: Page) {
  const now = new Date().toISOString()
  await page.route('**/admin/inbox/attention', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        message: 'ok',
        data: {
          facts: [
            { agentId: 42, agentName: 'Demo Agent', status: 'ACTIVE', conversations24h: 1, failedTurns24h: 1, lastFailedAt: now, pendingLessons: 1, lastActiveAt: now, liveRevisionNo: 1 },
          ],
          failedRuns: [
            { agentId: 42, agentName: 'Demo Agent', conversationId: 201, failedTurns: 1, lastFailedAt: now, lastFailedMessageId: 9001 },
          ],
          fetchedAt: now,
        },
      }),
    })
  })
  await page.route('**/admin/ai/experience-lessons/7', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        message: 'ok',
        data: {
          id: 7,
          title: 'Weather API rate limit: retry with backoff',
          symptom: 'weather.query returns 429 during bursts.',
          lesson: 'Wait for the retry window, then retry weather.query once before failing the turn.',
          evidence: 'Source conversation showed a successful retry after backoff.',
          sourceAgentId: 42,
          sourceConversationId: 4790,
          sourceMessageId: 8801,
          status: 'PENDING',
          lessonNo: null,
          createdAt: '2026-11-09T07:00:00Z',
          updatedAt: null,
          reviewedAt: null,
        },
      }),
    })
  })
  await page.route('**/admin/ai/harness-lab/reports', async (route) => {
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        code: 0,
        message: 'ok',
        data: {
          truncated: false,
          reports: [
            { name: 'eval-new.json', kind: 'eval', generatedAt: '2026-11-10T08:00:00Z', model: 'gpt-4.1-mini', headline: { passed: 0.6, refusal_correct: 1, count: 50 } },
            { name: 'eval-old.json', kind: 'eval', generatedAt: '2026-11-02T08:00:00Z', model: 'gpt-4.1-mini', headline: { passed: 0.76, refusal_correct: 1, count: 50 } },
          ],
        },
      }),
    })
  })
}

/**
 * V6 值班台 S1：收件箱 v0 + 自述 v0 + 落点 + 身份样张。
 * mock 种子：经验待审 1 条（agent 42）；失败运行/评测退化用 route 覆写注入。
 */
test.describe('V6 duty desk inbox', () => {
  test('landing defaults to inbox; experience card approves via keyboard; badge clears', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/')
    await expect(page).toHaveURL(/\/inbox$/)

    const card = page.locator('[data-attention-card="experience"]')
    await expect(card).toBeVisible()
    await expect(page.locator('[data-inbox-badge]')).toHaveText('1')

    // 键盘流：A 批准选中卡
    await card.click()
    await page.keyboard.press('a')
    await expect(card).toHaveCount(0)
    // 批准不可撤銷：明示且無假 Undo（自查 P1-6）
    await expect(page.getByText(/cannot be undone/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
    await expect(page.locator('[data-inbox-badge]')).toHaveCount(0)

    // 空态不是空白：自述区在场
    await expect(page.locator('[data-self-report="42"]')).toBeVisible()
  })

  test('failed run becomes P0 card; X dismisses with undo', async ({ page }) => {
    await loginWithMocks(page)
    const now = new Date().toISOString()
    // G1 后端聚合注入失败运行（前端扇出已降为降级路径）
    await page.route('**/admin/inbox/attention', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            facts: [
              { agentId: 42, agentName: 'Demo Agent', status: 'ACTIVE', conversations24h: 1, failedTurns24h: 1, lastFailedAt: now, pendingLessons: 1 },
              { agentId: 43, agentName: 'Other Agent', status: 'ACTIVE', conversations24h: 0, failedTurns24h: 0, lastFailedAt: null, pendingLessons: 0 },
            ],
            failedRuns: [
              { agentId: 42, agentName: 'Demo Agent', conversationId: 201, failedTurns: 1, lastFailedAt: now },
            ],
            fetchedAt: now,
          },
        }),
      })
    })
    await page.goto('/inbox')
    const card = page.locator('[data-attention-card="failed-run"]')
    await expect(card).toBeVisible()
    await expect(card).toHaveAttribute('data-severity', 'P0')
    // P0 在 P1 之前
    await expect(page.locator('[data-attention-card]').first()).toHaveAttribute(
      'data-attention-card',
      'failed-run',
    )

    await card.click()
    await page.keyboard.press('x')
    await expect(card).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(card).toBeVisible()
  })

  test('eval delta without fingerprint is incomparable P2, not regression, no badge', async ({ page }) => {
    await loginWithMocks(page)
    await page.route('**/admin/ai/harness-lab/reports', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            truncated: false,
            reports: [
              {
                name: 'eval-new.json',
                kind: 'eval',
                generatedAt: '2026-11-10T08:00:00Z',
                model: 'gpt-4.1-mini',
                headline: { passed: 0.6, refusal_correct: 0.9, count: 50 },
              },
              {
                name: 'eval-old.json',
                kind: 'eval',
                generatedAt: '2026-11-02T08:00:00Z',
                model: 'gpt-4.1-mini',
                headline: { passed: 0.76, refusal_correct: 0.9, count: 50 },
              },
            ],
          },
        }),
      })
    })
    await page.goto('/inbox')
    const card = page.locator('[data-attention-card="eval-regression"]')
    await expect(card).toBeVisible()
    await expect(card).toHaveAttribute('data-severity', 'P2')
    // 報告無數據集/規則指紋：只標不可比/需人工看，不報差值退化
    await card.click()
    await expect(card).toContainText('not comparable')
    await expect(card).not.toContainText('Eval regression:')
    await expect(page.getByTestId('inbox-evidence')).toContainText('manual review')
    // 徽标只计 P0+P1：经验卡 1 条，P2 不入徽标
    await expect(page.locator('[data-inbox-badge]')).toHaveText('1')
  })

  test('eval delta with matching fingerprint is comparable regression', async ({ page }) => {
    await loginWithMocks(page)
    await page.route('**/admin/ai/harness-lab/reports', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            truncated: false,
            reports: [
              {
                name: 'eval-new.json',
                kind: 'eval',
                generatedAt: '2026-11-10T08:00:00Z',
                model: 'gpt-4.1-mini',
                headline: { passed: 0.6, refusal_correct: 0.9, count: 50 },
                datasetFingerprint: 'fp-same',
                ruleVersion: 'passRule-same',
              },
              {
                name: 'eval-old.json',
                kind: 'eval',
                generatedAt: '2026-11-02T08:00:00Z',
                model: 'gpt-4.1-mini',
                headline: { passed: 0.76, refusal_correct: 0.9, count: 50 },
                datasetFingerprint: 'fp-same',
                ruleVersion: 'passRule-same',
              },
            ],
          },
        }),
      })
    })
    await page.goto('/inbox')
    const card = page.locator('[data-attention-card="eval-regression"]')
    await expect(card).toBeVisible()
    await card.click()
    await expect(card).toContainText('Eval regression:')
    await expect(card).not.toContainText('not comparable')
  })

  test('agent list carries spine, pulse and self-report line', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent')
    await expect(page.locator('[data-agent-spine]').first()).toBeVisible()
    await expect(page.locator('[data-agent-pulse]').first()).toBeVisible()
    // awaiting 不呼吸：無 pulse-ring 動畫元素（自查 P1-8）
    await expect(page.locator('.agent-pulse-ring, .agent-pulse-ring-fast')).toHaveCount(0)
    await expect(page.getByText(/lessons pending/).first()).toBeVisible()
  })

  test('dismissed failure event stays dismissed; new failure in same conversation re-enters queue', async ({ page }) => {
    await loginWithMocks(page)
    let messageId = 9001
    await page.route('**/admin/inbox/attention', async (route) => {
      const now = new Date().toISOString()
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            facts: [
              { agentId: 42, agentName: 'Demo Agent', status: 'ACTIVE', conversations24h: 1, failedTurns24h: 1, lastFailedAt: now, pendingLessons: 0 },
            ],
            failedRuns: [
              { agentId: 42, agentName: 'Demo Agent', conversationId: 201, failedTurns: 1, lastFailedAt: now, lastFailedMessageId: messageId },
            ],
            fetchedAt: now,
          },
        }),
      })
    })
    await page.goto('/inbox')
    const card = page.locator('[data-attention-card="failed-run"]')
    await expect(card).toBeVisible()
    await card.click()
    await page.keyboard.press('x')
    await expect(card).toHaveCount(0)

    // 同一事件重載仍被壓住
    await page.reload()
    await expect(page.locator('[data-attention-card="failed-run"]')).toHaveCount(0)

    // 同會話新失敗（新消息 id）重新入隊
    messageId = 9002
    await page.reload()
    await expect(page.locator('[data-attention-card="failed-run"]')).toBeVisible()
  })

  test('failed run card deep-links to conversation trace at failed message', async ({ page }) => {
    await loginWithMocks(page)
    const now = new Date().toISOString()
    await page.route('**/admin/inbox/attention', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            facts: [
              { agentId: 42, agentName: 'Demo Agent', status: 'ACTIVE', conversations24h: 1, failedTurns24h: 1, lastFailedAt: now, pendingLessons: 0 },
            ],
            failedRuns: [
              { agentId: 42, agentName: 'Demo Agent', conversationId: 201, failedTurns: 1, lastFailedAt: now, lastFailedMessageId: 9001 },
            ],
            fetchedAt: now,
          },
        }),
      })
    })
    await page.goto('/inbox')
    await page.getByRole('button', { name: 'View run' }).click()
    await expect(page).toHaveURL(/\/agent\/42\/agent\/runs\?id=201&view=trace&messageId=9001$/)
  })

  test('disabled agent with 24h conversations reports disabled, pulse does not breathe', async ({ page }) => {
    await loginWithMocks(page)
    const now = new Date().toISOString()
    await page.route('**/admin/inbox/attention', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            facts: [
              { agentId: 42, agentName: 'Demo Agent', status: 'DISABLED', conversations24h: 5, failedTurns24h: 0, lastFailedAt: null, pendingLessons: 0, lastActiveAt: now, liveRevisionNo: 3 },
            ],
            failedRuns: [],
            fetchedAt: now,
          },
        }),
      })
    })
    await page.goto('/inbox')
    const row = page.locator('[data-self-report="42"]')
    await expect(row).toContainText('Disabled; last active')
    await expect(row.locator('[data-agent-pulse]')).toHaveAttribute('data-agent-pulse', 'idle')
    await expect(row.locator('[data-agent-spine]')).toHaveAttribute('data-agent-spine', 'disabled')
  })

  test('source failure shows unknown self-report, never idle or all-clear', async ({ page }) => {
    await loginWithMocks(page)
    // 后端聚合与经验源都失败 -> 降级扇出且 experience 未知
    await page.route('**/admin/inbox/attention', async (route) => {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 500, message: 'boom', data: null }) })
    })
    await page.route('**/admin/ai/experience-lessons**', async (route) => {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 500, message: 'boom', data: null }) })
    })
    await page.goto('/inbox')
    await expect(page.getByText(/Status unknown/).first()).toBeVisible()
    await expect(page.getByText('No conversation activity in the last 24 hours.')).toHaveCount(0)
    // 部分失敗且無已載入事項：不得宣稱全部正常
    await expect(page.getByText('Cannot confirm whether anything needs attention')).toBeVisible()
    await expect(page.getByText('All clear', { exact: true })).toHaveCount(0)
  })

  test('stale fetchedAt shows as-of time from server', async ({ page }) => {
    await loginWithMocks(page)
    const stale = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    await page.route('**/admin/inbox/attention', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            facts: [
              { agentId: 42, agentName: 'Demo Agent', status: 'ACTIVE', conversations24h: 0, failedTurns24h: 0, lastFailedAt: null, pendingLessons: 0, lastActiveAt: null, liveRevisionNo: 3 },
            ],
            failedRuns: [],
            fetchedAt: stale,
          },
        }),
      })
    })
    await page.goto('/inbox')
    await expect(page.locator('[data-self-report="42"]')).toContainText('Data as of')
  })

  test('no agent:list: landing falls back, sidebar inbox hidden, /inbox forbidden (#299)', async ({ page }) => {
    let attentionHits = 0
    await page.route('**/admin/inbox/attention', async (route) => {
      attentionHits += 1
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ code: 0, message: 'ok', data: { facts: [], failedRuns: [], fetchedAt: new Date().toISOString() } }) })
    })
    await loginWithMocks(page, { permissions: ['admin:ai-model:read'] })
    await page.goto('/')
    await expect(page).toHaveURL(/\/ai\/settings$/)
    await expect(page.locator('[data-inbox-badge]')).toHaveCount(0)
    await page.goto('/inbox')
    await expect(page.getByText(/Access denied|无权限访问/)).toBeVisible()
    expect(attentionHits).toBe(0)
  })

  test('read-only inbox: experience approve/reject hidden without ai-model:update (#299)', async ({ page }) => {
    await loginWithMocks(page, {
      permissions: ['admin:agent:list', 'admin:ai-conversation:list', 'admin:ai-model:read'],
    })
    await page.goto('/inbox')
    const card = page.locator('[data-attention-card="experience"]')
    await expect(card).toBeVisible()
    const evidence = page.getByTestId('inbox-evidence')
    await expect(evidence).toHaveAttribute('data-evidence-kind', 'experience')
    await expect(evidence.getByRole('button', { name: /Approve|批准/ })).toHaveCount(0)
    await expect(evidence.getByRole('button', { name: /Reject|驳回|駁回/ })).toHaveCount(0)
    // 無 agent:update：忽略明示僅本地，且不發必 403 的處置寫入
    await expect(evidence.locator('[data-inbox-local-only]')).toBeVisible()
    let dispositionWrites = 0
    await page.route('**/admin/inbox/dispositions**', async (route) => {
      if (route.request().method() !== 'GET') dispositionWrites += 1
      await route.fallback()
    })
    await evidence.getByRole('button', { name: 'Dismiss locally' }).click()
    await expect(page.getByText('Dismissed locally only (not saved to the server)')).toBeVisible()
    expect(dispositionWrites).toBe(0)
  })
  test('master-detail: compact queue rows, filter counts, evidence switching, URL selection (#299 G3-B)', async ({ page }) => {
    await loginWithMocks(page)
    await injectMixedQueue(page)
    await page.goto('/inbox')

    const rows = page.locator('[data-attention-card]')
    await expect(rows).toHaveCount(3)
    for (let i = 0; i < 3; i += 1) {
      const box = await rows.nth(i).boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(56)
      expect(box?.height).toBeLessThanOrEqual(64)
    }
    const queueBox = await page.getByTestId('inbox-queue').boundingBox()
    const evidenceBox = await page.getByTestId('inbox-evidence').boundingBox()
    expect(evidenceBox?.x).toBeGreaterThan((queueBox?.x ?? 0) + (queueBox?.width ?? 0) - 1)

    await expect(page.getByRole('tab', { name: /All\s*3/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /Failed runs\s*1/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /Lessons\s*1/ })).toBeVisible()
    await expect(page.getByRole('tab', { name: /Eval regressions\s*1/ })).toBeVisible()

    const evidence = page.getByTestId('inbox-evidence')
    await expect(evidence).toHaveAttribute('data-evidence-kind', 'failed-run')
    await expect(evidence).toContainText('#201')
    await expect(evidence).toContainText('#9001')

    // J 下移並寫入 URL；Enter 聚焦證據；K 回上
    await rows.first().click()
    await page.keyboard.press('j')
    await expect(evidence).toHaveAttribute('data-evidence-kind', 'experience')
    await expect(evidence).toContainText('Wait for the retry window')
    await expect(page).toHaveURL(/[?&]item=experience%3A7(?:&|$)/)
    await expect(page.locator('[data-attention-card="experience"]')).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(evidence).toBeFocused()
    await page.keyboard.press('k')
    await expect(evidence).toHaveAttribute('data-evidence-kind', 'failed-run')

    // 篩選真過濾且計數不變
    await page.getByRole('tab', { name: /Lessons\s*1/ }).click()
    await expect(rows).toHaveCount(1)
    await expect(evidence).toHaveAttribute('data-evidence-kind', 'experience')
    await expect(page).toHaveURL(/[?&]kind=experience(?:&|$)/)
    await page.getByRole('tab', { name: /All\s*3/ }).click()
    await expect(rows).toHaveCount(3)

    // 評測證據是對照而非一句結論；重載後 URL 選中態恢復
    await page.locator('[data-attention-card="eval-regression"]').click()
    await expect(evidence).toHaveAttribute('data-evidence-kind', 'eval-regression')
    await expect(evidence).toContainText('76%')
    await expect(evidence).toContainText('60%')
    await expect(evidence).toContainText('not comparable')
    await expect(evidence).toContainText('do not treat the delta as regression')
    await page.reload()
    await expect(page.getByTestId('inbox-evidence')).toHaveAttribute('data-evidence-kind', 'eval-regression')
    await expect(page.locator('[data-attention-card="eval-regression"]')).toHaveAttribute('aria-selected', 'true')
  })

  test('filter with no items shows filtered empty state, not all-clear (#299 G3-B)', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/inbox')
    await page.getByRole('tab', { name: /Failed runs\s*0/ }).click()
    await expect(page.getByText('No items in this filter')).toBeVisible()
    await expect(page.getByText('All clear', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: /^All$/ }).click()
    await expect(page.locator('[data-attention-card="experience"]')).toBeVisible()
  })

  test('keyboard flow ignores input, IME composition and dialog targets (#299 G3-B)', async ({ page }) => {
    await loginWithMocks(page)
    await injectMixedQueue(page)
    await page.goto('/inbox')
    const evidence = page.getByTestId('inbox-evidence')
    await page.locator('[data-attention-card="failed-run"]').click()
    await expect(evidence).toHaveAttribute('data-evidence-kind', 'failed-run')

    await page.evaluate(() => {
      const input = document.createElement('input')
      input.id = 'inbox-keyboard-guard-input'
      document.body.append(input)
      input.focus()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }))
      input.remove()

      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      const button = document.createElement('button')
      button.textContent = 'guard'
      dialog.append(button)
      document.body.append(dialog)
      button.focus()
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }))
      dialog.remove()

      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'j', bubbles: true, isComposing: true }),
      )
    })
    await expect(evidence).toHaveAttribute('data-evidence-kind', 'failed-run')

    await page.locator('[data-attention-card="failed-run"]').click()
    await page.keyboard.press('j')
    await expect(evidence).toHaveAttribute('data-evidence-kind', 'experience')
  })

  test('390px: queue and evidence stack with 44px touch targets, no horizontal overflow (#299 G3-B)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await loginWithMocks(page)
    await injectMixedQueue(page)
    await page.goto('/inbox')

    const queueBox = await page.getByTestId('inbox-queue').boundingBox()
    const evidenceBox = await page.getByTestId('inbox-evidence').boundingBox()
    expect(queueBox).not.toBeNull()
    expect(evidenceBox).not.toBeNull()
    expect(evidenceBox!.y).toBeGreaterThanOrEqual(queueBox!.y + queueBox!.height - 1)

    const rowBox = await page.locator('[data-attention-card]').first().boundingBox()
    expect(rowBox?.height).toBeGreaterThanOrEqual(56)
    const tabBox = await page.getByRole('tab', { name: /All\s*3/ }).boundingBox()
    expect(tabBox?.height).toBeGreaterThanOrEqual(44)
    const actionBox = await page
      .getByTestId('inbox-evidence')
      .getByRole('button', { name: 'View run' })
      .boundingBox()
    expect(actionBox?.height).toBeGreaterThanOrEqual(44)

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1)
  })


  test('agent:list only: unknown sources, no fake all-clear or idle self-report', async ({ page }) => {
    const now = new Date().toISOString()
    await loginWithMocks(page, { permissions: ['admin:agent:list'] })
    await page.route('**/admin/inbox/attention', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            facts: [
              { agentId: 42, agentName: 'Demo Agent', status: 'ACTIVE', conversations24h: null, failedTurns24h: null, lastFailedAt: null, pendingLessons: null, lastActiveAt: null, liveRevisionNo: 1 },
            ],
            failedRuns: [],
            fetchedAt: now,
          },
        }),
      })
    })
    await page.goto('/inbox')
    await expect(page.locator('[data-inbox-unknown-sources]')).toBeVisible()
    await expect(page.getByText('Cannot confirm whether anything needs attention')).toBeVisible()
    await expect(page.getByText('All clear', { exact: true })).toHaveCount(0)
    await expect(page.locator('[data-self-report="42"]')).toContainText('Status unknown')
    await expect(page.getByText('No conversation activity in the last 24 hours.')).toHaveCount(0)
  })

  test('backend attention fails without conversation permission: source error recorded', async ({ page }) => {
    await loginWithMocks(page, { permissions: ['admin:agent:list'] })
    await page.route('**/admin/inbox/attention', async (route) => {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 500, message: 'boom', data: null }) })
    })
    await page.goto('/inbox')
    await expect(page.getByText(/Some sources failed to load \(attention\)/)).toBeVisible()
    await expect(page.getByText('Cannot confirm whether anything needs attention')).toBeVisible()
    await expect(page.getByText('All clear', { exact: true })).toHaveCount(0)
    await expect(page.locator('[data-self-report="42"]')).toContainText('Status unknown')
  })

  test('disposition sync failure does not toast global success', async ({ page }) => {
    await loginWithMocks(page)
    await injectMixedQueue(page)
    await page.route('**/admin/inbox/dispositions**', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fallback()
        return
      }
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 500, message: 'boom', data: null }) })
    })
    await page.goto('/inbox')
    const card = page.locator('[data-attention-card="failed-run"]')
    await card.click()
    await page.keyboard.press('x')
    await expect(
      page.getByText('Dismissed locally, but saving to the server failed — not persisted'),
    ).toBeVisible()
    await expect(page.getByText('Dismissed', { exact: true })).toHaveCount(0)
  })

  test('probe bench without agent:update is explicit read-only, no probe writes', async ({ page }) => {
    let probeWrites = 0
    await loginWithMocks(page, {
      permissions: ['admin:agent:list', 'admin:ai-prompt:read', 'admin:ai-conversation:list'],
    })
    await page.route(/\/admin\/agents\/42\/probes$/, async (route) => {
      if (route.request().method() !== 'GET') probeWrites += 1
      await route.fallback()
    })
    await page.goto('/agent/42/agent?view=playground&panel=probe')
    await expect(page.locator('[data-probe-bench]')).toBeVisible()
    await expect(page.locator('[data-probe-read-only]')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Manage', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: /Run probes/ })).toBeDisabled()
    await expect(page.locator('[data-probe-bar]').getByRole('button', { name: 'Publish' })).toBeDisabled()
    expect(probeWrites).toBe(0)
  })

  test('probe bench without conversation list shows no-access and does not call probes API', async ({ page }) => {
    let probeCalls = 0
    await loginWithMocks(page, {
      permissions: ['admin:agent:list', 'admin:ai-prompt:read', 'admin:agent:update'],
    })
    await page.route(/\/admin\/agents\/42\/probes$/, async (route) => {
      probeCalls += 1
      await route.fallback()
    })
    await page.goto('/agent/42/agent?view=playground&panel=probe')
    await expect(page.locator('[data-probe-bench]')).toBeVisible()
    await expect(page.locator('[data-probe-no-access]')).toBeVisible()
    expect(probeCalls).toBe(0)
  })
})
