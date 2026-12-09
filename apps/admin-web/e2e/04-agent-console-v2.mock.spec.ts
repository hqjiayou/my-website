import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * Agent Console V2 布局/路由冒烟（Mock API）。
 *
 * 真实后端栈未启动时使用本文件；不证明服务端契约。
 * 运行：npx playwright test -c playwright.mock.config.ts
 *
 * 未验证的真实接口：Agent 列表/详情 CRUD、kind 更新、知识订阅、模型链读写、
 * Prompt/KB/Runtime/MCP、会话列表等均走 Mock；需后端栈时用 `npm run test:e2e`。
 *
 * Locator 对齐真实 i18n（en）：Capabilities / Agent settings / Knowledge spaces /
 * Link knowledge space / More actions for {{name}}；列表不再有 Manage subscriptions。
 */
test.describe('Agent Console V2 (mock API)', () => {
  test('list, tabs, config subnav, legacy redirects', async ({ page }) => {
    const consoleErrors: string[] = []
    page.on('pageerror', (error) => consoleErrors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })

    await loginWithMocks(page)

    await page.goto('/agent')
    await expect(page.getByRole('heading', { name: 'Agents' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Demo Agent' })).toBeVisible()
    await expect(page.getByText('demo-agent')).toBeVisible()
    await expect(page.getByLabel('Status')).toBeVisible()
    await expect(page.getByText('2 items')).toBeVisible()

    await page.getByRole('link', { name: 'Demo Agent' }).click()
    await page.waitForURL('**/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Demo Agent' })).toBeVisible()
    // exact：避免匹配侧栏/顶栏 "Agent Console"
    const workspaceNav = page.getByRole('navigation', { name: 'Agent', exact: true })
    await expect(workspaceNav).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Overview' })).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Capabilities' })).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Debug' })).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Runs' })).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Agent settings' })).toBeVisible()

    await workspaceNav.getByRole('link', { name: 'Capabilities' }).click()
    await page.waitForURL('**/agent/42/agent/config/models')
    const configNav = page.getByRole('navigation', { name: 'Capabilities', exact: true })
    await expect(configNav).toBeVisible()
    await expect(configNav.getByRole('link', { name: 'Model chain' })).toBeVisible()
    await expect(configNav.getByRole('link', { name: 'Prompt' })).toBeVisible()
    await expect(configNav.getByRole('link', { name: 'Knowledge spaces' })).toBeVisible()
    await expect(configNav.getByRole('link', { name: 'Skills / MCP' })).toBeVisible()

    await configNav.getByRole('link', { name: 'Prompt' }).click()
    await page.waitForURL('**/agent/42/agent/config/prompt')

    await configNav.getByRole('link', { name: 'Knowledge spaces' }).click()
    await page.waitForURL('**/agent/42/agent/config/knowledge')

    await configNav.getByRole('link', { name: 'Skills / MCP' }).click()
    await page.waitForURL('**/agent/42/agent/config/tools')
    await expect(page.getByText(/Runtime|运行|MCP/i).first()).toBeVisible()

    await workspaceNav.getByRole('link', { name: 'Debug' }).click()
    await page.waitForURL('**/agent/42/agent/debug')

    await workspaceNav.getByRole('link', { name: 'Runs' }).click()
    await page.waitForURL('**/agent/42/agent/runs')

    await workspaceNav.getByRole('link', { name: 'Agent settings' }).click()
    await page.waitForURL('**/agent/42/agent/settings')
    await expect(page.getByText('Basic information')).toBeVisible()
    await expect(page.getByText('Platform entry reference')).toBeVisible()
    await expect(page.getByText('Site appearance & content')).toBeVisible()

    await page.goto('/agent/42/agent/preview')
    await page.waitForURL('**/agent/42/agent/debug')

    await page.goto('/agent/42/agent/prompt')
    await page.waitForURL('**/agent/42/agent/config/prompt')

    await page.goto('/agent/42/agent/runtime')
    await page.waitForURL('**/agent/42/agent/config/tools')

    await page.goto('/agent/42/basic')
    await page.waitForURL('**/agent/42/agent/settings')

    await page.goBack()
    await page.waitForURL('**/agent/42/agent/config/tools')
    await page.goForward()
    await page.waitForURL('**/agent/42/agent/settings')

    await expect(page.getByText('Basic information')).toBeVisible()
    await expect(page.getByText('Platform entry reference')).toBeVisible()

    // 旧 /access redirect 后应在 Settings 看到 Access 块
    await page.goto('/agent/42/access')
    await page.waitForURL('**/agent/42/agent/settings')
    await expect(page.getByText('Platform entry reference')).toBeVisible()
    await expect(page.getByText('Read-only reference').first()).toBeVisible()

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByRole('heading', { name: 'Demo Agent' })).toBeVisible()
    await expect(page.getByText('Site appearance & content')).toBeVisible()
    await page.screenshot({ path: 'e2e/artifacts/agent-console-v2-mobile.png', fullPage: true })

    await page.setViewportSize({ width: 1024, height: 768 })
    await expect(
      page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Capabilities' }),
    ).toBeVisible()

    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(
      page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Agent settings', exact: true }),
    ).toBeVisible()
    await expect(page.getByText('Basic information')).toBeVisible()
    await page.screenshot({ path: 'e2e/artifacts/agent-console-v2-desktop.png', fullPage: true })

    expect(consoleErrors, `unexpected console errors: ${consoleErrors.join('\n')}`).toEqual([])
  })

  test('create, kind change, knowledge link entry from config', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent')

    await page.getByRole('button', { name: 'New' }).click()
    const createDialog = page.getByRole('dialog')
    await expect(createDialog.getByRole('heading', { name: 'New agent' })).toBeVisible()
    await expect(createDialog.getByText('Name', { exact: true })).toBeVisible()
    await expect(createDialog.getByText('Code', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    const demoRow = page.getByRole('row', { name: /Demo Agent/ })
    await demoRow.getByRole('button', { name: 'More actions for Demo Agent' }).click()
    const setKindSite = page.getByRole('menuitem', { name: /Set kind.*Site|设为.*Site/i })
    await expect(setKindSite).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(/\/agent\/?$/)
    await demoRow.getByRole('button', { name: 'More actions for Demo Agent' }).click()
    await page.getByRole('menuitem', { name: /Set kind.*Site|设为.*Site/i }).click()
    await expect(page).toHaveURL(/\/agent\/?$/)

    // 知识关联入口在 Config → Knowledge spaces，不在列表行内。
    await page.goto('/agent/42/agent/config/knowledge')
    await expect(page.getByRole('heading', { name: 'Knowledge spaces' })).toBeVisible()
    await expect(page.getByText('Demo KB')).toBeVisible()
    await page.getByRole('button', { name: 'Link knowledge space' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByText(/Select knowledge spaces to link/i)).toBeVisible()
    await page.keyboard.press('Escape')
  })

  test('list row link navigation; inline controls and last-row menu do not hijack', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent')

    const demoLink = page.getByRole('link', { name: 'Demo Agent' })
    await expect(demoLink).toBeVisible()
    await demoLink.click()
    await page.waitForURL('**/agent/42/agent')
    await page.goto('/agent')

    const otherRow = page.getByRole('row', { name: /Other Agent/ })
    await expect(otherRow.getByRole('button', { name: /Debug|调试/ })).toBeVisible()
    await otherRow.getByRole('button', { name: 'More actions for Other Agent' }).click()
    await expect(page.getByRole('menuitem', { name: /Set kind|设为/i }).first()).toBeVisible()
    await expect(page).toHaveURL(/\/agent\/?$/)
    await page.keyboard.press('Escape')

    // 非交互区点击仍可进入工作区（鼠标捷径，不是唯一入口）。
    await otherRow.getByText('other-agent').click()
    await page.waitForURL('**/agent/43/agent')
  })

  test('hides AI tabs without AI permissions', async ({ page }) => {
    await loginWithMocks(page, { permissions: ['admin:agent:list'] })
    await page.goto('/agent/42/agent/settings')
    await expect(page.getByRole('heading', { name: 'Demo Agent' })).toBeVisible()
    const workspaceNav = page.getByRole('navigation', { name: 'Agent', exact: true })
    await expect(workspaceNav.getByRole('link', { name: 'Agent settings' })).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Capabilities' })).toHaveCount(0)
    await expect(workspaceNav.getByRole('link', { name: 'Debug' })).toHaveCount(0)
    await expect(workspaceNav.getByRole('link', { name: 'Runs' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Debug' })).toHaveCount(0)
  })

  test('overview model chain opens models; tools no longer hosts chain editor', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Demo Agent' })).toBeVisible()

    await page.getByRole('link', { name: 'Edit model chain' }).click()
    await page.waitForURL('**/agent/42/agent/config/models')
    await expect(
      page.getByRole('navigation', { name: 'Capabilities', exact: true }).getByRole('link', { name: 'Model chain' }),
    ).toBeVisible()
    // 配置子页标题用 chainPreset.title（Chat chain）；子导航仍用「Model chain」。
    await expect(page.getByRole('heading', { name: 'Chat chain' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save' }).first()).toBeVisible()

    await page.getByRole('link', { name: 'Skills / MCP' }).click()
    await page.waitForURL('**/agent/42/agent/config/tools')
    await expect(page.getByRole('heading', { name: 'Chat chain' })).toHaveCount(0)
    await expect(page.getByText('Chain template')).toHaveCount(0)
    await expect(page.getByText(/Runtime|MCP/i).first()).toBeVisible()
  })

  test('config root and nav respect first accessible page by permission', async ({ page }) => {
    await loginWithMocks(page, {
      permissions: [
        'admin:agent:list',
        'admin:ai-prompt:read',
        'admin:ai-kb:list',
        'admin:ai-conversation:list',
      ],
    })

    await page.goto('/agent/42/agent/config')
    await page.waitForURL('**/agent/42/agent/config/prompt')
    const configNav = page.getByRole('navigation', { name: 'Capabilities', exact: true })
    await expect(configNav.getByRole('link', { name: 'Model chain' })).toHaveCount(0)
    await expect(configNav.getByRole('link', { name: 'Prompt' })).toBeVisible()
    await expect(configNav.getByRole('link', { name: 'Knowledge spaces' })).toBeVisible()
    await expect(configNav.getByRole('link', { name: 'Skills / MCP' })).toBeVisible()

    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Capabilities' }).click()
    await page.waitForURL('**/agent/42/agent/config/prompt')

    // models 路由级权限不足 → ForbiddenPage（非整页内联 noPermission 文案）
    await page.goto('/agent/42/agent/config/models')
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  })
})
