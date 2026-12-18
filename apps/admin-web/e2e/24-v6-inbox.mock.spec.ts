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
})
