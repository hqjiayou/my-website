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

function playgroundOf(page: Page) {
  return page.getByTestId('studio-playground-surface')
}

/** G3-A：旧 debug URL redirect 到 Playground 寬面頁籤；默認試聊子頁籤。 */
async function openDebug(page: Page) {
  await page.goto('/agent/42/agent/debug')
  await page.waitForURL('**/agent/42/agent?view=playground')
  await expect(playgroundOf(page).getByRole('tab', { name: 'Chat', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
    { timeout: 20_000 },
  )
}

/** Inspector（本輪執行 + 調試參數）：寬面右側分欄，<1440 為 overlay 抽屜。 */
async function showTrace(page: Page) {
  const playground = playgroundOf(page)
  const open = playground.getByRole('button', { name: 'Open debug parameters' }).filter({ visible: true }).first()
  if (await open.isVisible().catch(() => false)) await open.click()
  const runSection = playground.getByRole('button', { name: /This run|本轮执行|今回の実行/ }).filter({ visible: true }).last()
  if (await runSection.isVisible().catch(() => false)) {
    if ((await runSection.getAttribute('aria-expanded')) !== 'true') await runSection.click()
  }
  const debugParams = playground.getByRole('button', { name: /Access & parameters|接入与参数|接続とパラメータ/ }).filter({ visible: true }).last()
  if (await debugParams.isVisible().catch(() => false)) {
    if ((await debugParams.getAttribute('aria-expanded')) !== 'true') {
      await debugParams.click()
    }
  }
}

async function showChat(page: Page) {
  // overlay 形態下 inspector 是 modal dialog，須點 dialog 內的關閉鈕，否則 composer 被 inert。
  const dialogClose = playgroundOf(page)
    .getByRole('dialog')
    .getByRole('button', { name: 'Close debug parameters' })
    .filter({ visible: true })
    .first()
  if (await dialogClose.isVisible().catch(() => false)) {
    await dialogClose.click()
    return
  }
  const close = playgroundOf(page).getByRole('button', { name: 'Close debug parameters' }).filter({ visible: true }).first()
  if (await close.isVisible().catch(() => false)) await close.click()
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
    await expect(playgroundOf(page).getByRole('alert')).toContainText(
      /STREAM_INTERRUPTED|ended before DONE|未收到 DONE|DONE 前に終了/,
    )
    await showTrace(page)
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
    await showTrace(page)
    await playgroundOf(page).getByRole('button', { name: 'CLI proxy', exact: true }).click()
    // Build 中栏也有 select（Prompt 模板），入口选择限定在 Playground 内。
    const entrySelect = playgroundOf(page).locator('button[data-select]').first()
    await expect(entrySelect).toBeVisible()
    await entrySelect.click()
    const cliOptions = page.getByRole('listbox').getByRole('option')
    const cliCount = await cliOptions.count()
    if (cliCount > 1) {
      await cliOptions.nth(1).click()
    } else {
      await page.keyboard.press('Escape')
    }

    await showChat(page)
    await playgroundOf(page).getByPlaceholder(/Preview message|预览消息|プレビュー/).filter({ visible: true }).first().pressSequentially('cli unavailable')
    await playgroundOf(page).getByRole('button', { name: /Send|发送|送信/ }).click()
    await expect(page.getByRole('button', { name: /Stop generating|停止生成|生成を停止/ })).toBeVisible()

    await showTrace(page)
    await playgroundOf(page).getByRole('button', { name: 'API key', exact: true }).click()
    const keySelect = playgroundOf(page).locator('button[data-select]').first()
    await expect(keySelect).toBeVisible()
    await keySelect.click()
    const keyOptions = page.getByRole('listbox').getByRole('option')
    const keyCount = await keyOptions.count()
    if (keyCount > 1) {
      await keyOptions.nth(1).click()
    } else {
      await page.keyboard.press('Escape')
    }
    const keyValueBefore = await keySelect.getAttribute('data-value')

    streamMode = 'fail'
    releaseStream?.()
    await showChat(page)
    await expect(page.getByText(/MODEL_ENTRY_UNAVAILABLE|no longer on this mode/i)).toBeVisible()
    await showTrace(page)
    await expect(keySelect).toHaveAttribute('data-value', keyValueBefore ?? '')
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

  test('Studio: edit instructions in Build, preview in Playground tab; Draft pill follows dirty state', async ({ page }) => {
    await loginWithMocks(page)
    await page.route('**/preview/chat/stream', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback()
        return
      }
      await fulfillSse(route, buildCompletePreviewSseBody({ text: 'Same screen reply' }))
    })

    await page.goto('/agent/42/agent')
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()
    const promptBox = page.locator('.cm-content').first()
    await expect(promptBox).toBeVisible()
    await promptBox.click()
    await page.keyboard.type(' same-screen edit')
    await expect(page.getByText('Draft · unsaved')).toBeVisible()
    await expect(page.getByTestId('studio-publish')).toBeDisabled()

    // G3：Playground 為寬面頁籤，切過去試聊、切回來草稿不丟（雙常駐掛載）。
    await page.getByRole('link', { name: 'Playground', exact: true }).click()
    await expect(page).toHaveURL(/view=playground/)
    await playgroundOf(page).getByPlaceholder(/Preview message|预览消息|プレビュー/).fill('hello studio')
    await playgroundOf(page).getByRole('button', { name: /Send|发送|送信/ }).click()
    await expect(page.getByText('Same screen reply')).toBeVisible()

    await page.getByRole('link', { name: 'Build', exact: true }).click()
    await expect(promptBox).toContainText('same-screen edit')
    await expect(page.getByText('Draft · unsaved')).toBeVisible()
  })

  test('cross-breakpoint: trace view + composer remain usable at 390 and 1440', async ({ page }) => {
    await loginWithMocks(page)
    await openDebug(page)

    // <xl：Playground 为叠层，已打开时仍可发送；本轮执行视图可切换
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByPlaceholder(/Preview message|预览消息|プレビュー/)).toBeVisible()
    await showTrace(page)
    await expect(page.getByRole('heading', { name: /This run|本轮执行|今回の実行/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Access & parameters|接入与参数|接続とパラメータ/ })).toBeVisible()
    await showChat(page)

    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.getByPlaceholder(/Preview message|预览消息|プレビュー/)).toBeVisible()
    await showTrace(page)
    await expect(page.getByRole('heading', { name: /This run|本轮执行|今回の実行/ })).toBeVisible()
    await showChat(page)
    await expect(page.getByRole('heading', { name: /This run|本轮执行|今回の実行/ })).toBeHidden()
  })
})
