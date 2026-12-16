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
    expect(box?.width ?? 0).toBeLessThanOrEqual(720);

    const section = page.getByTestId("settings-runtime-config");
    const model = section.getByLabel("Embedding model");
    await expect(model).toHaveValue("text-embedding-3-small");
    const bar = page.getByTestId("settings-save-bar");
    await expect(bar).toHaveCount(0);

    await model.fill("text-embedding-3-large");
    await expect(bar).toBeVisible();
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
    expect((await shell.boundingBox())?.width ?? 0).toBeLessThanOrEqual(720);
    const bar = page.getByTestId("settings-save-bar");
    await expect(bar).toHaveCount(0);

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
