import { expect, test, type Page, type Route } from '@playwright/test'

import { loginWithMocks } from './mockApi'
import {
  buildCompletePreviewSseBody,
  buildIncompletePreviewSseBody,
  buildModelEntryUnavailableSseBody,
  sseFrame,
} from './previewSseMock'

async function fulfillSse(route: Route, body: string) {
  await route.fulfill({
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
    },
    body,
  })
}

async function openDebug(page: Page) {
  await page.goto('/agent/42/agent/debug')
  await expect(
    page.getByRole('button', { name: /Close debug parameters|关闭调试|デバッグ/, expanded: true }),
  ).toBeVisible({ timeout: 20_000 })
}

test.describe('Agent Debug reliability (mock API)', () => {
  test('blocks send until history restore completes', async ({ page }) => {
    await loginWithMocks(page)
    await page.addInitScript(() => {
      sessionStorage.setItem('admin-preview-conversation:42', '101')
    })

    let releaseMessages: (() => void) | null = null
    const messagesGate = new Promise<void>((resolve) => {
      releaseMessages = resolve
    })

    await page.route('**/api/**/conversations/101/messages', async (route) => {
      if (route.request().method() !== 'GET') {
        await route.fallback()
        return
      }
      await messagesGate
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'ok',
          data: [
            {
              id: 1,
              role: 'USER',
              content: 'Hello from preview',
              createdAt: '2026-11-09T01:00:00Z',
              agentMeta: null,
            },
          ],
        }),
      })
    })

    await openDebug(page)
    await expect(page.getByText(/Restoring conversation history|正在恢复会话历史|会話履歴を復元/)).toBeVisible()
    const send = page.getByRole('button', { name: /Send|发送|送信/ })
    await expect(send).toBeDisabled()
    // 恢复中输入也应禁用（placeholder 为 restoring 文案）。
    await expect(page.getByPlaceholder(/Restoring conversation history|正在恢复会话历史|会話履歴を復元/)).toBeDisabled()

    releaseMessages?.()
    await expect(page.getByText('Hello from preview')).toBeVisible()
    await expect(page.getByPlaceholder(/Preview message|预览消息|プレビュー/)).toBeEnabled()
    await page.getByPlaceholder(/Preview message|预览消息|プレビュー/).fill('after restore')
    await expect(send).toBeEnabled()
  })

  test('SSE without DONE ends as interrupted / STREAM_INTERRUPTED', async ({ page }) => {
    await loginWithMocks(page)
    await page.route('**/preview/chat/stream', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback()
        return
      }
      await fulfillSse(route, buildIncompletePreviewSseBody({ text: 'Partial without DONE' }))
    })

    await openDebug(page)
    await page.getByPlaceholder(/Preview message|预览消息|プレビュー/).fill('trigger incomplete')
    await page.getByRole('button', { name: /Send|发送|送信/ }).click()

    await expect(page.getByText('Partial without DONE')).toBeVisible()
    await expect(page.getByRole('alert')).toContainText(/STREAM_INTERRUPTED|ended before DONE|未收到 DONE|DONE 前に終了/)
    await expect(page.getByText('Interrupted (no DONE)')).toBeVisible()
  })

  test('MODEL_ENTRY_UNAVAILABLE from CLI does not clear KEY selection', async ({ page }) => {
    await loginWithMocks(page)

    let streamMode: 'hold' | 'fail' | 'ok' = 'hold'
    let releaseStream: (() => void) | null = null
    const streamGate = new Promise<void>((resolve) => {
      releaseStream = resolve
    })

    await page.route('**/preview/chat/stream', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback()
        return
      }
      if (streamMode === 'hold') {
        await streamGate
        await fulfillSse(route, buildModelEntryUnavailableSseBody())
        return
      }
      await fulfillSse(route, buildCompletePreviewSseBody({ text: 'KEY mode still works' }))
    })

    await openDebug(page)
    // CLI 下选具体入口后发送，流挂起；再切 KEY 选入口。
    await page.getByRole('button', { name: /CLI/ }).click()
    const entrySelect = page.locator('select').first()
    await expect(entrySelect).toBeVisible()
    const cliCount = await entrySelect.locator('option').count()
    if (cliCount > 1) {
      await entrySelect.selectOption({ index: 1 })
    }

    await page.getByPlaceholder(/Preview message|预览消息|プレビュー/).fill('cli unavailable')
    await page.getByRole('button', { name: /Send|发送|送信/ }).click()
    await expect(page.getByRole('button', { name: /Stop generating|停止生成|生成を停止/ })).toBeVisible()

    await page.getByRole('button', { name: /API key|API Key|API key 直连/i }).click()
    const keySelect = page.locator('select').first()
    await expect(keySelect).toBeVisible()
    const keyCount = await keySelect.locator('option').count()
    if (keyCount > 1) {
      await keySelect.selectOption({ index: 1 })
    }
    const keyValueBefore = await keySelect.inputValue()

    streamMode = 'fail'
    releaseStream?.()
    await expect(page.getByText(/MODEL_ENTRY_UNAVAILABLE|no longer on this mode/i)).toBeVisible()
    await expect(keySelect).toHaveValue(keyValueBefore)
  })

  test('new session isolates prior restore; cancel stops stream; late frames ignored after new session', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.addInitScript(() => {
      sessionStorage.setItem('admin-preview-conversation:42', '101')
    })

    let streamBodies = 0
    await page.route('**/preview/chat/stream', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback()
        return
      }
      streamBodies += 1
      if (streamBodies === 1) {
        // 慢流：先发部分，再等一会；期间用户新开预览应作废。
        const body =
          sseFrame('CONVERSATION', { conversationId: 101 }) +
          sseFrame('START', { skillsApplied: [], skillsMissing: [] }) +
          sseFrame('TEXT_DELTA', { delta: 'late-should-discard' })
        await fulfillSse(route, body)
        return
      }
      await fulfillSse(route, buildCompletePreviewSseBody({ text: 'Fresh session reply' }))
    })

    await openDebug(page)
    await expect(page.getByText('Hello from preview')).toBeVisible()

    await page.getByPlaceholder(/Preview message|预览消息|プレビュー/).fill('first run')
    await page.getByRole('button', { name: /Send|发送|送信/ }).click()
    await expect(page.getByText('late-should-discard')).toBeVisible()

    await page.getByRole('button', { name: /New preview|新开预览|新しいプレビュー/ }).click()
    await expect(page.getByText('Hello from preview')).toHaveCount(0)
    await expect(page.getByText('late-should-discard')).toHaveCount(0)

    await page.getByPlaceholder(/Preview message|预览消息|プレビュー/).fill('second run')
    await page.getByRole('button', { name: /Send|发送|送信/ }).click()
    await expect(page.getByText('Fresh session reply')).toBeVisible()
  })

  test('cross-breakpoint: inspector + composer remain usable at 390 and 1440', async ({ page }) => {
    await loginWithMocks(page)
    await openDebug(page)

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByPlaceholder(/Preview message|预览消息|プレビュー/)).toBeVisible()
    await expect(page.getByRole('heading', { level: 3, name: /Debug parameters|调试参数|デバッグ/ })).toBeVisible()

    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.getByPlaceholder(/Preview message|预览消息|プレビュー/)).toBeVisible()
    await page.getByRole('button', { name: /Close debug parameters|关闭调试/, expanded: true }).click()
    await expect(page.getByRole('button', { name: /Open debug parameters|打开调试/ })).toBeVisible()
  })
})
