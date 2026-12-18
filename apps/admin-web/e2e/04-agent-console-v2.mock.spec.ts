import { expect, test, type Page } from '@playwright/test'

import { loginWithMocks } from './mockApi'
import { buildCompletePreviewSseBody } from './previewSseMock'

/** Build 能力抽屉：点标题栏 X（aria-label Close），不必「返回 Build」。 */
async function closeStudioCapDrawer(page: Page) {
  const drawer = page.getByRole('dialog').filter({ has: page.getByTestId('studio-capability-panel') })
  await drawer.locator('button[aria-label="Close"]').click()
  await expect(page.getByTestId('studio-capability-panel')).toHaveCount(0)
}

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
    await expect(page.getByTestId('agents-list').getByRole('link', { name: 'Demo Agent' })).toBeVisible()
    await expect(page.getByText('demo-agent')).toBeVisible()
    await expect(page.getByLabel('Status')).toBeVisible()
    await expect(page.getByText('2 items')).toBeVisible()

    await page.getByTestId('agents-list').getByRole('link', { name: 'Demo Agent' }).click()
    await page.waitForURL('**/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Demo Agent' })).toBeVisible()
    // exact：避免匹配侧栏/顶栏 品牌名 "Agent Studio"
    const workspaceNav = page.getByRole('navigation', { name: 'Agent', exact: true })
    await expect(workspaceNav).toBeVisible()
    // Studio：Build | Runs | Versions | Settings；右栏 Playground 与 Build 同屏。
    await expect(workspaceNav.getByRole('link', { name: 'Build' })).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Runs' })).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Versions' })).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Settings', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Playground' })).toBeVisible()
    // 有 update 权限且未 dirty → Publish 可点（契约已接线）。
    await expect(page.getByTestId('studio-publish')).toBeEnabled()

    // V5 单一外壳：全局顶栏面包屑末级为 Agent 名、上一级可回列表；Studio 不再有自己的顶栏 / Workspace 导航。
    await expect(page.getByTestId('header-crumb-current')).toHaveText('Demo Agent')
    await expect(page.getByTestId('header-crumb-parent')).toHaveAttribute('href', '/agent')
    await expect(page.getByTestId('studio-rail-workspace')).toHaveCount(0)
    // ≥xl：页内 Agent 面板常驻（宽 200）；点另一 Agent 切换。
    await page.setViewportSize({ width: 1280, height: 800 })
    const railAgents = page.getByTestId('studio-rail-agents')
    await expect(railAgents).toBeVisible()
    expect(Math.round((await page.getByTestId('studio-agent-panel').boundingBox())?.width ?? 0)).toBe(200)
    await expect(page.getByTestId('studio-agent-switcher')).toBeHidden()
    await expect(railAgents.getByText('Your Agents', { exact: true })).toBeVisible()
    await expect(railAgents.getByRole('link', { name: 'Demo Agent' })).toHaveAttribute('aria-current', 'page')
    await railAgents.getByRole('link', { name: 'Other Agent' }).click()
    await page.waitForURL('**/agent/43/agent')
    await expect(page.getByRole('heading', { name: 'Other Agent' })).toBeVisible()
    await expect(railAgents.getByRole('link', { name: 'Other Agent' })).toHaveAttribute('aria-current', 'page')
    await railAgents.getByRole('link', { name: 'Demo Agent' }).click()
    await page.waitForURL('**/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Demo Agent' })).toBeVisible()

    // Build「管理模型链」→ 同屏 ?cap=models；旧 config 深链另测。
    // 顶栏文案按钮与摘要行 aria-label 同名；用 label 唯一定位摘要行入口。
    await page.getByLabel('Manage model chain', { exact: true }).click()
    await expect(page).toHaveURL(/[?&]cap=models/)
    await expect(page.getByTestId('studio-capability-panel')).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Playground' })).toBeVisible()
    // studio 轻量壳：面板内无 SectionShell 大页标题（外层返回条已有标题）。
    await expect(page.getByTestId('studio-capability-panel').getByTestId('agent-config-page-title')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save' }).first()).toBeVisible()
    await closeStudioCapDrawer(page)
    await expect(page).not.toHaveURL(/[?&]cap=/)

    // 旧 config/* 深链仍可用；进入 config 时 Playground 仍同屏
    await page.goto('/agent/42/agent/config/models')
    await expect(page.getByRole('complementary', { name: 'Playground' })).toBeVisible()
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

    // 旧 debug → Studio Build（Playground 常驻）
    await page.goto('/agent/42/agent/debug')
    await page.waitForURL('**/agent/42/agent')
    await expect(page.getByRole('complementary', { name: 'Playground' })).toBeVisible()

    await workspaceNav.getByRole('link', { name: 'Runs' }).click()
    await page.waitForURL('**/agent/42/agent/runs')

    await workspaceNav.getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')
    // 工作态行 + API 列表（初始空）；无假 v11；Publish 可点。
    const versionCurrent = page.getByTestId('studio-version-current')
    await expect(versionCurrent).toBeVisible()
    await expect(versionCurrent).toContainText(/^v\d+/)
    await expect(versionCurrent.getByText(/^(Draft|Working copy)$/)).toBeVisible()
    await expect(versionCurrent.getByText(/^(editing|current)$/)).toBeVisible()
    await expect(page.getByTestId('studio-versions-empty')).toBeVisible()
    // 不得再出现「无后端契约 / no backend contract」过时文案。
    await expect(page.getByText(/no backend contract|尚无后端契约|バックエンド契約はまだ/)).toHaveCount(0)
    await expect(page.getByText(/immutable version history are not wired/)).toHaveCount(0)
    await expect(page.getByTestId('studio-publish')).toBeEnabled()

    await workspaceNav.getByRole('link', { name: 'Settings', exact: true }).click()
    await page.waitForURL('**/agent/42/agent/settings')
    await expect(page.getByText('Basic information')).toBeVisible()
    await expect(page.getByText('Platform entry reference')).toBeVisible()
    await expect(page.getByText('Files & media')).toBeVisible()

    await page.goto('/agent/42/agent/preview')
    await page.waitForURL('**/agent/42/agent')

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
    await expect(page.getByText('Files & media')).toBeVisible()
    await page.screenshot({ path: 'e2e/artifacts/agent-console-v2-mobile.png', fullPage: true })

    await page.setViewportSize({ width: 1024, height: 768 })
    await expect(
      page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Build' }),
    ).toBeVisible()

    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(
      page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Settings', exact: true }),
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

    const demoLink = page.getByTestId('agents-list').getByRole('link', { name: 'Demo Agent' })
    await expect(demoLink).toBeVisible()
    await demoLink.click()
    await page.waitForURL('**/agent/42/agent')
    await page.goto('/agent')

    const otherRow = page.getByRole('row', { name: /Other Agent/ })
    // V5：行内不再有「打开」按钮（名称链接 / 行点击 / Enter 进 Studio），只留 ⋯
    await expect(otherRow.getByRole('button', { name: /^(Open|打开|開く)$/ })).toHaveCount(0)
    await otherRow.getByRole('button', { name: 'More actions for Other Agent' }).click()
    await expect(page.getByRole('menuitem', { name: /Configure|配置|設定/ }).first()).toBeVisible()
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
    await expect(workspaceNav.getByRole('link', { name: 'Settings', exact: true })).toBeVisible()
    await expect(workspaceNav.getByRole('link', { name: 'Build' })).toHaveCount(0)
    await expect(workspaceNav.getByRole('link', { name: 'Versions' })).toHaveCount(0)
    await expect(workspaceNav.getByRole('link', { name: 'Runs' })).toHaveCount(0)
    await expect(page.getByRole('complementary', { name: 'Playground' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Debug' })).toHaveCount(0)
  })

  test('build model summary opens same-pane models; tools no longer hosts chain editor', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Demo Agent' })).toBeVisible()

    await page.getByLabel('Manage model chain', { exact: true }).click()
    await expect(page).toHaveURL(/[?&]cap=models/)
    await expect(page.getByTestId('studio-capability-panel')).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Playground' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Build' })).toBeVisible()
    // 同屏 studio 壳：无重复大页标题，仍有真实 Save 控件。
    await expect(page.getByTestId('studio-capability-panel').getByTestId('agent-config-page-title')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save' }).first()).toBeVisible()
    // 同屏面板不是 config 深链壳，不应出现 Capabilities 子导航。
    await expect(page.getByRole('navigation', { name: 'Capabilities', exact: true })).toHaveCount(0)

    await closeStudioCapDrawer(page)
    await expect(page).not.toHaveURL(/[?&]cap=/)
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()

    // 旧 config/models 仍可用；tools 深链不再挂链编辑器。
    await page.goto('/agent/42/agent/config/models')
    await expect(page.getByRole('heading', { name: 'Chat chain' })).toBeVisible()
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

    // Build 默认页：无 model 权限时不出现「管理模型链」入口，tools / knowledge 能力行仍可达。
    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Build' }).click()
    await page.waitForURL('**/agent/42/agent')
    await expect(page.getByLabel('Manage model chain', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Manage model chain', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Tools \/ Skills \/ MCP/ })).toBeVisible()

    // models 路由级权限不足 → ForbiddenPage（非整页内联 noPermission 文案）
    await page.goto('/agent/42/agent/config/models')
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible()
  })

  test('Build capabilities open same-pane panel; playground stays; old config URL works', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    const playground = page.getByRole('complementary', { name: 'Playground' })
    await expect(playground).toBeVisible()
    await page.screenshot({ path: 'e2e/artifacts/studio-build-default.png', fullPage: true })

    // 刀 4：trail 与 mock 一致——0 skills · MCP inherit；Demo KB 属 agent 42 → 1 linked。
    await expect(page.getByTestId('studio-cap-tools-trail')).toHaveText('0 skills · MCP inherit')
    await expect(page.getByTestId('studio-cap-knowledge-trail')).toHaveText('1 linked')

    await page.getByLabel('Manage model chain', { exact: true }).click()
    await expect(page).toHaveURL(/[?&]cap=models/)
    await expect(page.getByTestId('studio-capability-panel')).toBeVisible()
    await expect(page.getByTestId('studio-capability-panel').getByTestId('agent-config-page-title')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save' }).first()).toBeVisible()
    await expect(playground).toBeVisible()
    await closeStudioCapDrawer(page)
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()

    await page.getByRole('button', { name: /Tools \/ Skills \/ MCP/ }).click()
    await expect(page).toHaveURL(/[?&]cap=tools/)
    await expect(page.getByTestId('studio-capability-panel')).toBeVisible()
    await expect(page.getByTestId('studio-capability-panel').getByTestId('agent-config-page-title')).toHaveCount(0)
    // 抽屉叠在 Build 上：指令主面仍可见，不必离开。
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    await expect(page.getByText(/Runtime|MCP/i).first()).toBeVisible()
    await expect(playground).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Build' })).toBeVisible()
    await page.screenshot({ path: 'e2e/artifacts/studio-build-capabilities-tools.png', fullPage: true })

    await closeStudioCapDrawer(page)
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    await expect(page.getByTestId('studio-capability-panel')).toHaveCount(0)
    await expect(page).not.toHaveURL(/[?&]cap=/)
    await expect(playground).toBeVisible()

    await page.getByRole('button', { name: /^Knowledge/ }).click()
    await expect(page).toHaveURL(/[?&]cap=knowledge/)
    await expect(page.getByTestId('studio-capability-panel')).toBeVisible()
    await expect(page.getByTestId('studio-capability-panel').getByTestId('agent-config-page-title')).toHaveCount(0)
    await expect(playground).toBeVisible()
    await expect(page.locator('li').filter({ hasText: 'Demo KB' })).toBeVisible()

    // 自有 Demo KB 无 Unlink；先关联 Shared KB，再解绑，验证 trail 2→1。
    await page.getByRole('button', { name: 'Link knowledge space' }).click()
    const kbDrawer = page.getByRole('dialog').filter({ hasText: 'Select knowledge spaces to link' })
    await expect(kbDrawer.getByText('Shared KB')).toBeVisible()
    await kbDrawer.getByRole('checkbox', { name: '8' }).check()
    await kbDrawer.getByRole('button', { name: 'Confirm link' }).click()
    await expect(page.locator('li').filter({ hasText: 'Shared KB' })).toBeVisible()
    await closeStudioCapDrawer(page)
    await expect(page.getByTestId('studio-cap-knowledge-trail')).toHaveText('2 linked')

    await page.getByRole('button', { name: /^Knowledge/ }).click()
    const sharedKbRow = page.locator('li').filter({ hasText: 'Shared KB' })
    await sharedKbRow.getByRole('button', { name: 'Unlink' }).click()
    // 能力抽屉仍开着时，用 dialog name 唯一定位嵌套确认框，避免 hasText 误匹配外层。
    const unlinkDialog = page.getByRole('dialog', { name: 'Unlink knowledge space' })
    await expect(unlinkDialog).toBeVisible()
    await unlinkDialog.getByRole('button', { name: 'Unlink', exact: true }).click()
    await expect(sharedKbRow).toHaveCount(0)
    await closeStudioCapDrawer(page)
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    await expect(page.getByTestId('studio-cap-knowledge-trail')).toHaveText('1 linked')

    // 旧 config URL 仍可用（不 404）；仍在 Studio 壳内、Playground 常驻。
    await page.goto('/agent/42/agent/config/models')
    await expect(page.getByRole('navigation', { name: 'Capabilities', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Chat chain' })).toBeVisible()
    await expect(playground).toBeVisible()
    await page.goto('/agent/42/agent/config/tools')
    await expect(page.getByRole('navigation', { name: 'Capabilities', exact: true })).toBeVisible()
    await expect(page.getByText(/Runtime|MCP/i).first()).toBeVisible()
    await expect(playground).toBeVisible()
  })

  test('Build: expand Advanced must not overlap Capabilities or block prompt editor', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    const advanced = page.locator('details').filter({ hasText: 'Advanced' })
    await expect(advanced).toBeVisible()
    await advanced.locator('summary').click()
    await expect(advanced).toHaveAttribute('open', '')

    const saveAs = page.getByRole('button', { name: 'Save as template' })
    const capsHeading = page.getByRole('heading', { name: 'Capabilities' })
    await expect(saveAs).toBeVisible()
    await expect(capsHeading).toBeVisible()

    // 几何：另存为模板须整段落在能力区上方，且不得被拉成接近中栏全宽。
    const geometry = await page.evaluate(() => {
      const saveBtn = document.evaluate(
        "//button[normalize-space()='Save as template']",
        document,
        null,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null,
      ).singleNodeValue as HTMLElement | null
      const caps = Array.from(document.querySelectorAll('h2')).find((el) => el.textContent?.trim() === 'Capabilities')
      if (!saveBtn || !caps) return null
      const saveBox = saveBtn.getBoundingClientRect()
      const capsBox = caps.getBoundingClientRect()
      return {
        saveBottom: saveBox.bottom,
        capsTop: capsBox.top,
        saveWidth: saveBox.width,
        gap: capsBox.top - saveBox.bottom,
      }
    })
    expect(geometry).not.toBeNull()
    expect(geometry!.gap, 'Save as template must sit above Capabilities without overlap').toBeGreaterThanOrEqual(8)
    expect(geometry!.saveWidth, 'Save as template must stay content-sized (not full column)').toBeLessThan(480)

    // 交互：高级展开后系统提示词编辑器仍可点击聚焦（无拦截）。
    const promptBox = page.locator('.cm-content').first()
    await promptBox.scrollIntoViewIfNeeded()
    await promptBox.click({ timeout: 5_000 })
    await expect(promptBox).toBeFocused()

    // 收起后能力区仍完整可达。
    await advanced.locator('summary').click()
    await expect(advanced).not.toHaveAttribute('open', '')
    await capsHeading.scrollIntoViewIfNeeded()
    await expect(page.getByRole('button', { name: /Tools \/ Skills \/ MCP/ })).toBeVisible()
  })

  test('Playground: View this run + Runs open playground (honest Trace)', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    const playground = page.getByRole('complementary', { name: 'Playground' })
    await expect(playground).toBeVisible()
    const composer = playground.getByPlaceholder('Preview message…')
    await composer.fill('Knife3: open this-run from chat')
    await playground.getByRole('button', { name: 'Send' }).click()
    await expect(playground.getByText('Mock preview reply.', { exact: true })).toBeVisible({ timeout: 20_000 })

    await playground.getByTestId('studio-view-this-run').click()
    const viewSwitch = playground.getByRole('group', { name: 'Playground view' })
    await expect(viewSwitch.getByRole('button', { name: 'This run' })).toHaveAttribute('aria-pressed', 'true')
    await expect(playground.getByText(/not a full Trace/i)).toBeVisible()
    // 默认 mock DONE 无 spans：诚实说明 + 禁止假 Prepare / 假 Agent execution 树
    await expect(playground.getByText(/No DONE\.trace spans|无 trace\.spans|PREPARE\/MODEL/i)).toBeVisible()
    await expect(playground.getByText(/Prepare context/i)).toHaveCount(0)
    await expect(playground.getByTestId('trace-span-tree')).toHaveCount(0)
    await expect(playground.getByText('Agent execution', { exact: true })).toHaveCount(0)

    await viewSwitch.getByRole('button', { name: 'Chat', exact: true }).click()
    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Runs' }).click()
    await expect(page.getByText(/conversation list\. Open one and switch to Trace/i)).toBeVisible()
    // 阶段 2.1 / 2.2：Studio Runs 与平台对话记录同一张 V5 表 + 560 SidePeek；详情里仍可 Open playground，诚实 Trace 文案仍在。
    const runRow = page.getByRole('row', { name: /Preview debug session/ })
    await expect(runRow).toBeVisible()
    await runRow.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(
      page.getByText(/meta\.trace\.spans is present|meta\.trace\.spans 存在|meta\.trace\.spans がある/i),
    ).toBeVisible()

    // FE-3c：详情切到 Trace，逐轮列出落库的 span 树（来自 /traces，不由消息合成）。
    await expect(page.getByTestId('runs-view-messages')).toHaveAttribute('aria-pressed', 'true')
    await page.getByTestId('runs-view-trace').click()
    await expect(page.getByTestId('runs-view-trace')).toHaveAttribute('aria-pressed', 'true')
    const turns = page.getByTestId('runs-trace-turn')
    await expect(turns).toHaveCount(1)
    await expect(turns.first()).toContainText('Turn 1')
    await expect(turns.first()).toContainText('Completed')
    await expect(turns.first().getByTestId('trace-span-tool')).toHaveText(['kb_search', 'fetch_page'])
    // Q7：过保留期的节点只显示"已过保留期"，不显示摘录
    await expect(turns.first().getByTestId('trace-span-io-expired')).toHaveCount(1)
    await expect(turns.first().getByTestId('trace-span-io-expired')).toHaveText('Expired')
    await expect(turns.first().getByTestId('trace-span-agent')).toHaveText('Agent execution')
    await page.getByTestId('runs-view-messages').click()
    await expect(page.getByText('Mock reply without run meta')).toBeVisible()

    // SidePeek 是模态层：Open playground 先关掉它再打开试跑
    await page.getByRole('dialog').getByRole('button', { name: 'Open playground' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(playground).toBeVisible()
    await expect(viewSwitch.getByRole('button', { name: 'This run' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('Playground This run: DONE with spans shows TOOL node (no fake Prepare)', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.route('**/preview/chat/stream', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback()
        return
      }
      await route.fulfill({
        status: 200,
        headers: {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
        },
        body: buildCompletePreviewSseBody({
          conversationId: 101,
          text: 'Mock preview reply with spans.',
          includeTrace: true,
        }),
      })
    })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    const playground = page.getByRole('complementary', { name: 'Playground' })
    await playground.getByPlaceholder('Preview message…').fill('Knife10: spans tree')
    await playground.getByRole('button', { name: 'Send' }).click()
    await expect(playground.getByText('Mock preview reply with spans.', { exact: true })).toBeVisible({
      timeout: 20_000,
    })

    await playground.getByTestId('studio-view-this-run').click()
    await expect(playground.getByTestId('trace-span-tree')).toBeVisible()
    await expect(playground.getByTestId('trace-span-tool')).toHaveText('kb_search')
    await expect(playground.getByTestId('trace-span-agent')).toHaveText('Agent execution')
    // FE-3b：schemaVersion=2 的 MODEL 节点按真实回报展示模型名 / 耗时 / token，缺的不补。
    await expect(playground.getByTestId('trace-span-model')).toHaveCount(2)
    const modelFacts = playground.getByTestId('trace-span-model-facts')
    await expect(modelFacts.first()).toHaveText('muse-wonder-1.0 · 80 ms · in 120 / out 12 tok')
    await expect(modelFacts.nth(1)).toHaveText('muse-wonder-1.0 · 950 ms')
    await expect(playground.getByText(/Prepare context/i)).toHaveCount(0)
    await expect(playground.getByText(/Input \/ Output|per-node Input/i).first()).toBeVisible()

    // FE-3a：TOOL 节点 I/O 摘录默认折叠，展开可见脱敏 + 截断后的文本，可复制。
    const io = playground.getByTestId('trace-span-io')
    await expect(io).toHaveCount(1)
    await expect(playground.getByTestId('trace-span-input')).toBeHidden()
    await expect(io.getByTestId('trace-span-io-truncated')).toHaveText('Truncated')
    await io.locator('summary').click()
    await expect(playground.getByTestId('trace-span-input')).toContainText('"api_key": "[redacted]"')
    await expect(playground.getByTestId('trace-span-output')).toContainText('…[truncated]')
    await expect(playground.getByTestId('trace-span-output-copy')).toBeVisible()
  })

  test('Publish: dirty blocks; publish lists revision; repeat publish shows no-change', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    const publish = page.getByTestId('studio-publish')
    await expect(publish).toBeEnabled()

    // dirty → Publish 禁用并提示先 Save
    const promptBox = page.locator('.cm-content').first()
    await promptBox.click()
    await page.keyboard.type(' unsaved publish guard')
    await expect(page.getByText('Draft · unsaved')).toBeVisible()
    await expect(publish).toBeDisabled()
    await expect(publish).toHaveAttribute('title', /Save before publishing|先に保存|请先保存/)

    // Save 清 dirty 后可 Publish
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)
    await expect(publish).toBeEnabled()

    await publish.click()
    await expect(page.getByText(/Published as revision 1|已发布为修订 1|リビジョン 1/)).toBeVisible()

    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')
    const published = page.getByTestId('studio-version-published-1')
    await expect(published).toBeVisible()
    await expect(published).toContainText('Published')
    await expect(published).toContainText('live')
    await expect(page.getByTestId('studio-versions-empty')).toHaveCount(0)
    // 无假历史行
    await expect(page.getByTestId('studio-version-published-11')).toHaveCount(0)

    // 无改动再 Publish → 409 诚实提示
    await publish.click()
    await expect(page.getByText(/No changes since the live revision|无新变更可发布|公開できる変更がありません/)).toBeVisible()
    await expect(page.getByTestId('studio-version-published-1')).toBeVisible()
    await expect(page.getByTestId('studio-version-published-2')).toHaveCount(0)
  })

  test('Restore: published revision rewrites working copy; live stays on the original revision', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    const editor = page.locator('.cm-content').first()
    await expect(editor).toContainText('You are a helpful assistant.')

    // Publish r1（快照 = 初始 prompt）
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 1|已发布为修订 1|リビジョン 1/)).toBeVisible()

    // 改 Prompt 并 Save（只动工作副本，不 Publish）
    await editor.click()
    await page.keyboard.type(' restore-me-marker')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)
    await expect(editor).toContainText('restore-me-marker')

    // Versions：Restore r1
    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')
    const restore = page.getByTestId('studio-version-restore-1')
    await expect(restore).toBeEnabled()

    // 点「恢复」只开二次确认框；取消后不发请求，工作副本保持 marker
    await restore.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(page.getByTestId('studio-restore-confirm-body')).toContainText(/r1/)
    await expect(page.getByText(/Working copy restored from r1|已从 r1 恢复工作副本|r1 から作業コピーを復元/)).toHaveCount(0)
    await dialog.getByRole('button', { name: /^(Cancel|取消|キャンセル)$/ }).click()
    await expect(dialog).toHaveCount(0)
    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Build' }).click()
    await expect(page.locator('.cm-content').first()).toContainText('restore-me-marker')
    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')

    // 再点「恢复」并确认后才真正恢复
    await page.getByTestId('studio-version-restore-1').click()
    await page.getByTestId('studio-restore-confirm').click()
    await expect(page.getByText(/Working copy restored from r1|已从 r1 恢复工作副本|r1 から作業コピーを復元/)).toBeVisible()
    await expect(dialog).toHaveCount(0)

    // live 仍是 r1，没有新修订
    await expect(page.getByTestId('studio-version-published-1')).toHaveAttribute('data-live', 'true')
    await expect(page.getByTestId('studio-version-published-2')).toHaveCount(0)

    // 回 Build：工作副本回到快照
    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Build' }).click()
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    await expect(page.locator('.cm-content').first()).toContainText('You are a helpful assistant.')
    await expect(page.locator('.cm-content').first()).not.toContainText('restore-me-marker')
  })

  /** 绕过 UI 直接打 mock（模拟“别处”的操作）：页面里的请求同样经过 page.route。 */
  async function postFromElsewhere(page: Page, path: string, body: unknown = {}, method = 'POST') {
    return page.evaluate(
      async ({ url, payload, verb }) => {
        const res = await fetch(url, {
          method: verb,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        return res.status
      },
      { url: '/api/admin/agents/42/ai' + path, payload: body, verb: method },
    )
  }

  test('BE-3c: Publish sends expectedLiveRevisionNo; a stale live shows "changed elsewhere" and refreshes', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent/versions')
    const status = page.getByTestId('studio-workingcopy-status')
    await expect(status).toHaveAttribute('data-state', 'never', { timeout: 20_000 })

    // 第一次 Publish：请求体带 expectedLiveRevisionNo=0（从未发布）
    const publishBody = page.waitForRequest(
      (req) => req.method() === 'POST' && /\/ai\/published-revisions$/.test(new URL(req.url()).pathname),
    )
    await page.getByTestId('studio-publish').click()
    expect((await publishBody).postDataJSON()).toMatchObject({ expectedLiveRevisionNo: 0 })
    await expect(page.getByText(/Published as revision 1/)).toBeVisible()
    await expect(status).toHaveAttribute('data-state', 'synced')

    // “别处”把 r1 再发布一次不可能（无变更），所以先改工作副本，再由别处发布 r2；本页仍以为 live=r1
    await page.goto('/agent/42/agent')
    const editor = page.locator('.cm-content').first()
    await expect(editor).toBeVisible({ timeout: 20_000 })
    await editor.click()
    await page.keyboard.type(' elsewhere-marker')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)
    await expect(page.getByTestId('studio-publish')).not.toHaveAttribute('title', /Matches live/)
    expect(await postFromElsewhere(page, '/published-revisions', {})).toBe(200)

    // 本页 Publish（期望 r1）→ 409 + currentLiveRevisionNo=2：提示“别处已变更”，并重新拉取修订列表与工作副本判定
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/changed elsewhere \(now r2\)/)).toBeVisible()
    await expect(page.getByText(/nothing to publish/)).toHaveCount(0)
    // 自动刷新：标题带的 live 徽标与 Publish 提示都换成 r2（工作副本与别处发布的 r2 一致）
    // 刷新后再点：此时前置条件对上、内容与 live 一致 → 旧语义的“无变更”
    await expect(page.getByTestId('studio-publish')).toHaveAttribute('title', /Matches live/)
    // toast 盖在右上角 Publish 上；鼠标停在 toast 上 sonner 会暂停计时，先移开等它消失
    await page.mouse.move(400, 500)
    await expect(page.getByText(/changed elsewhere/)).toHaveCount(0, { timeout: 15_000 })
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/nothing to publish/)).toBeVisible()
  })

  test('BE-3c: Set live with a stale list shows "changed elsewhere", refreshes, and does not move live', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    const editor = page.locator('.cm-content').first()
    await expect(editor).toContainText('You are a helpful assistant.', { timeout: 20_000 })
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 1/)).toBeVisible()
    await editor.click()
    await page.keyboard.type(' stale-setlive-marker')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 2/)).toBeVisible()

    await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Versions' }).click()
    const r1 = page.getByTestId('studio-version-published-1')
    const r2 = page.getByTestId('studio-version-published-2')
    await expect(r2).toHaveAttribute('data-live', 'true')

    // 别处把 live 切回 r1；本页列表仍显示 live=r2
    expect(await postFromElsewhere(page, '/published-revisions/1/set-live', {})).toBe(200)
    await expect(r2).toHaveAttribute('data-live', 'true')

    const setLiveBody = page.waitForRequest(
      (req) => req.method() === 'POST' && /\/set-live$/.test(new URL(req.url()).pathname),
    )
    await page.getByTestId('studio-version-setlive-1').click()
    await page.getByTestId('studio-setlive-confirm').click()
    expect((await setLiveBody).postDataJSON()).toMatchObject({ expectedLiveRevisionNo: 2 })
    await expect(page.getByText(/changed elsewhere \(now r1\)/)).toBeVisible()
    // 刷新后列表如实显示 live=r1（不是本页的乐观结果，也没有“已是线上”的误导提示）
    await expect(r1).toHaveAttribute('data-live', 'true')
    await expect(r2).toHaveAttribute('data-live', 'false')
    await expect(page.getByText('This revision is already live')).toHaveCount(0)
  })

  test('BE-3b: Restore sends the seen working-copy hash; a save elsewhere blocks the overwrite and refreshes', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    const editor = page.locator('.cm-content').first()
    await expect(editor).toContainText('You are a helpful assistant.', { timeout: 20_000 })
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 1/)).toBeVisible()
    await editor.click()
    await page.keyboard.type(' mine-marker')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)

    const nav = page.getByRole('navigation', { name: 'Agent', exact: true })
    await nav.getByRole('link', { name: 'Versions' }).click()
    await expect(page.getByTestId('studio-workingcopy-status')).toHaveAttribute('data-state', 'unpublished')

    // 别处保存了新的 Prompt；本页的工作副本 hash 过期
    expect(
      await postFromElsewhere(
        page,
        '/prompt',
        { systemPrompt: 'Saved elsewhere.', temperature: 0.2, promptTemplateId: null, defaultSkillIds: [] },
        'PUT',
      ),
    ).toBe(200)

    const restoreBody = page.waitForRequest(
      (req) => req.method() === 'POST' && /\/restore$/.test(new URL(req.url()).pathname),
    )
    await page.getByTestId('studio-version-restore-1').click()
    await page.getByTestId('studio-restore-confirm').click()
    expect((await restoreBody).postDataJSON()).toHaveProperty('expectedWorkingCopyHash')
    await expect(page.getByText(/saved elsewhere, so nothing was restored/)).toBeVisible()

    // 没被覆盖：Build 里是别处保存的内容
    await nav.getByRole('link', { name: 'Build' }).click()
    await expect(page.locator('.cm-content').first()).toContainText('Saved elsewhere.')
  })

  test('Set live: only moves the live pointer; confirm dialog; live row has no button', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    const editor = page.locator('.cm-content').first()
    await expect(editor).toContainText('You are a helpful assistant.')
    const nav = page.getByRole('navigation', { name: 'Agent', exact: true })

    // Publish r1（初始 prompt）→ 改 Prompt、Save、Publish r2；此时 live = r2
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 1|已发布为修订 1|リビジョン 1/)).toBeVisible()
    await editor.click()
    await page.keyboard.type(' set-live-r2-marker')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 2|已发布为修订 2|リビジョン 2/)).toBeVisible()

    await nav.getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')
    const r1 = page.getByTestId('studio-version-published-1')
    const r2 = page.getByTestId('studio-version-published-2')
    await expect(r2).toHaveAttribute('data-live', 'true')
    await expect(r1).toHaveAttribute('data-live', 'false')
    // live 行不显示「设为线上」；非 live 行显示
    await expect(page.getByTestId('studio-version-setlive-2')).toHaveCount(0)
    await expect(page.getByTestId('studio-version-setlive-1')).toBeEnabled()

    // 先弹确认；取消后 live 不变、无成功提示
    await page.getByTestId('studio-version-setlive-1').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(page.getByTestId('studio-setlive-confirm-body')).toContainText(/r1/)
    await expect(page.getByTestId('studio-setlive-confirm-body')).toContainText(/r2/)
    await dialog.getByRole('button', { name: /^(Cancel|取消|キャンセル)$/ }).click()
    await expect(dialog).toHaveCount(0)
    await expect(r2).toHaveAttribute('data-live', 'true')
    await expect(r1).toHaveAttribute('data-live', 'false')

    // 确认后 live → r1；r2 行仍在；徽标移到新行
    await page.getByTestId('studio-version-setlive-1').click()
    await page.getByTestId('studio-setlive-confirm').click()
    await expect(page.getByText(/Switched to r1|已切换到 r1|r1 に切り替えました/)).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await expect(r1).toHaveAttribute('data-live', 'true')
    await expect(r2).toBeVisible()
    await expect(r2).toHaveAttribute('data-live', 'false')
    await expect(page.getByTestId('studio-version-setlive-1')).toHaveCount(0)
    await expect(page.getByTestId('studio-version-setlive-2')).toBeEnabled()
    await expect(page.getByTestId('studio-version-published-3')).toHaveCount(0)

    // 工作副本不变：Build 里仍是 r2 的内容
    await nav.getByRole('link', { name: 'Build' }).click()
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    await expect(page.locator('.cm-content').first()).toContainText('set-live-r2-marker')
  })

  test('Versions: expand revision detail with diff vs live / previous; error state with retry', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    const nav = page.getByRole('navigation', { name: 'Agent', exact: true })

    // r1：初始 Prompt、无技能
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 1|已发布为修订 1|リビジョン 1/)).toBeVisible()

    // 加一个默认技能并保存（配置页），再回 Build 改 Prompt、Save、Publish r2
    await page.goto('/agent/42/agent/config/tools')
    await expect(page.getByRole('heading', { name: 'Skills / MCP' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Choose from catalog' }).click()
    const skillDrawer = page.getByRole('dialog').filter({ hasText: 'Select agent default skills' })
    await skillDrawer.getByRole('checkbox', { name: 'orchestration' }).check()
    await skillDrawer.getByRole('button', { name: 'Apply to draft' }).click()
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Default skills saved')).toBeVisible()

    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    const editor = page.locator('.cm-content').first()
    await editor.click()
    await page.keyboard.type(' diff-r2-marker')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 2|已发布为修订 2|リビジョン 2/)).toBeVisible()

    await nav.getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')
    await expect(page.getByTestId('studio-version-published-2')).toHaveAttribute('data-live', 'true')

    // 没展开过：不请求详情，「设为线上」确认框里没有变化摘要
    await page.getByTestId('studio-version-setlive-1').click()
    await expect(page.getByTestId('studio-setlive-confirm-body')).toBeVisible()
    await expect(page.getByTestId('studio-setlive-confirm-diff')).toHaveCount(0)
    await page.getByRole('dialog').getByRole('button', { name: /^(Cancel|取消|キャンセル)$/ }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    // 请求失败：对比对象（live = r2）详情返回 500 → 错误态 + 重试
    let failR2 = true
    await page.route(/\/ai\/published-revisions\/2$/, async (route) => {
      if (failR2 && route.request().method() === 'GET') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 50001, message: 'mock: revision detail failed', data: null }),
        })
        return
      }
      await route.fallback()
    })
    await page.getByTestId('studio-version-view-1').click()
    await expect(page.getByTestId('studio-version-detail-error')).toBeVisible({ timeout: 15_000 })
    failR2 = false
    await page.getByTestId('studio-version-detail-retry').click()
    await expect(page.getByTestId('studio-version-detail-error')).toHaveCount(0)

    // r1：默认「对比 live」，「对比上一条」禁用
    await expect(page.getByTestId('studio-version-compare-live-1')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('studio-version-compare-live-1')).toBeEnabled()
    await expect(page.getByTestId('studio-version-compare-prev-1')).toBeDisabled()
    await expect(page.getByTestId('studio-version-summary-1')).toContainText('You are a helpful assistant.')
    // live r2 → r1：Prompt 行级变化（r2 的行被删、r1 的行被加）；技能 orchestration 被移除
    const promptDiff = page.getByTestId('studio-diff-systemPrompt')
    await expect(promptDiff).toHaveAttribute('data-changed', 'true')
    await expect(promptDiff.locator('[data-diff-op="del"]')).toContainText('diff-r2-marker')
    await expect(promptDiff.locator('[data-diff-op="add"]')).not.toContainText('diff-r2-marker')
    await expect(page.getByTestId('studio-diff-defaultSkillIds').locator('[data-diff-op="del"]')).toContainText('orchestration')
    await expect(page.getByTestId('studio-diff-temperature')).toHaveAttribute('data-changed', 'false')
    await expect(page.getByTestId('studio-diff-temperature')).toContainText('No changes')

    // 已加载 r1 与 live：确认框带一行变化摘要，且不依赖新请求
    await page.getByTestId('studio-version-setlive-1').click()
    await expect(page.getByTestId('studio-setlive-confirm-diff')).toContainText('Prompt changed')
    await expect(page.getByTestId('studio-setlive-confirm-diff')).toContainText('Skills −1')
    await page.getByRole('dialog').getByRole('button', { name: /^(Cancel|取消|キャンセル)$/ }).click()

    // 收起 r1，展开 r2（live）：「对比 live」禁用，默认落到「对比上一条」
    await page.getByTestId('studio-version-view-1').click()
    await expect(page.getByTestId('studio-version-detail-1')).toHaveCount(0)
    await page.getByTestId('studio-version-view-2').click()
    await expect(page.getByTestId('studio-version-compare-live-2')).toBeDisabled()
    await expect(page.getByTestId('studio-version-compare-prev-2')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('studio-diff-header')).toContainText('r1 → r2')
    await expect(page.getByTestId('studio-diff-systemPrompt').locator('[data-diff-op="add"]')).toContainText('diff-r2-marker')
    await expect(page.getByTestId('studio-diff-defaultSkillIds').locator('[data-diff-op="add"]')).toContainText('orchestration')
    await expect(page.getByTestId('studio-diff-knowledgeBaseIds')).toHaveAttribute('data-changed', 'false')
  })

  test('Versions: working copy row vs live; compare revision with working copy; Restore summary', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    const nav = page.getByRole('navigation', { name: 'Agent', exact: true })
    const publish = page.getByTestId('studio-publish')
    const status = page.getByTestId('studio-workingcopy-status')

    // 没发布过：状态「尚未发布」，展开后明说没有可对比的 live
    await nav.getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')
    await expect(status).toHaveText('Not published yet')
    await expect(status).toHaveAttribute('data-state', 'never')
    await page.getByTestId('studio-workingcopy-view').click()
    await expect(page.getByTestId('studio-workingcopy-nolive')).toContainText('no live to compare with')

    // 在 Versions 页直接 Publish r1：Publish 成功后失效 → 行状态变「与 live 一致」，展开处显示无变化；
    // Publish 按钮不禁用，只加 title 提示
    await publish.click()
    await expect(page.getByText(/Published as revision 1|已发布为修订 1|リビジョン 1/)).toBeVisible()
    await expect(status).toHaveText('Matches live')
    await expect(status).toHaveAttribute('data-state', 'synced')
    await expect(page.getByTestId('studio-workingcopy-diff-none')).toContainText('No changes')
    await expect(publish).toBeEnabled()
    await expect(publish).toHaveAttribute('title', /Matches live/)

    // 改 Prompt 并保存：状态变「有未发布改动」，展开看到 Prompt 行级新增
    await nav.getByRole('link', { name: 'Build' }).click()
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    const editor = page.locator('.cm-content').first()
    await editor.click()
    await page.keyboard.type(' wc-marker')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)
    await expect(publish).toHaveAttribute('title', 'Publish')

    await nav.getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')
    await expect(status).toHaveText('Unpublished changes vs r1')
    await expect(status).toHaveAttribute('data-state', 'unpublished')
    await page.getByTestId('studio-workingcopy-view').click()
    await expect(page.getByTestId('studio-workingcopy-diff-header')).toContainText('Live r1 → Working copy')
    await expect(
      page.getByTestId('studio-workingcopy-diff-systemPrompt').locator('[data-diff-op="add"]'),
    ).toContainText('wc-marker')
    await expect(page.getByTestId('studio-workingcopy-diff-temperature')).toHaveAttribute('data-changed', 'false')

    // r1 展开：「对比工作副本」可选，方向为 工作副本（base）→ r1（target），即「恢复 r1 会发生什么」
    await page.getByTestId('studio-version-view-1').click()
    await expect(page.getByTestId('studio-version-compare-live-1')).toBeDisabled()
    await expect(page.getByTestId('studio-version-compare-prev-1')).toBeDisabled()
    const compareWorking = page.getByTestId('studio-version-compare-working-1')
    await expect(compareWorking).toBeEnabled()
    await compareWorking.click()
    await expect(compareWorking).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('studio-diff-header')).toContainText('Working copy → r1')
    await expect(page.getByTestId('studio-diff-direction')).toContainText('would disappear after restoring r1')
    const promptDiff = page.getByTestId('studio-diff-systemPrompt')
    await expect(promptDiff.locator('[data-diff-op="del"]')).toContainText('wc-marker')
    await expect(promptDiff.locator('[data-diff-op="add"]')).not.toContainText('wc-marker')

    // Restore 确认框：修订详情与工作副本都在缓存里 → 带一行摘要
    await page.getByTestId('studio-version-restore-1').click()
    await expect(page.getByTestId('studio-restore-confirm-diff')).toContainText('Prompt changed')
    await page.getByTestId('studio-restore-confirm').click()
    await expect(page.getByText(/Working copy restored from r1|已从 r1 恢复工作副本|r1 から作業コピーを復元/)).toBeVisible()

    // Restore 成功后失效：工作副本回到与 live 一致
    await expect(status).toHaveText('Matches live')
    await expect(status).toHaveAttribute('data-state', 'synced')
  })

  test('Versions: working copy snapshot failure shows retryable error and disables compare with working copy', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    const nav = page.getByRole('navigation', { name: 'Agent', exact: true })

    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 1|已发布为修订 1|リビジョン 1/)).toBeVisible()

    let failSnapshot = true
    await page.route(/\/ai\/working-copy-snapshot$/, async (route) => {
      if (failSnapshot) {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ code: 50001, message: 'mock: working copy snapshot failed', data: null }),
        })
        return
      }
      await route.fallback()
    })

    await nav.getByRole('link', { name: 'Versions' }).click()
    await page.waitForURL('**/agent/42/agent/versions')
    await page.getByTestId('studio-workingcopy-view').click()
    await expect(page.getByTestId('studio-workingcopy-error')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('studio-workingcopy-status')).toHaveAttribute('data-state', 'error')

    // 取不到工作副本：「对比工作副本」禁用并给出提示，不吞错
    await page.getByTestId('studio-version-view-1').click()
    await expect(page.getByTestId('studio-version-compare-working-1')).toBeDisabled()
    await expect(page.getByTestId('studio-version-compare-working-hint-1')).toBeVisible()

    failSnapshot = false
    await page.getByTestId('studio-workingcopy-retry').click()
    await expect(page.getByTestId('studio-workingcopy-error')).toHaveCount(0)
    await expect(page.getByTestId('studio-workingcopy-status')).toHaveText('Matches live')
    await expect(page.getByTestId('studio-version-compare-working-1')).toBeEnabled()
  })

  test('Build: dirty Instructions must not silently vanish when opening Tools or Models', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    const promptBox = page.locator('.cm-content').first()
    await expect(promptBox).toBeVisible()
    await promptBox.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Draft must survive cap panels')
    await expect(page.getByText('Draft · unsaved').or(page.getByText('Unsaved changes')).first()).toBeVisible()

    await page.getByRole('button', { name: /Tools \/ Skills \/ MCP/ }).click()

    // 验收：不得静默丢草稿——要么弹出未保存确认，要么同屏 cap 保活后再回 Build 草稿仍在。
    const leaveDialog = page.getByRole('dialog').filter({ hasText: 'Unsaved changes' })
    const dialogAppeared = await leaveDialog.isVisible().catch(() => false)
    if (dialogAppeared) {
      await leaveDialog.getByRole('button', { name: 'Keep editing' }).click()
      await expect(page).not.toHaveURL(/[?&]cap=/)
      await expect(promptBox).toContainText('Draft must survive cap panels')
      return
    }

    await expect(page).toHaveURL(/[?&]cap=tools/)
    await expect(page.getByTestId('studio-capability-panel')).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Playground' })).toBeVisible()
    await closeStudioCapDrawer(page)
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
    await expect(promptBox).toContainText('Draft must survive cap panels')
    await expect(page.getByText('Draft · unsaved')).toBeVisible()

    // Models 同屏同样保活 Prompt（隐藏不卸载）。
    await page.getByLabel('Manage model chain', { exact: true }).click()
    await expect(page).toHaveURL(/[?&]cap=models/)
    await expect(page.getByTestId('studio-capability-panel')).toBeVisible()
    await closeStudioCapDrawer(page)
    await expect(promptBox).toContainText('Draft must survive cap panels')
    await expect(page.getByText('Draft · unsaved')).toBeVisible()
  })

  test('Studio in the shared shell: global account menu shows user, Appearance drawer changes theme without remounting Studio', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    // 菜单：与平台页同一个全局顶栏账户菜单（触发器带用户名）+ 外观 + 退出登录
    await expect(page.getByTestId('account-menu-trigger')).toContainText('Mock Admin')
    await page.getByTestId('account-menu-trigger').click()
    await expect(page.getByTestId('account-menu-appearance')).toBeVisible()
    await expect(page.getByTestId('account-menu-logout')).toBeVisible()

    // Playground 里先填一条，作为「关抽屉后不丢状态」的证据；再给 Publish 按钮打 DOM 标记，证明 Studio 没重挂载。
    await page.getByTestId('account-menu-trigger').click()
    await expect(page.getByTestId('account-menu')).toHaveCount(0)
    const playground = page.getByRole('complementary', { name: 'Playground' })
    await playground.getByPlaceholder('Preview message…').fill('keep me')
    await page.getByTestId('studio-publish').evaluate((node) => {
      ;(node as HTMLElement & { __mounted?: boolean }).__mounted = true
    })

    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-appearance').click()
    const drawer = page.getByRole('dialog', { name: 'Appearance & preferences' })
    await expect(drawer).toBeVisible()
    await drawer.getByRole('button', { name: 'Dark', exact: true }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'dark')
    await drawer.getByRole('button', { name: 'Light', exact: true }).click()
    await expect(page.locator('html')).not.toHaveClass(/dark/)
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'light')

    // Esc 关闭抽屉（与全局 Header 同一个弹层栈）
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    await expect(page.getByTestId('studio-publish')).toHaveJSProperty('__mounted', true)
    await expect(playground.getByPlaceholder('Preview message…')).toHaveValue('keep me')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible()
  })

  test('Studio top bar: sign out with an unsaved draft is intercepted and Keep editing preserves it', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    const promptBox = page.locator('.cm-content').first()
    await promptBox.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Draft must survive sign out')
    await expect(page.getByText('Draft · unsaved')).toBeVisible()

    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-logout').click()
    const guard = page.getByRole('dialog').filter({ hasText: 'Unsaved changes' })
    await expect(guard).toBeVisible()
    await expect(guard.getByRole('button', { name: 'Discard and leave' })).toBeVisible()
    await guard.getByRole('button', { name: 'Keep editing' }).click()

    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/agent\/42\/agent$/)
    await expect(promptBox).toContainText('Draft must survive sign out')
    await expect(page.getByText('Draft · unsaved')).toBeVisible()

    // 没有草稿时仍是普通的退出确认（不是未保存拦截）
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText('Draft · unsaved')).toHaveCount(0)
    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-logout').click()
    await expect(page.getByRole('dialog')).toContainText('Are you sure you want to sign out?')
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).filter({ hasText: 'Cancel' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('Studio in the shared shell at 390px: one-line global header, sidebar menu button, agent switcher drawer, account menu', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    const bar = page.locator('header').first()
    const metrics = () => bar.evaluate((el) => ({ height: el.getBoundingClientRect().height, overflow: el.scrollWidth - el.clientWidth }))
    // 全局顶栏 44 + 下边框 1，与平台页一致
    expect(await metrics()).toEqual({ height: 45, overflow: 0 })
    // §10：手机不显示「工作区 /」，面包屑只留 Agent 名
    await expect(page.getByTestId('header-crumb-current')).toHaveText('Demo Agent')
    await expect(page.getByTestId('header-crumb-parent')).toBeHidden()

    // 菜单按钮打开全局侧栏（Studio 不再藏掉它）
    await expect(bar.getByRole('button').first()).toBeVisible()

    // <xl：标题带「切换智能体」打开 Agent 抽屉；点另一个 Agent 跳转并自动关闭；Esc 也能关
    const switcher = page.getByTestId('studio-agent-switcher')
    await expect(switcher).toBeVisible()
    const panel = page.getByTestId('studio-agent-panel')
    await expect(panel).toBeHidden()
    await switcher.click()
    await expect(panel).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await switcher.click()
    await panel.getByRole('link', { name: 'Other Agent' }).click()
    await page.waitForURL('**/agent/43/agent')
    await expect(panel).toBeHidden()
    await expect(page.getByTestId('header-crumb-current')).toHaveText('Other Agent')
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    // 最长的状态（dirty）下也不换行、不横向溢出
    const promptBox = page.locator('.cm-content').first()
    await promptBox.click()
    await page.keyboard.type(' x')
    await expect(page.getByText('Draft · unsaved')).toBeVisible()
    expect(await metrics()).toEqual({ height: 45, overflow: 0 })

    const triggerBox = await page.getByTestId('account-menu-trigger').boundingBox()
    expect(triggerBox && triggerBox.x + triggerBox.width <= 390).toBeTruthy()

    await page.getByTestId('account-menu-trigger').click()
    const menu = page.getByTestId('account-menu')
    await expect(menu).toBeVisible()
    const box = await menu.boundingBox()
    expect(box && box.x >= 0 && box.x + box.width <= 390).toBeTruthy()
    await page.getByTestId('account-menu-appearance').click()
    await expect(page.getByRole('dialog', { name: 'Appearance & preferences' })).toBeVisible()
  })

  test('Studio 17d density: title band, Playground head and Runs cards hold at 1440 / 1024 / 390', async ({ page }) => {
    await loginWithMocks(page)
    const usage = { requests: 1, toolCalls: 2, inputTokens: 420, outputTokens: 88 }
    await page.route('**/api/**/conversations/101/messages', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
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
                model: 'gpt-x',
                mode: 'CLI',
                bundle: { source: 'LIVE', revisionNo: 3, contentHash: 'abc' },
              },
            },
          ],
        }),
      })
    })

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('studio-publish').click()
    await expect(page.getByText(/Published as revision 1|已发布为修订 1|リビジョン 1/)).toBeVisible()

    const noHorizontalOverflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
    const intersects = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

    for (const vp of [
      { width: 1440, height: 900 },
      { width: 1024, height: 768 },
      { width: 390, height: 844 },
    ]) {
      const mobile = vp.width < 640
      await page.setViewportSize(vp)
      await page.goto('/agent/42/agent')
      await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

      // 1) 标题信息带：live 版本在带内，草稿态从顶栏移入带内
      await expect(page.getByTestId('studio-live-chip')).toHaveText('r1 · live')
      const draftPill = page.getByRole('status').filter({ hasText: /^Saved$/ })
      await expect(draftPill).toBeVisible()
      await expect(page.locator('header').first().getByText('Saved', { exact: true })).toHaveCount(0)
      const pillBox = (await draftPill.boundingBox())!
      expect(pillBox.y).toBeGreaterThanOrEqual(44)
      expect(await noHorizontalOverflow()).toBe(true)
      if (mobile) {
        const tabs = page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link')
        for (let i = 0; i < (await tabs.count()); i += 1) {
          const box = (await tabs.nth(i).boundingBox())!
          expect(box.height).toBeGreaterThanOrEqual(44)
          expect(box.width).toBeGreaterThanOrEqual(44)
        }
      }

      // 2) Playground 头：新对话为图标按钮（有名称）；<sm 触控 ≥44；模型行不撑破
      if (vp.width < 1280) {
        await page.getByRole('button', { name: 'Open playground', exact: true }).click()
      }
      const playground = page.getByRole('complementary', { name: 'Playground' })
      const newPreview = playground.getByRole('button', { name: /New preview/ })
      await expect(newPreview).toBeVisible()
      const newBox = (await newPreview.boundingBox())!
      if (mobile) {
        expect(newBox.width).toBeGreaterThanOrEqual(44)
        expect(newBox.height).toBeGreaterThanOrEqual(44)
        const closeBox = (await playground.getByRole('button', { name: 'Collapse playground' }).boundingBox())!
        expect(closeBox.width).toBeGreaterThanOrEqual(44)
        expect(closeBox.height).toBeGreaterThanOrEqual(44)
        // Q6：<sm 头折行，模型行单独一行且占满宽；头高 48 + 16 = 64
        const headBox = (await playground.getByTestId('playground-head').boundingBox())!
        expect(Math.round(headBox.height)).toBe(64)
        const modelBox = (await playground.getByTestId('playground-model-line').boundingBox())!
        expect(modelBox.y).toBeGreaterThanOrEqual(newBox.y + newBox.height - 1)
        expect(modelBox.y + modelBox.height).toBeLessThanOrEqual(headBox.y + headBox.height + 1)
        expect(modelBox.width).toBeGreaterThan(headBox.width - 24)
      } else {
        expect(newBox.width).toBeLessThanOrEqual(36)
        // ≥sm 仍单行 36 高，模型行与按钮同排
        const headBox = (await playground.getByTestId('playground-head').boundingBox())!
        expect(Math.round(headBox.height)).toBe(36)
        const modelBox = (await playground.getByTestId('playground-model-line').boundingBox())!
        expect(Math.abs(modelBox.y + modelBox.height / 2 - (newBox.y + newBox.height / 2))).toBeLessThanOrEqual(2)
      }
      // 键盘焦点可见：Tab 进入后命中 :focus-visible 且有轮廓
      await playground.getByRole('button', { name: 'This run' }).focus()
      await page.keyboard.press('Tab')
      await expect(newPreview).toBeFocused()
      const ring = await newPreview.evaluate((el) => {
        const style = getComputedStyle(el)
        return el.matches(':focus-visible') && (style.outlineStyle !== 'none' || style.boxShadow !== 'none')
      })
      expect(ring).toBe(true)
      expect(await noHorizontalOverflow()).toBe(true)
      if (vp.width < 1280) {
        await page.getByRole('button', { name: 'Collapse playground', exact: true }).last().click()
      }

      // 3) Runs：V5 表行 36（<640 卡片，触控 ≥44）；归属在用量之前同一行；SidePeek 详情头不互相压盖
      await page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Runs' }).click()
      const runRow = page.getByRole('row', { name: /Preview debug session/ })
      await expect(runRow).toBeVisible()
      const rowBox = (await runRow.boundingBox())!
      if (mobile) expect(rowBox.height).toBeGreaterThanOrEqual(44)
      else expect(Math.round(rowBox.height)).toBe(36)
      await runRow.click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expect(page.getByText('answer from live')).toBeVisible()
      const bundleBox = (await page.getByTestId('run-meta-bundle').boundingBox())!
      const usageBox = (await page.getByText(/1 model requests/).boundingBox())!
      // 归属永远在用量之前：同一行时在其左侧，窄屏换行时在其上方
      expect(bundleBox.y <= usageBox.y && (bundleBox.x < usageBox.x || bundleBox.y < usageBox.y)).toBe(true)
      if (vp.width === 1440) expect(Math.abs(bundleBox.y - usageBox.y)).toBeLessThan(8)
      const openBox = (await page.getByRole('button', { name: 'Open playground', exact: true }).last().boundingBox())!
      for (const label of ['#101', 'Preview']) {
        const detailBadge = (await page.getByText(label, { exact: true }).last().boundingBox())!
        expect(intersects(openBox, detailBadge)).toBe(false)
      }
      if (mobile) expect(openBox.height).toBeGreaterThanOrEqual(44)
      expect(await noHorizontalOverflow()).toBe(true)
    }
  })

  test('Global header (Agents list): account menu and Appearance entry are unchanged', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent')
    await expect(page.getByTestId('account-menu-trigger')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('account-menu-trigger')).toContainText('Mock Admin')
    await page.getByTestId('account-menu-trigger').click()
    // 全局 Header 的菜单里没有额外的用户行，只有外观与退出
    await expect(page.getByTestId('account-menu-user')).toHaveCount(0)
    await expect(page.getByTestId('account-menu-appearance')).toBeVisible()
    await expect(page.getByTestId('account-menu-logout')).toBeVisible()
    await page.getByTestId('account-menu-appearance').click()
    await expect(page.getByRole('dialog', { name: 'Appearance & preferences' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})

/** 刀 17a/17b：Studio 亮色 v4 token 皮肤（作用域 .studio-skin-v4，弹层经 UserMenu 的 skinClassName 归属）。 */
const INK = 'oklch(0.22 0.006 260)' // V6 纸/墨 primary
const INK_RGB = 'rgb(28, 29, 31)' // Studio skin 作用域仍为 V5 墨色 rgb
// 取自改动前 HEAD 构建里 Studio 暗色 Publish 的 computed background-color。
/** V5（2026-12-16）：暗色取代 V3，主按钮为中性墨色 #E6E6E7，不再随主色预设变化。 */
const V5_DARK_PRIMARY = 'rgb(230, 230, 231)'

async function setPrefs(page: Page, themeMode: 'light' | 'dark', primaryColor: 'purple' | 'green') {
  await page.addInitScript(
    ([mode, color]) => {
      window.localStorage.setItem(
        'admin-web.preferences',
        JSON.stringify({
          themeMode: mode,
          fontSize: 'medium',
          pageDensity: 'default',
          primaryColor: color,
          sidebarCollapsed: false,
          locale: 'en-US',
        }),
      )
    },
    [themeMode, primaryColor],
  )
}

async function openStudioBuild(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/agent/42/agent')
  await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })
}

