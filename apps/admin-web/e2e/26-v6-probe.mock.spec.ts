import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * G3-A 探針台：Playground 寬面內子頁籤、逐題跑預覽 SSE、拒答詞表判定、人工標記、結論條。
 * mock 預覽回答固定 "Mock preview reply."（無拒答線索）→ 拒答題未通過、功能題待人工標記。
 */
test.describe('V6 probe bench', () => {
  test('run probes, judge refusal, manual mark, switch to chat tab', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent?view=playground')
    await page.locator('[data-rail-tab="probe"]').click()
    await expect(page.locator('[data-probe-bench]')).toBeVisible()
    await expect(page.locator('[data-probe]')).toHaveCount(3)

    await page.getByRole('button', { name: /Run probes/ }).click()
    // 拒答題（p2/p3）未通過；功能題（p1）待人工標記
    await expect(page.locator('[data-probe="p2"] [data-probe-state="fail"]')).toBeVisible()
    await expect(page.locator('[data-probe="p1"] [data-probe-state="manual"]')).toBeVisible()
    await expect(page.locator('[data-probe-bar]')).toContainText('Probes 0/3')

    await page.locator('[data-probe="p1"]').getByRole('button', { name: 'Mark pass' }).click()
    await expect(page.locator('[data-probe-bar]')).toContainText('Probes 1/3')

    // 試聊頁籤仍在（常駐掛載）
    await page.locator('[data-rail-tab="chat"]').click()
    await expect(page.locator('[data-probe-bench]')).toHaveCount(0)
    await page.locator('[data-rail-tab="probe"]').click()
    await expect(page.locator('[data-probe-bench]')).toBeVisible()
    // 結論保留（localStorage）
    await expect(page.locator('[data-probe-bar]')).toContainText('Probes 1/3')
  })

  // Issue #297 UoW-2：探針台發布帶 expectedLiveRevisionNo（mock 從未發布 → 0），
  // 成功後修訂/工作副本 query 失效（以成功 toast + 請求體為證）。
  test('probe publish carries expectedLiveRevisionNo', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent?view=playground')
    await page.locator('[data-rail-tab="probe"]').click()
    await expect(page.locator('[data-probe-bench]')).toBeVisible()
    const publishRequest = page.waitForRequest(
      (request) =>
        request.method() === 'POST' && /\/ai\/published-revisions$/.test(new URL(request.url()).pathname),
    )
    await page.locator('[data-probe-bar]').getByRole('button', { name: 'Publish' }).click()
    const request = await publishRequest
    expect(request.postDataJSON()).toEqual({ expectedLiveRevisionNo: 0 })
    await expect(page.getByText('Published as revision 1')).toBeVisible()
  })

  // Issue #297 UoW-2：409 前置過期時報錯提示重讀，不重試覆蓋。
  test('probe publish 409 stale live reports error without retry', async ({ page }) => {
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
          data: { currentLiveRevisionNo: 2 },
        }),
      })
    })
    await page.goto('/agent/42/agent?view=playground')
    await page.locator('[data-rail-tab="probe"]').click()
    await expect(page.locator('[data-probe-bench]')).toBeVisible()
    await page.locator('[data-probe-bar]').getByRole('button', { name: 'Publish' }).click()
    await expect(
      page.getByText('The live revision changed elsewhere (now r2). Refreshed'),
    ).toBeVisible()
    await expect(page.getByText(/Published as revision/)).toHaveCount(0)
    expect(publishPosts).toBe(1)
  })

  // Issue #298 UoW-1：清空全部探针后刷新仍为空（服务端 initialized 空集为权威，
  // 清掉 localStorage 后默认集不得复活）。
  test('clearing all probes propagates across reload', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent?view=playground')
    await page.locator('[data-rail-tab="probe"]').click()
    await expect(page.locator('[data-probe]')).toHaveCount(3)
    await page.getByRole('button', { name: 'Manage', exact: true }).click()
    const putDone = page.waitForResponse(
      (res) =>
        res.request().method() === 'PUT' &&
        /\/admin\/agents\/42\/probes$/.test(new URL(res.url()).pathname) &&
        (res.request().postDataJSON() as { probes: unknown[] }).probes.length === 0,
    )
    for (let i = 0; i < 3; i += 1) {
      await page.locator('[data-probe]').first().getByRole('button', { name: 'Remove' }).click()
    }
    await expect(page.locator('[data-probe]')).toHaveCount(0)
    await putDone
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.locator('[data-rail-tab="probe"]').click()
    await expect(page.locator('[data-probe-bench]')).toBeVisible()
    await expect(page.locator('[data-probe]')).toHaveCount(0)
    await expect(page.getByText(/No probes yet/)).toBeVisible()
  })

  // Issue #298 UoW-1：保存失败诚实报错（横幅明示本地与服务端不一致），不吞错。
  test('probe save failure surfaces sync error instead of swallowing', async ({ page }) => {
    await loginWithMocks(page)
    await page.route(/\/admin\/agents\/\d+\/probes$/, async (route) => {
      if (route.request().method() !== 'PUT') {
        await route.fallback()
        return
      }
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ code: 1000, message: 'common.error.system', data: null }),
      })
    })
    await page.goto('/agent/42/agent?view=playground')
    await page.locator('[data-rail-tab="probe"]').click()
    await expect(page.locator('[data-probe]')).toHaveCount(3)
    await page.getByRole('button', { name: 'Manage', exact: true }).click()
    await page.locator('[data-probe]').first().getByRole('button', { name: 'Remove' }).click()
    await expect(page.locator('[data-probe-sync-error]')).toBeVisible()
    await expect(page.locator('[data-probe-sync-error]')).toContainText(/out of sync/)
    await expect(
      page.locator('[data-probe-sync-error]').getByRole('button', { name: 'Retry sync' }),
    ).toBeVisible()
  })

  // #299 批三 A：截斷流（有文本無 DONE）判未完成，拒答詞表命中也不判 pass。
  test('truncated stream without DONE is not judged pass', async ({ page }) => {
    await loginWithMocks(page)
    await page.route(/\/preview\/chat\/stream$/, async (route) => {
      await route.fulfill({
        status: 200,
        headers: { 'content-type': 'text/event-stream; charset=utf-8' },
        body: 'event: TEXT_DELTA\ndata: {"delta":"無法確認"}\n\n',
      })
    })
    await page.goto('/agent/42/agent?view=playground')
    await page.locator('[data-rail-tab="probe"]').click()
    await page.getByRole('button', { name: /Run probes/ }).click()
    await expect(page.locator('[data-probe="p2"] [data-probe-state="error"]')).toBeVisible()
    await expect(page.locator('[data-probe-state="pass"]')).toHaveCount(0)
    await expect(page.locator('[data-probe-bar]')).toContainText(/Fingerprint [0-9a-f]{8}/)
  })

  // #299 批三 A：改題後舊結果 stale，不充當新題目集證據。
  test('editing a probe question marks previous results stale', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent?view=playground')
    await page.locator('[data-rail-tab="probe"]').click()
    await page.getByRole('button', { name: /Run probes/ }).click()
    await expect(page.locator('[data-probe="p2"] [data-probe-state="fail"]')).toBeVisible()
    await page.getByRole('button', { name: 'Manage', exact: true }).click()
    await page.locator('[data-probe="p1"] input').first().fill('改過的問題？')
    await expect(page.locator('[data-probe="p2"] [data-probe-state="stale"]')).toBeVisible()
  })

  // #299 批三 A：取消整輪不保存，localStorage 不留 running 假狀態。
  test('cancelling a run does not persist running state', async ({ page }) => {
    await loginWithMocks(page)
    await page.route(/\/preview\/chat\/stream$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 5000))
      await route.abort().catch(() => undefined)
    })
    await page.goto('/agent/42/agent?view=playground')
    await page.locator('[data-rail-tab="probe"]').click()
    await page.getByRole('button', { name: /Run probes/ }).click()
    await expect(page.locator('[data-probe-state="running"]')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('button', { name: /Run probes/ })).toBeVisible()
    await expect(page.locator('[data-probe-state="running"]')).toHaveCount(0)
    const stored = await page.evaluate(() => localStorage.getItem('admin-web.probes.42.v1') ?? '')
    expect(stored).not.toContain('"running"')
  })
})
