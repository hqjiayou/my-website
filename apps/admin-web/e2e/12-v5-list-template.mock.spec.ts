import { expect, test } from '@playwright/test'

import { loginWithMocks } from './mockApi'

/**
 * V5 列表模板行为（DESIGN_SYSTEM §11.7）：以用户管理为首个落地页。
 * 覆盖：URL 同步（刷新 / 后退）、搜索防抖、`/` 聚焦、Esc 清空、空 / 错误态、批量栏、确认弹窗、行键盘。
 */
test.describe('V5 list template (users)', () => {
  test('filters apply immediately, sync to the URL and survive reload and back', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/system/users')
    const table = page.locator('table.admin-data-table-v5')
    await expect(table.getByText('alice', { exact: true })).toBeVisible()
    await expect(page.getByTestId('list-page-actions').getByRole('button', { name: 'New user' })).toBeVisible()

    // `/` 聚焦搜索；输入后 300ms 防抖写回 URL，无需点击「查询」
    await page.locator('body').click({ position: { x: 5, y: 5 } })
    await page.keyboard.press('/')
    const search = page.getByTestId('list-search')
    await expect(search).toBeFocused()
    await search.fill('ali')
    await expect(page).toHaveURL(/[?&]q=ali/)
    await expect(table.getByText('alice', { exact: true })).toBeVisible()
    await expect(table.getByText('bob', { exact: true })).toHaveCount(0)

    // 状态筛选立即生效并进 URL
    await page.getByRole('combobox', { name: 'Status' }).click()
    await page.getByRole('option', { name: 'Active' }).click()
    await expect(page).toHaveURL(/status=ACTIVE/)

    await page.reload()
    await expect(page.getByTestId('list-search')).toHaveValue('ali')
    await expect(table.getByText('alice', { exact: true })).toBeVisible()

    // Esc 清空搜索
    await page.getByTestId('list-search').focus()
    await page.keyboard.press('Escape')
    await expect(page).not.toHaveURL(/[?&]q=/)

    // 无匹配 → 筛选空态，可一键清除
    await page.getByTestId('list-search').fill('zzz-no-user')
    await expect(page.getByText('No matching records').first()).toBeVisible()
    await page.getByTestId('list-reset').click()
    await expect(page).toHaveURL(/\/system\/users$/)
    await expect(table.getByText('bob', { exact: true })).toBeVisible()
  })

  test('bulk selection shows the bulk bar and destructive actions confirm first', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/system/users')
    const table = page.locator('table.admin-data-table-v5')
    await expect(table.getByText('carol', { exact: true })).toBeVisible()

    // 受保护用户不可选
    const rootRow = table.locator('tbody tr', { hasText: 'root' })
    await expect(rootRow.locator('input[type=checkbox]')).toBeDisabled()

    await table.locator('tbody tr', { hasText: 'bob' }).locator('input[type=checkbox]').check()
    await table.locator('tbody tr', { hasText: 'carol' }).locator('input[type=checkbox]').check()
    const bulk = page.getByTestId('list-bulk-bar')
    await expect(bulk).toContainText('2')

    await bulk.getByRole('button', { name: 'Delete' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Delete 2 users?')
    await expect(page.getByTestId('confirm-dialog')).toContainText('cannot be undone')
    // 焦点默认在取消；Esc＝取消（危险确认也关，§11.2），不执行，焦点回到触发按钮
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(bulk.getByRole('button', { name: 'Delete' })).toBeFocused()
    await expect(table.getByText('carol', { exact: true })).toBeVisible()

    await bulk.getByRole('button', { name: 'Delete' }).click()
    await page.getByTestId('confirm-dialog-confirm').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(table.getByText('carol', { exact: true })).toHaveCount(0)
    await expect(table.getByText('bob', { exact: true })).toHaveCount(0)
    await expect(page.getByTestId('list-bulk-bar')).toHaveCount(0)
  })

  test('rows are keyboard reachable and Enter opens the editor', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/system/users')
    const row = page.locator('table.admin-data-table-v5 tbody tr', { hasText: 'alice' })
    await row.focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('table.admin-data-table-v5 tbody tr', { hasText: 'bob' })).toBeFocused()
    const box = await row.boundingBox()
    // comfortable 密度行 44（G4-B）
    expect(Math.round(box?.height ?? 0)).toBe(44)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
  })

  test('load error shows the error state with retry', async ({ page }) => {
    await loginWithMocks(page)
    await page.route('**/api/admin/users*', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 50000, message: 'boom' }) }),
    )
    await page.goto('/system/users')
    await expect(page.getByRole('button', { name: 'Retry' }).first()).toBeVisible()
  })

  test('390: rows render as cards with labelled fields and no horizontal overflow', async ({ page }) => {
    await loginWithMocks(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/system/users')
    const table = page.locator('table.admin-data-table-v5')
    const row = table.locator('tbody tr', { hasText: 'alice' })
    await expect(row).toBeVisible()
    await expect(table.locator('thead th', { hasText: 'Email' })).toBeHidden()
    expect(await row.evaluate((el) => getComputedStyle(el).display)).toBe('grid')
    await expect(row.locator('td[data-mobile="field"][data-label="Email"]')).toContainText('alice@example.com')
    // 勾选 / 标题 / 操作同一行
    const [check, title, actions] = await Promise.all([
      row.locator('td[data-mobile="select"]').boundingBox(),
      row.locator('td[data-mobile="title"]').boundingBox(),
      row.locator('td[data-mobile="actions"]').boundingBox(),
    ])
    expect(Math.abs((check?.y ?? 0) - (title?.y ?? 0))).toBeLessThan(8)
    expect(Math.abs((actions?.y ?? 0) - (title?.y ?? 0))).toBeLessThan(8)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBe(0)
    // 搜索框占满一行
    const search = await page.getByTestId('list-search').boundingBox()
    expect(search?.width ?? 0).toBeGreaterThan(300)

    // 卡片模式保留「全选本页」：勾上后批量栏出现，受保护用户不计入
    const selectAll = table.locator('thead th[data-mobile="select"] input[type=checkbox]')
    await expect(selectAll).toBeVisible()
    await selectAll.check()
    await expect(page.getByTestId('list-bulk-bar')).toContainText('3')
  })
})

