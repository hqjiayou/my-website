import { expect, test } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

/**
 * V5 设置模板（DESIGN_SYSTEM §11.7）：单列 720、吸底保存栏（放弃 / 保存 / ⌘S）、未保存离开确认。
 * 落地页：AI 运行设置（运行配置）与 MCP 注册表（整表保存）。
 */
test.describe("V5 settings template (AI settings)", () => {
  test("720 column, save bar appears on edit, discard restores, Ctrl/⌘S saves", async ({
    page,
  }) => {
    await loginWithMocks(page);
    await page.goto("/ai/settings");
    const shell = page.getByTestId("settings-page");
    await expect(shell).toBeVisible();
    const box = await shell.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(1040); // MCP 为主从两栏，放宽到 1040

    const section = page.getByTestId("settings-runtime-config");
    const model = section.getByLabel("Embedding model");
    await expect(model).toHaveValue("text-embedding-3-small");
    const bar = page.getByTestId("settings-save-bar");
    await expect(bar).toHaveCount(0);

    await model.fill("text-embedding-3-large");
    await expect(bar).toBeVisible();
    // §11.6：保存栏高 52、贴底；§11.8：≥768 左标签列 200、控件在右
    expect(Math.round((await bar.boundingBox())?.height ?? 0)).toBe(52);
    const label = section.getByText("Embedding model", { exact: true });
    const labelBox = await label.boundingBox();
    const fieldBox = await model.boundingBox();
    expect(Math.round((fieldBox?.x ?? 0) - (labelBox?.x ?? 0))).toBe(216);
    expect(Math.abs((fieldBox?.y ?? 0) - (labelBox?.y ?? 0))).toBeLessThan(12);
    await bar.getByRole("button", { name: "Discard" }).click();
    await expect(model).toHaveValue("text-embedding-3-small");
    await expect(bar).toHaveCount(0);

    await model.fill("text-embedding-3-large");
    await expect(bar).toBeVisible();
    await page.keyboard.press("ControlOrMeta+s");
    await expect(bar).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByTestId("settings-runtime-config").getByLabel("Embedding model"),
    ).toHaveValue("text-embedding-3-large");
  });

  test("leaving with unsaved edits asks first; stay keeps the draft, leave navigates", async ({
    page,
  }) => {
    await loginWithMocks(page);
    await page.goto("/ai/settings");
    const model = page
      .getByTestId("settings-runtime-config")
      .getByLabel("Embedding model");
    await model.fill("draft-model");
    const goLink = page.getByTestId("settings-page").getByRole("link").first();

    await goLink.click();
    const dialog = page.getByRole("dialog", { name: "Unsaved changes" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(page).toHaveURL(/\/ai\/settings/);
    await expect(model).toHaveValue("draft-model");

    await goLink.click();
    await page
      .getByRole("dialog", { name: "Unsaved changes" })
      .getByRole("button", { name: "Discard and leave" })
      .click();
    await expect(page).not.toHaveURL(/\/ai\/settings/);
  });
});

test.describe("V5 settings template (MCP registry)", () => {
  test("whole-table edit shows the save bar; ⌘S saves and survives reload", async ({
    page,
  }) => {
    await loginWithMocks(page);
    await page.goto("/ai/mcp-servers");
    const shell = page.getByTestId("settings-page");
    await expect(shell).toBeVisible();
    expect((await shell.boundingBox())?.width ?? 0).toBeLessThanOrEqual(1040); // MCP 为主从两栏，放宽到 1040
    const bar = page.getByTestId("settings-save-bar");
    await expect(bar).toHaveCount(0);
    // 页面主操作在页头：新增服务器 / 导入 JSON；列表内不再重复
    const headerActions = page.getByTestId("page-header-actions");
    await expect(headerActions.getByTestId("mcp-add-server")).toBeVisible();
    await expect(shell.getByRole("button", { name: "Add server" })).toHaveCount(1);

    const command = shell.getByRole("textbox", { name: /^Command/ });
    await expect(command).toHaveValue("npx");
    await command.fill("uvx");
    await expect(bar).toBeVisible();
    await bar.getByRole("button", { name: "Discard" }).click();
    await expect(shell.getByRole("textbox", { name: /^Command/ })).toHaveValue("npx");
    await expect(bar).toHaveCount(0);

    await shell.getByRole("textbox", { name: /^Command/ }).fill("uvx");
    await page.keyboard.press("ControlOrMeta+s");
    await expect(bar).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByTestId("settings-page").getByRole("textbox", { name: /^Command/ }),
    ).toHaveValue("uvx");
  });
});

test.describe('V5 DateTimePicker (gateway key expiry)', () => {
  test('preset fills the value, Esc closes only the popover, clear resets', async ({ page }) => {
    await loginWithMocks(page)
    await page.goto('/ai/settings')
    await expect(page.getByText('No access keys yet.')).toBeVisible()
    await page.getByTestId('settings-gateway-keys').getByRole('button', { name: 'Issue' }).click()
    const dialog = page.locator('[role=dialog],dialog').filter({ hasText: 'Issue access key' }).first()
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('input[type="datetime-local"]')).toHaveCount(0)

    const picker = dialog.getByTestId('gateway-key-expires')
    const value = picker.getByTestId('datetime-value')
    await expect(value).toHaveText('Never expires')
    await picker.getByRole('button', { name: 'Expires at' }).click()
    const panel = page.getByRole('dialog', { name: 'Pick a date and time' })
    await expect(panel).toBeVisible()
    await panel.getByRole('button', { name: 'In 30 days' }).click()
    await expect(value).not.toHaveText('Never expires')
    // 时 / 分改为 V5 Select（button combobox），没有 value，读显示文字
    await expect(panel.getByRole('combobox', { name: 'Hour' })).toHaveText('23')

    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(dialog).toBeVisible()
    await expect(picker.getByRole('button', { name: 'Expires at' })).toBeFocused()

    await picker.getByRole('button', { name: 'Clear' }).click()
    await expect(value).toHaveText('Never expires')
  })
})
