import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

const AUTHED_ROUTES = [
  '/agent',
  '/agent/42/agent',
  '/agent/42/agent?cap=tools',
  '/agent/42/agent?cap=knowledge',
  '/agent/42/agent/runs',
  '/agent/42/agent/versions',
  '/agent/42/agent/settings',
  '/ai/conversations',
  '/ai/usage',
  '/ai/harness-lab',
  '/ai/knowledge-bases',
  '/ai/model-entries',
  '/ai/prompt-templates',
  '/ai/mcp-servers',
  '/ai/skills',
  '/ai/settings',
  '/system/users',
  '/system/roles',
  '/system/menus',
]

test.describe('Phase 4.3 V5 QA runtime assertions', () => {
  test('zero native <select> / datetime-local controls and zero page errors across all key routes', async ({
    page,
  }) => {
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('501 (Not Implemented)')) consoleErrors.push(msg.text())
    })

    // 1. Unauthenticated login page
    await page.goto('/login')
    await expect(page.locator('form')).toBeVisible()
    const loginNative = await page.evaluate(
      () => document.querySelectorAll('select, input[type="datetime-local"]').length,
    )
    expect(loginNative, '/login must have 0 native select / datetime-local').toBe(0)

    // 2. Authenticated routes
    await loginWithMocks(page)
    for (const route of AUTHED_ROUTES) {
      await page.goto(route)
      await page.waitForLoadState('networkidle').catch(() => {})
      const nativeCount = await page.evaluate(
        () => document.querySelectorAll('select, input[type="datetime-local"]').length,
      )
      expect(nativeCount, `${route} must have 0 native select / datetime-local`).toBe(0)
    }

    expect(pageErrors, 'zero uncaught page errors').toEqual([])
    expect(consoleErrors, 'zero console errors').toEqual([])
  })

  test('zh-CN UI has zero cleaned-up English leftovers on Studio Build, Tools drawer, and Harness Lab', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.addInitScript(() => {
      window.localStorage.setItem('admin-web.locale', 'zh-CN')
    })

    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: '模型', exact: true })).toBeVisible()
    const buildText = await page.locator('main').innerText()
    expect(buildText).not.toMatch(/个\s*Skills|Provider\s*默认|Prompt\s*模板/)

    await page.goto('/agent/42/agent?cap=tools')
    await expect(page.getByTestId('studio-capability-panel')).toBeVisible()
    const drawerText = await page.getByTestId('studio-capability-panel').innerText()
    expect(drawerText).not.toMatch(/\bREADY\b|\bLIVE\b|MCP Selection|默认\s*Skills/)

    await page.goto('/ai/harness-lab')
    await expect(page.getByRole('heading', { name: '实验与评测' })).toBeVisible()
    const labText = await page.locator('main').innerText()
    expect(labText).not.toMatch(/\bCandidate\b/)
  })
})
