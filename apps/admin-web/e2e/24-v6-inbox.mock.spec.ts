import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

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

  test('eval regression becomes P2 card and does not count toward badge', async ({ page }) => {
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
    // 徽标只计 P0+P1：经验卡 1 条，P2 不入徽标
    await expect(page.locator('[data-inbox-badge]')).toHaveText('1')
  })

  test('agent list carries spine, pulse and self-report line', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent')
    await expect(page.locator('[data-agent-spine]').first()).toBeVisible()
    await expect(page.locator('[data-agent-pulse]').first()).toBeVisible()
    await expect(page.getByText(/new lesson\(s\) waiting/)).toBeVisible()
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
    await expect(card.getByRole('button', { name: /Approve|批准/ })).toHaveCount(0)
    await expect(card.getByRole('button', { name: /Reject|驳回|駁回/ })).toHaveCount(0)
  })
})