test.describe('V5 list template (roles)', () => {
  test('search syncs to the URL, built-in role is locked, bulk disable confirms then applies', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/system/roles')
    const table = page.locator('table.admin-data-table-v5')
    await expect(table.getByText('ops', { exact: true })).toBeVisible()
    await expect(page.getByTestId('list-page-actions').getByRole('button', { name: /New role|Create role/i })).toBeVisible()

    await page.getByTestId('list-search').fill('view')
    await expect(page).toHaveURL(/[?&]q=view/)
    await expect(table.getByText('ops', { exact: true })).toHaveCount(0)
    await page.reload()
    await expect(page.getByTestId('list-search')).toHaveValue('view')
    await expect(table.getByText('viewer', { exact: true })).toBeVisible()
    await page.getByTestId('list-reset').click()

    const superRow = table.locator('tbody tr', { hasText: 'super_admin' })
    await expect(superRow.locator('input[type=checkbox]')).toBeDisabled()

    await table.locator('tbody tr', { hasText: 'ops' }).locator('input[type=checkbox]').check()
    await page.getByTestId('list-bulk-bar').getByRole('button', { name: 'Disable' }).click()
    await expect(page.getByRole('dialog')).toContainText('Disable 1 roles?')
    await page.getByTestId('confirm-dialog-confirm').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(table.locator('tbody tr', { hasText: 'ops' })).toContainText('Disabled')
  })
})

test.describe('V5 list template (menus)', () => {
  test('tree search keeps ancestors, syncs to the URL, and parents with children cannot be deleted', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/system/menus')
    const table = page.locator('table.admin-data-table-v5')
    await expect(table.getByText('Runtime settings', { exact: true })).toBeVisible()
    await expect(page.getByTestId('list-page-actions')).toBeVisible()

    await page.getByTestId('list-search').fill('harness')
    await expect(page).toHaveURL(/[?&]q=harness/)
    await expect(table.locator('tbody tr')).toHaveCount(2) // Observe（祖先）+ Harness lab
    await expect(table.getByText('Observe', { exact: true })).toBeVisible()
    await page.reload()
    await expect(table.locator('tbody tr')).toHaveCount(2)
    await page.getByTestId('list-reset').click()

    // 折叠：收起 Platform 后其子菜单隐藏，再展开恢复
    const collapse = table.getByRole('button', { name: 'Collapse Platform' })
    await expect(collapse).toHaveAttribute('aria-expanded', 'true')
    await collapse.click()
    await expect(table.getByText('Runtime settings', { exact: true })).toHaveCount(0)
    await table.getByRole('button', { name: 'Expand Platform' }).click()
    await expect(table.getByText('Runtime settings', { exact: true })).toBeVisible()

    // 有子菜单的分组：删除禁用
    const groupRow = table.locator('tbody tr', { hasText: 'admin:menu:system' }).first()
    await groupRow.getByRole('button', { name: /Actions/i }).click()
    await expect(page.getByRole('menuitem', { name: /^Delete/ })).toBeDisabled()
  })
})

