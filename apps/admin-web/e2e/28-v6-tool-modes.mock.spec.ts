import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/** V6 工具三態（#296）：技能 chip 三段切換，保存帶 toolPermissionModes。 */
test.describe('V6 tool permission modes', () => {
  test('switch skill to OFF and save', async ({ page }) => {
    await loginWithMocks(page)
    // 種子：agent 42 有一個默認技能（攔截 prompt 配置 GET/PUT 記錄）
    let putBody: Record<string, unknown> | null = null
    await page.route('**/admin/agents/42/ai/prompt', async (route) => {
      if (route.request().method() === 'PUT') {
        putBody = route.request().postDataJSON() as Record<string, unknown>
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            code: 0,
            message: 'success',
            data: {
              agentId: 42,
              systemPrompt: 'You are a helpful assistant.',
              temperature: 0.2,
              promptTemplateId: null,
              promptTemplateName: null,
              defaultSkillIds: ['orchestration'],
              toolPermissionModes: putBody.toolPermissionModes ?? {},
            },
          }),
        })
        return
      }
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          code: 0,
          message: 'success',
          data: {
            agentId: 42,
            systemPrompt: 'You are a helpful assistant.',
            temperature: 0.2,
            promptTemplateId: null,
            promptTemplateName: null,
            defaultSkillIds: ['orchestration'],
            toolPermissionModes: {},
          },
        }),
      })
    })
    await page.goto('/agent/42/agent/config/tools')
    const segment = page.locator('[data-tool-mode="orchestration"]')
    await expect(segment).toBeVisible()
    await expect(segment.locator('[data-mode="RUN"]')).toHaveAttribute('aria-pressed', 'true')
    await segment.locator('[data-mode="OFF"]').click()
    await expect(segment.locator('[data-mode="OFF"]')).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: /^Save$/ }).first().click()
    await expect.poll(() => putBody).not.toBeNull()
    expect((putBody as unknown as { toolPermissionModes: unknown }).toolPermissionModes).toEqual({
      orchestration: 'OFF',
    })
  })
})