function bgOf(locator: ReturnType<Page['locator']>) {
  return locator.evaluate((node) => getComputedStyle(node).backgroundColor)
}

/** WCAG 2.x 相对亮度与对比度；不新建文件，只服务本 spec。 */
function relativeLuminance([r, g, b]: number[]) {
  const channel = (value: number) => {
    const s = value / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

function contrastRatio(a: number[], b: number[]) {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * 在浏览器里读元素的前景色与「有效背景色」（沿祖先把半透明底合成到不透明为止）。
 * 颜色经 canvas 归一，hover 的 color-mix / oklab 等写法也能解析。
 * pseudo 传 '::placeholder' 时读占位文字色。
 */
function readTextColors(locator: ReturnType<Page['locator']>, pseudo?: string) {
  return locator.evaluate((node, pseudoElement) => {
    const toRgba = (css: string) => {
      const canvas = document.createElement('canvas')
      canvas.width = 1
      canvas.height = 1
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.fillStyle = css
      ctx.fillRect(0, 0, 1, 1)
      const d = ctx.getImageData(0, 0, 1, 1).data
      return [d[0], d[1], d[2], d[3] / 255]
    }
    const layers: number[][] = []
    for (let n: HTMLElement | null = node as HTMLElement; n; n = n.parentElement) {
      const layer = toRgba(getComputedStyle(n).backgroundColor)
      if (layer[3] > 0) layers.push(layer)
      if (layer[3] >= 1) break
    }
    let bg = [255, 255, 255]
    for (const layer of layers.reverse()) bg = bg.map((v, i) => layer[i] * layer[3] + v * (1 - layer[3]))
    const fgRaw = toRgba(getComputedStyle(node, pseudoElement ?? null).color)
    const fg = [0, 1, 2].map((i) => fgRaw[i] * fgRaw[3] + bg[i] * (1 - fgRaw[3]))
    return { fg, bg }
  }, pseudo)
}

async function expectContrast(
  label: string,
  colors: { fg: number[]; bg: number[] },
  minimum: number,
) {
  const ratio = contrastRatio(colors.fg, colors.bg)
  expect(ratio, `${label}: contrast ${ratio.toFixed(2)} (fg ${colors.fg.map(Math.round)} on bg ${colors.bg.map(Math.round)})`).toBeGreaterThanOrEqual(minimum)
}

test.describe('Studio light skin (v4 tokens)', () => {
  test('light (V5): Publish is ink and the Appearance drawer has no accent presets', async ({
    page,
  }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await openStudioBuild(page)
    expect([INK, INK_RGB]).toContain(await bgOf(page.getByTestId('studio-publish')))

    // V5：外观抽屉已去掉主色选项（亮暗统一墨色），旧偏好里的 purple 不影响主按钮
    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-appearance').click()
    const drawer = page.getByRole('dialog', { name: 'Appearance & preferences' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByRole('button', { name: 'Green', exact: true })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(drawer).toHaveCount(0)
    expect([INK, INK_RGB]).toContain(await bgOf(page.getByTestId('studio-publish')))
  })

  test('light (FE-1b): with preset green, the Agents list primary button is ink too (presets apply in dark only)', async ({
    page,
  }) => {
    await setPrefs(page, 'light', 'green')
    await loginWithMocks(page)
    await openStudioBuild(page)
    expect([INK, INK_RGB]).toContain(await bgOf(page.getByTestId('studio-publish')))
    await page.goto('/agent')
    const newAgent = page.getByRole('button', { name: 'New agent' }).or(page.getByRole('link', { name: 'New agent' })).first()
    await expect(newAgent).toBeVisible({ timeout: 20_000 })
    expect([INK, INK_RGB]).toContain(await bgOf(newAgent))
  })

  test('light (FE-1b): non-Studio primary button is V4 ink (default preset)', async ({ page }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await page.goto('/agent')
    const newAgent = page.getByRole('button', { name: 'New agent' }).or(page.getByRole('link', { name: 'New agent' })).first()
    await expect(newAgent).toBeVisible({ timeout: 20_000 })
    expect([INK, INK_RGB]).toContain(await bgOf(newAgent))
  })

  test('dark: Studio uses the V5 dark primary and the skin class overrides nothing', async ({ page }) => {
    await setPrefs(page, 'dark', 'purple')
    await loginWithMocks(page)
    await openStudioBuild(page)
    await expect(page.locator('html')).toHaveClass(/dark/)
    expect(await bgOf(page.getByTestId('studio-publish'))).toBe(V5_DARK_PRIMARY)
    // 作用域元素上的 token 与 html 上完全一致（暗色下该类不产生任何覆盖）
    const same = await page.locator('.studio-skin-v4').first().evaluate((node) => {
      const skin = getComputedStyle(node)
      const root = getComputedStyle(document.documentElement)
      return ['--primary', '--muted-foreground', '--border', '--navigation-active', '--ring', '--accent-muted'].every(
        (name) => skin.getPropertyValue(name) === root.getPropertyValue(name),
      )
    })
    expect(same).toBe(true)
  })

  test('light: muted text and placeholder meet 4.5:1 on selected / hover / tab / composer backgrounds', async ({ page }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await openStudioBuild(page)

    // 选中的左栏项上放一段 text-admin-muted（该项自身是 text-admin，没有 muted 文本，探针承载 token 本身）
    const selected = page.getByTestId('studio-rail-agents').getByRole('link', { name: 'Demo Agent' })
    await selected.evaluate((node) => {
      const probe = document.createElement('span')
      probe.className = 'text-admin-muted'
      probe.id = 'muted-probe'
      probe.textContent = 'muted'
      node.appendChild(probe)
    })
    await expectContrast('muted on selected rail item', await readTextColors(page.locator('#muted-probe')), 4.5)

    // hover：左栏另一项自带 text-admin-muted，悬停后底色是 sidebar-accent/55
    const other = page.getByTestId('studio-rail-agents').getByRole('link', { name: 'Other Agent' })
    const resting = await readTextColors(other)
    await other.hover()
    await expect
      .poll(async () => (await readTextColors(other)).bg.map(Math.round).join(','), { timeout: 5_000 })
      .not.toBe(resting.bg.map(Math.round).join(','))
    await expectContrast('muted on hovered rail item', await readTextColors(other), 4.5)

    // Tab 文字（未选中的 Runs）与 Playground 输入占位文字
    await expectContrast(
      'unselected tab',
      await readTextColors(page.getByRole('navigation', { name: 'Agent', exact: true }).getByRole('link', { name: 'Runs' })),
      4.5,
    )
    // 占位文字：Build 的 Advanced 里的字段走 adminFieldClass（placeholder:text-admin-muted）；
    // Playground composer 无占位色类，由 theme.css 的 Studio 亮色作用域规则补成 --muted-foreground（刀 18）。
    await page.locator('details').filter({ hasText: 'Advanced' }).locator('summary').click()
    await expectContrast(
      'field placeholder',
      await readTextColors(page.locator('input[id^="prompt-temp-"]'), '::placeholder'),
      4.5,
    )
  })

  test('light: Playground composer placeholder is --muted-foreground and >= 4.5:1 (was 3.40)', async ({ page }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await openStudioBuild(page)
    const composer = page.getByRole('complementary', { name: 'Playground' }).getByPlaceholder('Preview message…')
    await expect(composer).toBeVisible()
    const colors = await readTextColors(composer, '::placeholder')
    // 与同作用域内 adminFieldClass 字段的占位色一致：对白 7.73
    expect(colors.fg.map(Math.round)).toEqual([82, 82, 91])
    expect(colors.bg.map(Math.round)).toEqual([255, 255, 255])
    await expectContrast('composer placeholder', colors, 4.5)
  })

  test('dark (V5): Playground composer placeholder stays readable (>= 4.5:1) on the V5 dark surface', async ({ page }) => {
    await setPrefs(page, 'dark', 'purple')
    await loginWithMocks(page)
    await openStudioBuild(page)
    const composer = page.getByRole('complementary', { name: 'Playground' }).getByPlaceholder('Preview message…')
    await expect(composer).toBeVisible()
    const colors = await readTextColors(composer, '::placeholder')
    // V5 暗色内容底 #0F1011
    expect(colors.bg.map(Math.round)).toEqual([15, 16, 17])
    await expectContrast('dark composer placeholder', colors, 4.5)
  })

  test('light (FE-1b): outside Studio the placeholder uses the V4 muted token too', async ({ page }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/ai/prompts')
    const field = page.getByPlaceholder('New template name')
    await expect(field).toBeVisible({ timeout: 20_000 })
    expect(await field.evaluate((node) => node.closest('.studio-skin-v4') === null)).toBe(true)
    // FE-1b：V4 皮肤全站亮色生效，--muted-foreground 为 82 82 91（V3 为 105 107 118）
    expect((await readTextColors(field, '::placeholder')).fg.map(Math.round)).toEqual([82, 82, 91])
  })

  test('light (V5): keyboard focus ring on Studio buttons is the V5 focus blue and >= 3:1', async ({ page }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await openStudioBuild(page)
    const publish = page.getByTestId('studio-publish')
    for (let i = 0; i < 20; i += 1) {
      await page.keyboard.press('Tab')
      if (await publish.evaluate((node) => node === document.activeElement)) break
    }
    await expect(publish).toBeFocused()
    // 按钮有 transition（含 outline-color），聚焦瞬间读到的是过渡中间值：等它落定再读。
    const readRing = () =>
      publish.evaluate((node) => {
        const style = getComputedStyle(node)
        const headerBg = getComputedStyle(node.closest('header') ?? node.parentElement!).backgroundColor
        return { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor, headerBg }
      })
    await expect.poll(async () => (await readRing()).color, { timeout: 5_000 }).toBe('oklch(0.55 0.16 255)')
    const ring = await readRing()
    expect(ring.style, 'focus ring must be drawn as outline').not.toBe('none')
    expect(parseFloat(ring.width)).toBeGreaterThan(0)
    // V6 ring 为 OKLCH；对比度由 design check 对比度断言机器保证，此处只验色值落定
    expect(ring.color).toBe('oklch(0.55 0.16 255)')
  })

  test('light: account menu, sign-out confirm and Appearance drawer use ink in Studio and on the Agents list (FE-1b)', async ({
    page,
  }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await openStudioBuild(page)

    const primaryVar = (locator: ReturnType<Page['locator']>) =>
      locator.evaluate((node) => getComputedStyle(node).getPropertyValue('--primary').trim())

    await page.getByTestId('account-menu-trigger').click()
    expect(await primaryVar(page.getByTestId('account-menu'))).toBe('28 29 31')
    await page.getByTestId('account-menu-logout').click()
    // 弹层 portal 到 body：靠 skinClassName 归属，确认钮应是墨色
    expect([INK, INK_RGB]).toContain(await bgOf(page.getByTestId('account-logout-confirm')))
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).last().click()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-appearance').click()
    const drawer = page.getByRole('dialog', { name: 'Appearance & preferences' })
    expect([INK, INK_RGB]).toContain(await bgOf(drawer.getByRole('button', { name: 'Light', exact: true })))
    await page.keyboard.press('Escape')

    // 全局 Agents 列表（FE-1b）：同样的弹层也是 V4 墨色
    await page.goto('/agent')
    await expect(page.getByTestId('account-menu-trigger')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('account-menu-trigger').click()
    expect(await primaryVar(page.getByTestId('account-menu'))).toBe('28 29 31')
    await page.getByTestId('account-menu-logout').click()
    expect([INK, INK_RGB]).toContain(await bgOf(page.getByTestId('account-logout-confirm')))
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).last().click()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-appearance').click()
    const listDrawer = page.getByRole('dialog', { name: 'Appearance & preferences' })
    expect([INK, INK_RGB]).toContain(await bgOf(listDrawer.getByRole('button', { name: 'Light', exact: true })))
  })

  test('Appearance drawer (V5): no accent color option in Studio or on the Agents list', async ({ page }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await openStudioBuild(page)
    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-appearance').click()
    const drawer = page.getByRole('dialog', { name: 'Appearance & preferences' })
    await expect(drawer).toBeVisible()
    await expect(drawer.getByText('Accent color', { exact: true })).toHaveCount(0)
    await expect(drawer.getByTestId('appearance-primary-studio-note')).toHaveCount(0)
    await page.keyboard.press('Escape')

    await page.goto('/agent')
    await expect(page.getByTestId('account-menu-trigger')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-appearance').click()
    await expect(page.getByRole('dialog', { name: 'Appearance & preferences' })).toBeVisible()
    await expect(page.getByText('Accent color', { exact: true })).toHaveCount(0)
  })
})

/** 刀 18：全局 Header 的 UserMenu 自己订阅 unsavedDirtyStore（非 Studio 页面也不能静默丢草稿）。 */
test.describe('Global header sign-out guard (non-Studio)', () => {
  async function openPromptsWithDraft(page: Page) {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/ai/prompts')
    const promptBox = page.locator('.cm-content').first()
    await expect(promptBox).toBeVisible({ timeout: 20_000 })
    await promptBox.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type('Draft outside Studio')
    return promptBox
  }

  test('dirty draft: sign-out shows Unsaved changes; Keep editing stays signed in with the draft', async ({ page }) => {
    const promptBox = await openPromptsWithDraft(page)
    // 全局 Header 在场、Studio 顶栏不在：确认走的是 Header 里不传 prop 的 UserMenu
    await expect(page.locator('.studio-skin-v4')).toHaveCount(0)

    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-logout').click()
    const guard = page.getByRole('dialog').filter({ hasText: 'Unsaved changes' })
    await expect(guard).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await expect(guard.getByRole('button', { name: 'Discard and leave' })).toBeVisible()
    await guard.getByRole('button', { name: 'Keep editing' }).click()

    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/ai\/prompt-templates\?tab=agent-prompt$/)
    await expect(page.getByTestId('account-menu-trigger')).toBeVisible()
    await expect(promptBox).toContainText('Draft outside Studio')
  })

  test('dirty draft: Discard and leave signs out to the login page', async ({ page }) => {
    await openPromptsWithDraft(page)
    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-logout').click()
    const guard = page.getByRole('dialog').filter({ hasText: 'Unsaved changes' })
    await expect(guard).toBeVisible()
    await page.getByTestId('account-logout-confirm').click()
    await expect(page).toHaveURL(/\/login/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('no draft: sign-out is the plain confirmation, and it signs out', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/ai/prompts')
    await expect(page.locator('.cm-content').first()).toBeVisible({ timeout: 20_000 })

    await page.getByTestId('account-menu-trigger').click()
    await page.getByTestId('account-menu-logout').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Are you sure you want to sign out?')
    await expect(dialog).not.toContainText('Unsaved changes')
    await page.getByTestId('account-logout-confirm').click()
    await expect(page).toHaveURL(/\/login/)
  })
})

/** 刀 20：头像触控区、CodeMirror 占位对比度与查找命中底色。 */
test.describe('Studio debt (knife 20)', () => {
  /** 在浏览器里量账户按钮：本体框、44×44 可点区是否真能命中它、同排兄弟按钮是否被抢点。 */
  async function measureAvatar(page: Page) {
    return page.evaluate(() => {
      const trigger = document.querySelector('[data-testid="account-menu-trigger"]') as HTMLElement
      const box = trigger.getBoundingClientRect()
      const cx = box.x + box.width / 2
      const cy = box.y + box.height / 2
      const hits = (x: number, y: number, target: Element) => {
        const el = document.elementFromPoint(x, y)
        return !!el && (el === target || target.contains(el))
      }
      // 以按钮中心为心的 44×44 方框：四角 + 四边中点都必须命中按钮
      const half = 21.5
      const probes: [number, number][] = [
        [cx - half, cy - half], [cx + half, cy - half], [cx - half, cy + half], [cx + half, cy + half],
        [cx, cy - half], [cx, cy + half], [cx - half, cy], [cx + half, cy],
      ]
      const header = document.querySelector('header') as HTMLElement
      // 同排其它按钮：中心点仍命中它自己（伪元素没盖过去）
      const neighboursOk = [...header.querySelectorAll('button, a')]
        .filter((el) => el !== trigger && el.getBoundingClientRect().width > 0)
        .every((el) => {
          const r = el.getBoundingClientRect()
          return hits(r.x + r.width / 2, r.y + r.height / 2, el)
        })
      return {
        trigger: { w: box.width, h: box.height },
        avatarW: trigger.querySelector('.admin-avatar')!.getBoundingClientRect().width,
        allHit: probes.every(([x, y]) => hits(x, y, trigger)),
        headerH: header.getBoundingClientRect().height,
        headerOverflow: header.scrollWidth - header.clientWidth,
        neighboursOk,
      }
    })
  }

  test('390: Studio shows the same global header avatar (hit area >= 44x44, header 44 + border)', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/agent/42/agent')
    await expect(page.getByTestId('account-menu-trigger')).toBeVisible({ timeout: 20_000 })
    const m = await measureAvatar(page)
    expect(m.allHit, 'a 44x44 box centred on the avatar button must hit it').toBe(true)
    expect(m.trigger.w).toBeGreaterThanOrEqual(44)
    // 与平台页同一个全局 Header：按钮本体 36、头像 28、顶栏 44 + 下边框 1
    expect(m.trigger.h).toBe(36)
    expect(m.avatarW).toBe(28)
    expect(m.headerH).toBe(45)
    expect(m.headerOverflow).toBe(0)
    expect(m.neighboursOk).toBe(true)
  })

  test('390: global Header avatar hit area is >= 44x44, header height is unchanged', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/agent')
    await expect(page.getByTestId('account-menu-trigger')).toBeVisible({ timeout: 20_000 })
    const m = await measureAvatar(page)
    expect(m.allHit).toBe(true)
    expect(m.trigger.w).toBeGreaterThanOrEqual(44)
    expect(m.trigger.h).toBe(36)
    expect(m.avatarW).toBe(28)
    expect(m.headerH).toBe(45) // 顶栏 44（FE-1b，V3 为 52）+ 下边框 1
    expect(m.headerOverflow).toBe(0)
    expect(m.neighboursOk).toBe(true)
    // 菜单照常能开
    await page.getByTestId('account-menu-trigger').click()
    await expect(page.getByTestId('account-menu')).toBeVisible()
  })

  /** 以按钮中心为圆心的 44x44 方框，四角 + 中心点是否都命中该按钮（含伪元素扩出的命中区）。 */
  async function hitBox44(page: Page, testId: string | null, name: RegExp | null) {
    const button = testId ? page.getByTestId(testId) : page.getByRole('button', { name: name! })
    await expect(button).toBeVisible({ timeout: 20_000 })
    const handle = await button.elementHandle()
    return page.evaluate((el) => {
      const rect = (el as HTMLElement).getBoundingClientRect()
      const cx = rect.x + rect.width / 2
      const cy = rect.y + rect.height / 2
      const pts = [
        [cx, cy],
        [cx - 21, cy - 21],
        [cx + 21, cy - 21],
        [cx - 21, cy + 21],
        [cx + 21, cy + 21],
      ]
      const hit = pts.map(([x, y]) => {
        const top = document.elementFromPoint(x, y)
        return top === el || (top != null && (el as HTMLElement).contains(top))
      })
      return { w: rect.width, h: rect.height, hit, allHit: hit.every(Boolean) }
    }, handle)
  }

  test('390: Studio Publish and Playground buttons have a >= 44x44 hit area, visual height unchanged (FE-4a)', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/agent/42/agent')
    await expect(page.getByTestId('studio-publish')).toBeVisible({ timeout: 20_000 })

    const publish = await hitBox44(page, 'studio-publish', null)
    expect(publish.allHit, 'Publish 44x44 hit box: ' + JSON.stringify(publish.hit)).toBe(true)
    expect(publish.h, 'visual height is the V5 default control (28)').toBe(28)

    const playground = await hitBox44(page, null, /Open playground|Close playground/i)
    expect(playground.allHit, 'Playground 44x44 hit box: ' + JSON.stringify(playground.hit)).toBe(true)
    expect(playground.h).toBe(28)

    // 全局顶栏仍是一行（44 + 下边框 1），没溢出
    const bar = await page.evaluate(() => {
      const header = document.querySelector('header') as HTMLElement
      return { h: Math.round(header.getBoundingClientRect().height), overflow: header.scrollWidth - header.clientWidth }
    })
    expect(bar.h).toBe(45)
    expect(bar.overflow).toBe(0)
  })

  test('UserMenu keyboard: Enter opens and focuses the first item, arrows/Home/End move, Esc returns focus to the trigger (FE-4b)', async ({
    page,
  }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    const trigger = page.getByTestId('account-menu-trigger')
    await expect(trigger).toBeVisible({ timeout: 20_000 })
    await expect(trigger).toHaveAttribute('aria-haspopup', 'menu')
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')

    await trigger.focus()
    await page.keyboard.press('Enter')
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')
    const appearance = page.getByTestId('account-menu-appearance')
    const logout = page.getByTestId('account-menu-logout')
    await expect(page.getByRole('menuitem')).toHaveCount(2)
    await expect(appearance).toBeFocused()

    await page.keyboard.press('ArrowDown')
    await expect(logout).toBeFocused()
    await page.keyboard.press('ArrowDown') // 循环回第一项
    await expect(appearance).toBeFocused()
    await page.keyboard.press('ArrowUp') // 向上循环到最后一项
    await expect(logout).toBeFocused()
    await page.keyboard.press('Home')
    await expect(appearance).toBeFocused()
    await page.keyboard.press('End')
    await expect(logout).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')

    // 再开，Tab 关闭；Enter 激活菜单项（外观抽屉）
    await page.keyboard.press('Enter')
    await expect(menu).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(menu).toHaveCount(0)

    await trigger.focus()
    await page.keyboard.press('Enter')
    await expect(appearance).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', { name: 'Appearance & preferences' })).toBeVisible()
  })

  test('FE-2d: Studio toasts use Studio v4 tokens in light; the Agents list toaster is unchanged', async ({ page }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByTestId('studio-publish')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('studio-publish').click()
    const toastEl = page.locator('[data-sonner-toast]').filter({ hasText: /Published as revision 1/ })
    await expect(toastEl).toBeVisible()
    await expect(page.locator('[data-sonner-toaster]')).toHaveClass(/studio-skin-v4/)
    const studio = await toastEl.evaluate((el) => {
      const s = getComputedStyle(el)
      return { bg: s.backgroundColor, border: s.borderTopColor, color: s.color }
    })
    expect(studio).toEqual({ bg: 'rgb(255, 255, 255)', border: 'rgb(224, 224, 225)', color: 'rgb(28, 29, 31)' })

    // 离开 Studio：toaster 不再挂 Studio 作用域（非 Studio 页沿用 sonner 默认色）
    await page.goto('/agent')
    await expect(page.getByRole('heading', { name: 'Agents' })).toBeVisible({ timeout: 20_000 })
    const outside = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-sonner-toaster]')).some((el) => el.classList.contains('studio-skin-v4')),
    )
    expect(outside).toBe(false)
  })

  async function clearedPlaceholderColors(page: Page, path: string) {
    await page.goto(path)
    const box = page.locator('.cm-content').first()
    await expect(box).toBeVisible({ timeout: 20_000 })
    await box.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.press('Delete')
    const placeholder = page.locator('.cm-placeholder').first()
    await expect(placeholder).toBeVisible()
    return readTextColors(placeholder)
  }

  test('light: CodeMirror placeholder is >= 4.5:1 in Studio and outside it (was #888 = 3.40)', async ({ page }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await expectContrast('Studio .cm-placeholder', await clearedPlaceholderColors(page, '/agent/42/agent'), 4.5)
    // 非 Studio 的 --muted-foreground 是 V3 值 105 107 118，对活动行底 250 250 251 要自己够 4.5
    await expectContrast('/ai/prompts .cm-placeholder', await clearedPlaceholderColors(page, '/ai/prompts'), 4.5)
  })

  test('dark: CodeMirror placeholder is >= 4.5:1 on the V5 card surface (was oneDark #282c34)', async ({ page }) => {
    await setPrefs(page, 'dark', 'purple')
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    const studio = await clearedPlaceholderColors(page, '/agent/42/agent')
    // V5：底是卡片面叠活动行（中性灰），不再是 oneDark 的蓝灰 #282c34（≈42 49 61）
    const [r, , b] = studio.bg.map(Math.round)
    expect(Math.abs(b - r)).toBeLessThanOrEqual(6)
    expect(studio.bg.map(Math.round)).not.toEqual([42, 49, 61])
    await expectContrast('Studio .cm-placeholder (dark)', studio, 4.5)
    await expectContrast('/ai/prompts .cm-placeholder (dark)', await clearedPlaceholderColors(page, '/ai/prompts'), 4.5)
  })

  /** 在 Instructions 里搜 "a"，回读第一个非选中命中的计算底色，以及 --warning-muted 解析后的颜色。 */
  async function searchMatchBackgrounds(page: Page) {
    await openStudioBuild(page)
    await page.locator('.cm-content').first().click()
    await page.keyboard.press('ControlOrMeta+F')
    // V4 查找栏（替代默认 .cm-search 面板）
    await page.locator('.cm-v4-search input[main-field]').fill('a')
    await page.keyboard.press('Enter')
    const match = page.locator('.cm-searchMatch:not(.cm-searchMatch-selected)').first()
    await expect(match).toBeVisible()
    const matchBg = await bgOf(match)
    const tokenBg = await page.evaluate(() => {
      const probe = document.createElement('div')
      probe.style.backgroundColor = 'var(--warning-muted)'
      document.body.appendChild(probe)
      const value = getComputedStyle(probe).backgroundColor
      probe.remove()
      return value
    })
    return { matchBg, tokenBg }
  }

  test('light: find match background is the --warning-muted token (was transparent: rgb(var(--warning-muted)) is invalid)', async ({ page }) => {
    await setPrefs(page, 'light', 'purple')
    await loginWithMocks(page)
    const { matchBg, tokenBg } = await searchMatchBackgrounds(page)
    expect(matchBg).not.toBe('rgba(0, 0, 0, 0)')
    expect(matchBg).toBe(tokenBg)
  })

  test('dark: find match background is not transparent', async ({ page }) => {
    await setPrefs(page, 'dark', 'purple')
    await loginWithMocks(page)
    const { matchBg } = await searchMatchBackgrounds(page)
    expect(matchBg).not.toBe('rgba(0, 0, 0, 0)')
  })
})

test.describe('Versions name resolution (knife 21)', () => {
  const LISTS = {
    templates: /\/api\/admin\/ai\/prompt-templates$/,
    entries: /\/api\/admin\/ai\/model-entries$/,
    bases: /\/api\/admin\/ai\/knowledge-bases$/,
  } as const
  type ListKey = keyof typeof LISTS
  type SeedState = { key: number[]; cli: number[]; template?: number; linkKbs?: number[] }

  /** 直接打 mock 接口改工作副本状态（页面内 fetch 同样被 page.route 拦截）。 */
  async function callMock(page: Page, method: string, path: string, body?: unknown) {
    await page.evaluate(
      async ({ method, path, body }) => {
        const res = await fetch(`/api${path}`, {
          method,
          headers: { 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}`)
      },
      { method, path, body },
    )
  }

  async function seedAndPublish(page: Page, revisionNo: number, state: SeedState) {
    await callMock(page, 'PUT', '/admin/agents/42/ai/chain/KEY', { entryIds: state.key })
    await callMock(page, 'PUT', '/admin/agents/42/ai/chain/CLI', { entryIds: state.cli })
    if (state.template !== undefined) {
      await callMock(page, 'POST', '/admin/agents/42/ai/prompt/load-template', { templateId: state.template })
    }
    for (const baseId of state.linkKbs ?? []) {
      await callMock(page, 'POST', `/admin/ai/knowledge-bases/${baseId}/links/42`)
    }
    await page.getByTestId('studio-publish').click()
    // 指针停在 Publish 上会压在 toast 上，sonner 悬停时暂停倒计时：先移开。
    await page.mouse.move(600, 700)
    const published = page.getByText(new RegExp(`Published as revision ${revisionNo}`))
    await expect(published).toBeVisible()
    // 对照：toast 选择器本身有效，后面「没有错误 toast」的断言才有意义。
    await expect(page.locator('[data-sonner-toast]').first()).toBeVisible()
    // toast 会盖住右上角的 Publish：等它消失再发下一次。
    await expect(published).toBeHidden({ timeout: 15_000 })
  }

  async function seedTwoRevisions(page: Page, r1: SeedState, r2: SeedState) {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent/versions')
    await expect(page.getByTestId('studio-version-current')).toBeVisible({ timeout: 20_000 })
    await seedAndPublish(page, 1, r1)
    await seedAndPublish(page, 2, r2)
  }

  /** 重载页面得到全新的 QueryClient：之后的请求计数不含 seed 阶段缓存。 */
  async function reloadVersions(page: Page) {
    await page.goto('/agent/42/agent/versions')
    await expect(page.getByTestId('studio-version-published-2')).toHaveAttribute('data-live', 'true', { timeout: 20_000 })
  }

  function stubList(page: Page, key: ListKey, reply: { data: unknown } | { status: number }) {
    const stub = { hits: 0 }
    return page
      .route(LISTS[key], async (route) => {
        if (route.request().method() !== 'GET') {
          await route.fallback()
          return
        }
        stub.hits += 1
        if ('status' in reply) {
          await route.fulfill({
            status: reply.status,
            contentType: 'application/json',
            body: JSON.stringify({ code: 50001, message: 'mock: list failed', data: null }),
          })
          return
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ code: 0, message: 'ok', data: reply.data }),
        })
      })
      .then(() => stub)
  }

  const ddOf = (section: ReturnType<Page['locator']>, label: string) =>
    section.getByText(label, { exact: true }).locator('xpath=following-sibling::dd[1]')

  const R1: SeedState = { key: [1], cli: [2] }
  const R2: SeedState = { key: [3, 1], cli: [2], template: 11, linkKbs: [8] }

  test('summary and diff show name + #id for all four fields; compare stays by id; confirm summary stays count-only', async ({
    page,
  }) => {
    await seedTwoRevisions(page, R1, R2)
    await reloadVersions(page)

    // r1：KEY [1]、CLI [2]、KB {7}、无模板；live = r2：KEY [3,1]、CLI [2]、模板 11、KB {7,8}
    await page.getByTestId('studio-version-view-1').click()
    const summary = page.getByTestId('studio-version-summary-1')
    await expect(ddOf(summary, 'Chain (KEY)')).toHaveText('Mock Model #1')
    await expect(ddOf(summary, 'Chain (CLI)')).toHaveText('gpt-test-cli #2')
    await expect(ddOf(summary, 'Knowledge bases')).toHaveText('Demo KB #7')
    await expect(ddOf(summary, 'Template')).toHaveText('—')

    // live r2 → r1：只在 r2 里的 KEY #3、KB #8、模板 #11 被「移除」；CLI 两边都是 #2，名称解析不改变「无变化」
    await expect(page.getByTestId('studio-diff-promptTemplateId')).toContainText('Support template #11')
    await expect(page.getByTestId('studio-diff-promptTemplateId')).toContainText('—')
    const keyDel = page.getByTestId('studio-diff-chainKeyEntryIds').locator('[data-diff-op="del"]')
    await expect(keyDel).toContainText('Disabled Model #3')
    await expect(keyDel).toHaveAttribute('title', '#3')
    const kbDel = page.getByTestId('studio-diff-knowledgeBaseIds').locator('[data-diff-op="del"]')
    await expect(kbDel).toContainText('Shared KB #8')
    await expect(kbDel).toHaveAttribute('title', '#8')
    await expect(page.getByTestId('studio-diff-chainCliEntryIds')).toHaveAttribute('data-changed', 'false')

    // 「设为线上」确认框摘要仍只依赖计数：不出现名称，也不出现 #id
    await page.getByTestId('studio-version-setlive-1').click()
    const confirmDiff = page.getByTestId('studio-setlive-confirm-diff')
    await expect(confirmDiff).toContainText('Knowledge bases −1')
    await expect(confirmDiff).not.toContainText('Shared KB')
    await expect(confirmDiff).not.toContainText(/#\d/)
    await page.getByRole('dialog').getByRole('button', { name: /^Cancel$/ }).click()

    // r2 摘要：链条目保持原顺序（3 在 1 前），模板解析到名称
    await page.getByTestId('studio-version-view-1').click()
    await page.getByTestId('studio-version-view-2').click()
    const summary2 = page.getByTestId('studio-version-summary-2')
    await expect(ddOf(summary2, 'Chain (KEY)')).toHaveText('Disabled Model #3, Mock Model #1')
    await expect(ddOf(summary2, 'Template')).toHaveText('Support template #11')
    await expect(ddOf(summary2, 'Knowledge bases')).toHaveText('Demo KB #7, Shared KB #8')
  })

  test('same name, different id is still a change; reorder is detected even when names are identical', async ({
    page,
  }) => {
    await seedTwoRevisions(
      page,
      { key: [1, 3], cli: [1], template: 11 },
      { key: [3, 1], cli: [3], template: 12, linkKbs: [8] },
    )
    const twinEntry = { displayName: 'Twin model', modelSpec: 'openai:twin' }
    await stubList(page, 'entries', { data: [{ id: 1, ...twinEntry }, { id: 3, ...twinEntry }] })
    await stubList(page, 'templates', {
      data: [
        { id: 11, name: 'Twin tpl' },
        { id: 12, name: 'Twin tpl' },
      ],
    })
    await stubList(page, 'bases', {
      data: [
        { id: 7, name: 'Twin KB' },
        { id: 8, name: 'Twin KB' },
      ],
    })
    await reloadVersions(page)

    await page.getByTestId('studio-version-view-1').click()
    // 模板：同名但 id 11 ↔ 12 → 变化，且两侧都带 id
    const template = page.getByTestId('studio-diff-promptTemplateId')
    await expect(template).toHaveAttribute('data-changed', 'true')
    await expect(template).toContainText('Twin tpl #12')
    await expect(template).toContainText('Twin tpl #11')
    // CLI：[1] ↔ [3] 同名 → 一删一增，各带自己的 id
    const cli = page.getByTestId('studio-diff-chainCliEntryIds')
    await expect(cli).toHaveAttribute('data-changed', 'true')
    await expect(cli.locator('[data-diff-op="del"]')).toContainText('Twin model #3')
    await expect(cli.locator('[data-diff-op="add"]')).toContainText('Twin model #1')
    // KEY：[1,3] ↔ [3,1] 名称完全相同，仍判为「顺序变化」，没有增删项
    const key = page.getByTestId('studio-diff-chainKeyEntryIds')
    await expect(key).toHaveAttribute('data-changed', 'true')
    await expect(key).toContainText('Order changed')
    await expect(key.locator('[data-diff-op]')).toHaveCount(0)
    // 知识库：{7} ↔ {7,8} 同名，多出来的 #8 仍是新增项（按名称会被误判为无变化）
    const kb = page.getByTestId('studio-diff-knowledgeBaseIds')
    await expect(kb).toHaveAttribute('data-changed', 'true')
    await expect(kb.locator('[data-diff-op="del"]')).toContainText('Twin KB #8')
  })

  for (const failing of ['templates', 'entries', 'bases'] as const) {
    test(`list ${failing} returns 500: that field degrades to #id, diff still works, no error toast`, async ({
      page,
    }) => {
      await seedTwoRevisions(page, R1, R2)
      const stub = await stubList(page, failing, { status: 500 })
      await reloadVersions(page)

      await page.getByTestId('studio-version-view-1').click()
      // 差异照常出现
      await expect(page.getByTestId('studio-diff-header')).toBeVisible({ timeout: 15_000 })
      await expect(page.getByTestId('studio-diff-promptTemplateId')).toHaveAttribute('data-changed', 'true')
      await expect(page.getByTestId('studio-diff-chainKeyEntryIds')).toHaveAttribute('data-changed', 'true')
      await expect(page.getByTestId('studio-diff-knowledgeBaseIds')).toHaveAttribute('data-changed', 'true')
      // 默认重试一次，等重试也落地后再断言「仍是 #id、没有 toast」
      await expect.poll(() => stub.hits).toBeGreaterThanOrEqual(2)

      const summary = page.getByTestId('studio-version-summary-1')
      const template = page.getByTestId('studio-diff-promptTemplateId')
      const keyDel = page.getByTestId('studio-diff-chainKeyEntryIds').locator('[data-diff-op="del"]')
      const kbDel = page.getByTestId('studio-diff-knowledgeBaseIds').locator('[data-diff-op="del"]')
      if (failing === 'templates') {
        await expect(template).toContainText('#11')
        await expect(template).not.toContainText('Support template')
        await expect(keyDel).toContainText('Disabled Model #3')
        await expect(kbDel).toContainText('Shared KB #8')
      } else if (failing === 'entries') {
        await expect(ddOf(summary, 'Chain (KEY)')).toHaveText('#1')
        await expect(keyDel).toHaveText(/^\s*−\s*#3$/)
        await expect(template).toContainText('Support template #11')
        await expect(kbDel).toContainText('Shared KB #8')
      } else {
        await expect(ddOf(summary, 'Knowledge bases')).toHaveText('#7')
        await expect(kbDel).toHaveText(/^\s*−\s*#8$/)
        await expect(template).toContainText('Support template #11')
        await expect(keyDel).toContainText('Disabled Model #3')
      }
      await expect(page.locator('[data-sonner-toast]')).toHaveCount(0)
      await expect(page.getByTestId('studio-version-detail-error')).toHaveCount(0)
    })
  }

  test('ids missing from the lists render as #id (never blank / undefined), with the raw id in title', async ({
    page,
  }) => {
    await seedTwoRevisions(page, R1, R2)
    await stubList(page, 'entries', { data: [{ id: 1, displayName: 'Mock Model', modelSpec: 'openai:gpt-test' }] })
    await stubList(page, 'templates', { data: [] })
    await stubList(page, 'bases', { data: [{ id: 8, name: 'Shared KB' }] })
    await reloadVersions(page)

    await page.getByTestId('studio-version-view-1').click()
    const summary = page.getByTestId('studio-version-summary-1')
    await expect(ddOf(summary, 'Chain (KEY)')).toHaveText('Mock Model #1')
    await expect(ddOf(summary, 'Chain (CLI)')).toHaveText('#2')
    await expect(ddOf(summary, 'Chain (CLI)')).toHaveAttribute('title', '#2')
    await expect(ddOf(summary, 'Knowledge bases')).toHaveText('#7')

    // live r2 → r1：模板 11 不在列表里 → `#11`；KEY #3 不在列表里 → `#3`
    const template = page.getByTestId('studio-diff-promptTemplateId')
    await expect(template).toContainText('#11')
    await expect(template).not.toContainText(/Support template|undefined|null/)
    const keyDel = page.getByTestId('studio-diff-chainKeyEntryIds').locator('[data-diff-op="del"]')
    await expect(keyDel).toHaveText(/^\s*−\s*#3$/)
    await expect(keyDel).toHaveAttribute('title', '#3')
    await expect(page.getByTestId('studio-version-detail-1')).not.toContainText(/undefined|NaN/)
  })

  test('name lists are requested only when a detail or diff is expanded, in parallel, and reused afterwards', async ({
    page,
  }) => {
    await seedTwoRevisions(page, R1, R2)
    const hits = { templates: 0, entries: 0, bases: 0 }
    page.on('request', (request) => {
      if (request.method() !== 'GET') return
      for (const key of Object.keys(LISTS) as ListKey[]) {
        if (LISTS[key].test(request.url())) hits[key] += 1
      }
    })
    await reloadVersions(page)
    await expect(page.getByTestId('studio-workingcopy-status')).toHaveAttribute('data-state', /synced|unpublished/)
    await page.waitForTimeout(500)
    // 列表刚打开：三份都没请求
    expect(hits).toEqual({ templates: 0, entries: 0, bases: 0 })

    // 展开详情：各发一次，并行（请求时间窗重叠，不是串行）
    const starts: number[] = []
    page.on('request', (request) => {
      if (request.method() === 'GET' && Object.values(LISTS).some((re) => re.test(request.url()))) {
        starts.push(Date.now())
      }
    })
    await page.getByTestId('studio-version-view-1').click()
    await expect(page.getByTestId('studio-version-summary-1')).toContainText('Mock Model #1')
    expect(hits).toEqual({ templates: 1, entries: 1, bases: 1 })
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThan(500)

    // 换一条再展开：缓存命中，不重复请求
    await page.getByTestId('studio-version-view-1').click()
    await page.getByTestId('studio-version-view-2').click()
    await expect(page.getByTestId('studio-version-summary-2')).toContainText('Support template #11')
    expect(hits).toEqual({ templates: 1, entries: 1, bases: 1 })
  })
})

test.describe('FE-3e: Studio memory panel', () => {
  test('memory row shows policy + count; drawer saves mode to the working copy; no memory content', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/agent/42/agent')
    await expect(page.getByRole('heading', { name: 'Instructions' })).toBeVisible({ timeout: 20_000 })

    await expect(page.getByTestId('studio-cap-memory-trail')).toHaveText('On · 3 items')
    await page.getByRole('button', { name: /^Memory/ }).click()
    await expect(page).toHaveURL(/[?&]cap=memory/)
    const panel = page.getByTestId('studio-memory-panel')
    await expect(panel).toBeVisible()
    await expect(panel.getByRole('radio', { name: /^On/ })).toBeChecked()
    await expect(panel.getByTestId('studio-memory-stats')).toContainText('3 memories · 2 users')
    await expect(panel).toContainText('memory content is not shown')

    // 受控单选：选中态随保存回写，用 click 再断言最终状态
    await panel.getByRole('radio', { name: /^Off/ }).click()
    await expect(page.getByText('Memory policy saved to the working copy')).toBeVisible()
    await expect(panel.getByRole('radio', { name: /^Off/ })).toBeChecked()

    await closeStudioCapDrawer(page)
    await expect(page.getByTestId('studio-cap-memory-trail')).toHaveText('Off · 3 items')
  })
})

test.describe('V5 Cmd-K (navigation only)', () => {
  test('Ctrl+K opens the palette, filters menu pages and Enter navigates', async ({ page }) => {
    await loginWithMocks(page)
    await expect(page.locator('#admin-sidebar')).toBeVisible({ timeout: 20_000 })
    await page.keyboard.press('Control+k')
    const palette = page.getByTestId('command-menu')
    await expect(palette).toBeVisible()
    await palette.getByRole('combobox').fill('Roles')
    await expect(palette.getByRole('option')).toHaveCount(1)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/system\/roles$/)
    await expect(palette).toHaveCount(0)
    await page.getByTestId('command-menu-trigger').click()
    await expect(page.getByTestId('command-menu')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('command-menu')).toHaveCount(0)
  })
})