test.describe('V5 list template (agents)', () => {
  test('filters and page size sync to the URL and survive reload; Enter on a row opens Studio', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent')
    const table = page.locator('table.admin-data-table-v5')
    await expect(table.getByRole('link', { name: 'Demo Agent' })).toBeVisible()
    await expect(page.getByTestId('list-page-actions').getByRole('button', { name: 'New' })).toBeVisible()

    await page.getByRole('combobox', { name: 'Status' }).click()
    await page.getByRole('option').nth(1).click()
    await expect(page).toHaveURL(/[?&]status=/)
    await page.reload()
    await expect(page).toHaveURL(/[?&]status=/)
    await expect(page.getByTestId('list-reset')).toBeVisible()
    await page.getByTestId('list-reset').click()
    await expect(page).toHaveURL(/\/agent$/)

    // 关键词走后端 keyword 参数，写进 URL
    await page.getByTestId('list-search').fill('other')
    await expect(page).toHaveURL(/[?&]q=other/)
    await expect(table.getByRole('link', { name: 'Demo Agent' })).toHaveCount(0)
    await page.reload()
    await expect(table.getByRole('link', { name: 'Other Agent' })).toBeVisible()
    await page.getByTestId('list-reset').click()

    const row = table.locator('tbody tr', { hasText: 'Other Agent' })
    await expect(row).toBeVisible()
    // G3 Agents 一行信息：身份雙行+模型鏈/能力雙行，行高約 56（非舊 36 單行表）
    await expect
      .poll(async () => {
        const h = Math.round((await row.boundingBox())?.height ?? 0)
        return h >= 52 && h <= 68
      })
      .toBe(true)
    await row.focus()
    await page.keyboard.press('Enter')
    await page.waitForURL('**/agent/43/agent')
  })
})

test.describe('Agent purpose filter (用途口径)', () => {
  test('purpose presets replace site types; legacy ?type=PERSONAL normalizes to GENERAL', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/agent')
    const purpose = page.getByRole('combobox', { name: 'Purpose' })
    await expect(purpose).toBeVisible()
    await purpose.click()
    for (const label of ['All purposes', 'General', 'Support', 'Writing', 'Knowledge', 'Tool', 'Other']) {
      await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible()
    }
    await expect(page.getByRole('option', { name: 'Personal', exact: true })).toHaveCount(0)
    await page.getByRole('option', { name: 'Support', exact: true }).click()
    await expect(page).toHaveURL(/[?&]type=CUSTOMER/)

    // 旧链接旧值：筛选框归一显示新用途（后端 IN 归组同查存量，mock 不过滤）
    await page.goto('/agent?type=PERSONAL')
    await expect(page.getByRole('combobox', { name: 'Purpose' })).toContainText('General')
  })
})

test.describe('V5 list template (knowledge spaces)', () => {
  test('space search syncs to the URL with the selected space and survives reload; actions live in the page header', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/ai/knowledge-bases')
    const search = page.getByTestId('kb-space-search')
    await expect(search).toBeVisible()
    await expect(page.getByTestId('page-header-actions').getByRole('button', { name: /New/ })).toBeVisible()

    await search.fill('fail')
    await expect(page).toHaveURL(/[?&]q=fail/)
    const aside = page.locator('aside').filter({ has: search })
    await expect(aside.getByText('Fail KB')).toBeVisible()
    await expect(aside.getByText('Demo KB')).toHaveCount(0)
    await page.reload()
    await expect(page.getByTestId('kb-space-search')).toHaveValue('fail')
    await page.getByTestId('kb-space-search').press('Escape')
    await expect(page).not.toHaveURL(/[?&]q=/)
  })
})
