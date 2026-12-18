import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * #297 UoW-3：Versions Diff 必须渲染 memoryMode 与 toolPermissionModes 变更。
 * 只改这两项时旧 Diff 显示「无变化」，会误导发布判断；此处两份快照其余字段完全相同。
 */
test.describe('V6 version diff fields', () => {
  test('memoryMode and tool permission mode changes show in working-copy diff', async ({ page }) => {
    await loginWithMocks(page)

    const baseSnapshot = {
      systemPrompt: 'You are a helpful assistant.',
      temperature: 0.2,
      promptTemplateId: null,
      defaultSkillIds: ['orchestration'],
      chainKeyEntryIds: [1],
      chainCliEntryIds: [],
      mcp: { mode: 'INHERIT', serverNames: [] },
      knowledgeBaseIds: [],
      memoryMode: 'ON',
      toolPermissionModes: { orchestration: 'OFF' },
    }
    const workingSnapshot = {
      ...baseSnapshot,
      memoryMode: 'READ_ONLY',
      toolPermissionModes: { orchestration: 'APPROVAL' },
    }
    const ok = (data: unknown) => ({
      contentType: 'application/json',
      body: JSON.stringify({ code: 0, message: 'success', data }),
    })

    await page.route('**/admin/agents/42/ai/working-copy-snapshot', async (route) => {
      await route.fulfill(
        ok({
          contentHash: 'mock-working',
          liveContentHash: 'mock-live',
          liveRevisionNo: 1,
          unpublishedChanges: true,
          snapshot: workingSnapshot,
        }),
      )
    })
    await page.route('**/admin/agents/42/ai/published-revisions', async (route) => {
      await route.fulfill(
        ok([
          {
            revisionNo: 1,
            contentHash: 'mock-live',
            note: null,
            publishedAt: '2026-12-18T09:00:00Z',
            publishedBy: 500,
            live: true,
          },
        ]),
      )
    })
    await page.route('**/admin/agents/42/ai/published-revisions/1', async (route) => {
      await route.fulfill(
        ok({
          revisionNo: 1,
          snapshotSchemaVersion: 1,
          contentHash: 'mock-live',
          note: null,
          publishedAt: '2026-12-18T09:00:00Z',
          publishedBy: 500,
          live: true,
          snapshot: baseSnapshot,
        }),
      )
    })

    await page.goto('/agent/42/agent/versions')
    await page.getByTestId('studio-workingcopy-view').click()

    const memoryDiff = page.getByTestId('studio-workingcopy-diff-memoryMode')
    await expect(memoryDiff).toHaveAttribute('data-changed', 'true')
    await expect(memoryDiff).toContainText('ON')
    await expect(memoryDiff).toContainText('READ_ONLY')

    const toolDiff = page.getByTestId('studio-workingcopy-diff-toolPermissionModes')
    await expect(toolDiff).toHaveAttribute('data-changed', 'true')
    await expect(toolDiff.locator('[data-diff-op="del"]')).toContainText('orchestration: OFF')
    await expect(toolDiff.locator('[data-diff-op="add"]')).toContainText('orchestration: APPROVAL')

    // 其余字段未变：不能把无变化字段误报成变化。
    await expect(page.getByTestId('studio-workingcopy-diff-systemPrompt')).toHaveAttribute('data-changed', 'false')
    await expect(page.getByTestId('studio-workingcopy-diff-none')).toHaveCount(0)
  })
})
