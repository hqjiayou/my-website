import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * PR-5：调试 Inspector / 定位默认关闭 / 运行记录（Mock API）。
 * 不证明真实 SSE 契约。
 */
test.describe('Agent Debug PR-5 (mock API)', () => {
  test('inspector open/close, CLI/KEY, no auto geolocation', async ({ page }) => {
    await loginWithMocks(page)

    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (_success: PositionCallback, error?: PositionErrorCallback) => {
            ;(window as unknown as { __geoCalls?: number }).__geoCalls =
              ((window as unknown as { __geoCalls?: number }).__geoCalls ?? 0) + 1
            error?.({
              code: 1,
              message: 'denied',
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            } as GeolocationPositionError)
          },
          watchPosition: () => 0,
          clearWatch: () => undefined,
        },
      })
    })

    // G3-A：旧 debug redirect 到 Playground 寬面；Inspector 承載本輪執行 + 調試參數。
    await page.goto('/agent/42/agent/debug')
    await page.waitForURL('**/agent/42/agent?view=playground')
    const playground = page.getByTestId('studio-playground-surface')
    await expect(playground).toBeVisible({ timeout: 20_000 })
    await expect(playground.getByRole('tab', { name: 'Chat', exact: true })).toHaveAttribute('aria-selected', 'true')
    await playground.getByRole('button', { name: 'Open debug parameters' }).click()
    await expect(playground.getByRole('heading', { name: 'Debug parameters', exact: true }).first()).toBeVisible()
    const debugParams = playground.getByRole('button', { name: /Access & parameters|接入与参数|接続とパラメータ/ }).last()
    await expect(debugParams).toBeVisible()
    if ((await debugParams.getAttribute('aria-expanded')) !== 'true') {
      await debugParams.click()
    }
    await expect(
      playground.getByText(/Applies only to the current turns|仅作用于本预览|测试已保存配置|saved config/i).filter({ visible: true }).first(),
    ).toBeVisible()
    // 本輪執行分區默認收合：斷言其內容前先展開（分段 This run 鈕無 aria-expanded，不會誤點）。
    const traceToggle = playground.locator('button[aria-expanded]').filter({ hasText: /This run|本轮执行|今回の実行/ }).first()
    if ((await traceToggle.getAttribute('aria-expanded')) !== 'true') await traceToggle.click()
    // 本轮执行视图须声明非完整 Trace
    await expect(playground.getByText(/not a full Trace/i)).toBeVisible()

    await playground.getByRole('button', { name: 'API key', exact: true }).click()
    await expect(playground.locator('button[data-select]').first()).toBeVisible()

    await playground.getByRole('button', { name: 'CLI proxy', exact: true }).click()
    await playground.getByRole('dialog', { name: 'Debug parameters' }).getByRole('button', { name: 'Close debug parameters' }).click()

    // 未开启定位：发送也不会触发 geolocation（mock 流可能失败，只断言未调定位）
    const callsBefore = await page.evaluate(() => (window as unknown as { __geoCalls?: number }).__geoCalls ?? 0)
    await page.getByPlaceholder('Preview message…').fill('hello without geo')
    await page.getByRole('button', { name: 'Send' }).click()
    await page.waitForTimeout(400)
    const callsAfter = await page.evaluate(() => (window as unknown as { __geoCalls?: number }).__geoCalls ?? 0)
    expect(callsAfter).toBe(callsBefore)

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByPlaceholder('Preview message…')).toBeVisible()
    await page.screenshot({ path: 'e2e/artifacts/agent-debug-pr5-390.png', fullPage: true })

    await page.setViewportSize({ width: 1024, height: 768 })
    await page.screenshot({ path: 'e2e/artifacts/agent-debug-pr5-1024.png', fullPage: true })

    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.getByRole('heading', { name: /Debug parameters|调试参数/ })).toHaveCount(0)
    await playground.getByRole('button', { name: 'Open debug parameters' }).click()
    await expect(page.getByRole('heading', { name: /Debug parameters|调试参数/ }).first()).toBeVisible()
    await page.screenshot({ path: 'e2e/artifacts/agent-debug-pr5-1440.png', fullPage: true })
  })

  test('runs list distinguishes sources and shows no-trace hint', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent/runs')
    await expect(page.getByTestId('studio-runs-workbench').getByRole('row').nth(1)).toBeVisible()
    // 標題以行定位（G4 補列後裸 getByText 會命中被擠壓/重複節點）；來源徽標取可見者
    await expect(page.getByRole('row', { name: /Preview debug session/ })).toBeVisible()
    await expect(page.getByRole('row', { name: /Portal user chat/ })).toBeVisible()
    await expect(page.getByText('Preview', { exact: true }).filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText('Portal', { exact: true }).filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByText(/conversation list. Open one and switch to Trace/i)).toBeVisible()

    await page.getByRole('row', { name: /Preview debug session/ }).click()
    await expect(page.getByText('Hello from preview')).toBeVisible()
    await expect(page.getByText(/No run metadata: conversation record only/)).toBeVisible()
    await expect(
      page.getByText(/meta\.trace\.spans is present|meta\.trace\.spans 存在|meta\.trace\.spans がある/i),
    ).toBeVisible()
    // 刀 6.1：Studio Runs 仍提供「打开试跑」；平台 Conversations 不得硬依赖 outlet。
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Open playground' })).toBeVisible()

    await page.goto('/agent/43/agent/runs')
    await expect(page.getByText('Preview debug session')).toHaveCount(0)
    await expect(page.getByText('Hello from preview')).toHaveCount(0)
  })

  test('runs detail shows per-turn bundle attribution; legacy turn has no bundle line', async ({ page }) => {
    await loginWithMocks(page)
    const usage = { requests: 1, toolCalls: 0, inputTokens: 1, outputTokens: 1 }
    await page.route('**/api/**/conversations/101/messages', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.fallback()
        return
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: [
            { id: 1, role: 'USER', content: 'q1', createdAt: '2026-11-09T01:00:00Z', agentMeta: null },
            {
              id: 2,
              role: 'ASSISTANT',
              content: 'answer from live',
              createdAt: '2026-11-09T01:00:01Z',
              agentMeta: {
                usage,
                tools: [],
                skillsApplied: [],
                bundle: { source: 'LIVE', revisionNo: 3, contentHash: 'abc123' },
              },
            },
            { id: 3, role: 'USER', content: 'q2', createdAt: '2026-11-09T01:01:00Z', agentMeta: null },
            {
              id: 4,
              role: 'ASSISTANT',
              content: 'answer from working copy',
              createdAt: '2026-11-09T01:01:01Z',
              agentMeta: { usage, tools: [], skillsApplied: [], bundle: { source: 'WORKING_COPY' } },
            },
            { id: 5, role: 'USER', content: 'q3', createdAt: '2026-11-09T01:02:00Z', agentMeta: null },
            {
              id: 6,
              role: 'ASSISTANT',
              content: 'legacy answer',
              createdAt: '2026-11-09T01:02:01Z',
              agentMeta: { usage, tools: [], skillsApplied: [] },
            },
          ],
        }),
      })
    })

    await page.goto('/agent/42/agent/runs')
    await page.getByRole('row', { name: /Preview debug session/ }).click()
    await expect(page.getByText('answer from live')).toBeVisible()

    const bundleLines = page.getByTestId('run-meta-bundle')
    await expect(bundleLines).toHaveCount(2)
    await expect(bundleLines.nth(0)).toHaveText('r3 · live')
    await expect(bundleLines.nth(1)).toHaveText('Working copy')
    // 旧消息（有 meta 无 bundle）不渲染该行，也不回填。
    const legacyTurn = page.getByRole('listitem').filter({ hasText: 'legacy answer' })
    await expect(legacyTurn).toBeVisible()
    await expect(legacyTurn.getByTestId('run-meta-bundle')).toHaveCount(0)
  })

  test('platform /ai/conversations renders without Open playground', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/ai/conversations')
    await expect(page.getByRole('heading', { level: 1, name: 'Conversations' })).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByRole('row', { name: /Preview debug session/ })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Open playground' })).toHaveCount(0)
    await page.getByRole('row', { name: /Preview debug session/ }).click()
    await expect(page.getByText('Hello from preview')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Open playground' })).toHaveCount(0)
    await expect(
      page.getByText(/meta\.trace\.spans is present|meta\.trace\.spans 存在|meta\.trace\.spans がある/i),
    ).toBeVisible()
  })

  test('FE-3d: platform conversations show Portal trace structure without I/O', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/ai/conversations')
    await expect(page.getByRole('heading', { level: 1, name: 'Conversations' })).toBeVisible({
      timeout: 20_000,
    })
    await page.getByRole('row', { name: /Portal user chat/ }).click()
    await page.getByTestId('runs-view-trace').click()
    await expect(page.getByTestId('runs-trace-portal-note')).toContainText('structure and timing only')
    const turn = page.getByTestId('runs-trace-turn')
    await expect(turn).toHaveCount(1)
    await expect(turn.getByTestId('trace-span-tool')).toHaveText('search_site_knowledge')
    await expect(turn.getByTestId('trace-span-io')).toHaveCount(0)
  })

  test('debug hidden without prompt permission', async ({ page }) => {
    await loginWithMocks(page, {
      permissions: ['admin:agent:list', 'admin:ai-model:read', 'admin:ai-kb:list', 'admin:agent:detail'],
    })
    // 舊 debug redirect → Playground 頁籤；無 prompt 權限則不掛 Playground 面（落 Build 內容）
    await page.goto('/agent/42/agent/debug')
    await expect(page).toHaveURL(/\/agent\/42\/agent\?view=playground$/)
    await expect(page.getByRole('heading', { name: 'Access denied' })).toHaveCount(0)
    await expect(
      page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Build' }),
    ).toBeVisible()
    await expect(page.getByTestId('studio-playground-surface')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Playground$/ })).toHaveCount(0)
  })
})
