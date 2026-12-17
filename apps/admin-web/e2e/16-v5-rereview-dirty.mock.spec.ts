import { expect, test, type Page } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

/**
 * V5 独立复审 N1：带表单的弹窗 / 抽屉在有未保存修改时，Esc 先弹「Unsaved changes」确认，不直接丢弃。
 */
async function expectGuard(page: Page) {
  const dialogs = page.getByRole("dialog");
  const before = await dialogs.count();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  // 继续编辑：确认关闭，原弹窗仍在且内容保留
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toHaveCount(0);
  await expect(dialogs).toHaveCount(before);
}

async function openRowMenu(page: Page, row: string | null, item: string) {
  const rows = page.locator("table tbody tr");
  await (row === null ? rows.first() : rows.filter({ hasText: row })).getByRole("button").last().click();
  await page.getByRole("menuitem", { name: item }).click();
  await expect(page.getByRole("dialog").first()).toBeVisible();
}

/** 有草稿时 Esc 弹确认，再选「放弃并离开」关闭弹窗。 */
async function discardViaEsc(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  await page.getByRole("button", { name: "Discard and leave" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

async function expectCleanClose(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}


/** mock 后端没有用户 / 角色详情与授权读取，这里按列表数据补上。 */
async function mockDetailEndpoints(page: Page) {
  await page.route((url) => /\/admin\/(users|roles)\/\d+(\/(roles|permissions))?$/.test(url.pathname), (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const parts = new URL(route.request().url()).pathname.replace(/^.*\/admin\//, "").split("/");
    const id = Number(parts[1]);
    const ok = (data: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ code: 0, data }) });
    if (parts[0] === "users" && parts[2] === undefined) {
      const users: Record<number, unknown> = {
        2: { id: 2, userCode: "ADMIN_000002", username: "alice", displayName: "Alice Chen", email: "alice@example.com", phone: "13800000001", status: "ACTIVE", protectedUser: false },
      };
      return ok(users[id] ?? null);
    }
    if (parts[0] === "users" && parts[2] === "roles") return ok({ userId: id, roles: [] });
    if (parts[0] === "roles" && parts[2] === undefined) {
      return ok({ id, roleCode: "ops", roleName: "Operations", status: "ACTIVE", description: "Runs agents" });
    }
    if (parts[0] === "roles" && parts[2] === "permissions") return ok({ roleId: id, roleCode: "ops", permissions: [] });
    return route.fallback();
  });
}

test.describe("V5 rereview: dirty guard on form dialogs", () => {
  test("users: create / edit / assign roles", async ({ page }) => {
    await loginWithMocks(page);
    await mockDetailEndpoints(page);
    await page.goto("/system/users");
    await page.getByRole("button", { name: "New user" }).click();
    let dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await expectCleanClose(page);

    await page.getByRole("button", { name: "New user" }).click();
    await dlg.locator("input").first().fill("e2e-user");
    await expectGuard(page);
    await discardViaEsc(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 编辑：点行打开
    await openRowMenu(page, "alice", "Edit");
    dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await expectCleanClose(page);
    await openRowMenu(page, "alice", "Edit");
    // 等详情加载并 reset 后再改，避免异步 reset 覆盖输入
    await expect(dlg.locator("input:not([disabled])").first()).toHaveValue("Alice Chen");
    await dlg.locator("input:not([disabled])").first().fill("changed name");
    await expectGuard(page);
    await discardViaEsc(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 分配角色：改勾选后 Esc 先确认
    await openRowMenu(page, "alice", "Assign roles");
    dlg = page.getByRole("dialog").first();
    await expect(dlg.locator("input[type=checkbox]").first()).toBeVisible();
    await expectCleanClose(page);
    await openRowMenu(page, "alice", "Assign roles");
    await dlg.locator("input[type=checkbox]").first().click();
    await expectGuard(page);
  });

  test("roles: create / edit / permissions", async ({ page }) => {
    await loginWithMocks(page);
    await mockDetailEndpoints(page);
    await page.goto("/system/roles");
    await page.getByRole("button", { name: "New role" }).click();
    const dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await expectCleanClose(page);
    await page.getByRole("button", { name: "New role" }).click();
    await dlg.locator("input").first().fill("e2e-role");
    await expectGuard(page);
    await discardViaEsc(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await openRowMenu(page, "ops", "Edit");
    await expect(dlg).toBeVisible();
    await expect(dlg.locator("input:not([disabled])").first()).toBeVisible();
    await expectCleanClose(page);
    await openRowMenu(page, "ops", "Edit");
    await expect(dlg.locator("input:not([disabled])").first()).toHaveValue("Operations");
    await dlg.locator("input:not([disabled])").first().fill("renamed role");
    await expectGuard(page);
    await discardViaEsc(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 分配菜单权限
    await openRowMenu(page, "ops", "Assign menus");
    await expect(dlg.locator("input[type=checkbox]").first()).toBeVisible();
    await expectCleanClose(page);
    await openRowMenu(page, "ops", "Assign menus");
    await dlg.locator("input[type=checkbox]").first().click();
    await expectGuard(page);
  });

  test("agents: create dialog", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/agent/create");
    const dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await dlg.locator("form input").first().fill("E2E Agent");
    await expectGuard(page);
  });

  test("knowledge spaces: create dialog", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/knowledge-bases");
    await page.getByRole("button", { name: "New knowledge space" }).click();
    const dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await dlg.locator("input").first().fill("E2E KB");
    await expectGuard(page);
  });

  test("menus: create dialog", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/system/menus");
    await page.getByRole("button", { name: "New menu" }).click();
    const dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await dlg.locator("input:not([disabled])").first().fill("e2e.menu");
    await expectGuard(page);
  });

  test("mcp: import JSON dialog", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/mcp-servers");
    await page.getByRole("button", { name: "Import JSON" }).click();
    const dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await dlg.locator("textarea").fill("{}");
    await expectGuard(page);
  });

  test("settings: issue gateway key dialog", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/settings");
    await page.getByTestId("settings-gateway-keys").getByRole("button", { name: "Issue" }).click();
    const dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await dlg.locator("input").first().fill("e2e key");
    await expectGuard(page);
  });
});

  test("knowledge spaces: new document drawer", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/knowledge-bases");
    await page.getByRole("button", { name: "New document" }).click();
    const dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await dlg.locator("input").first().fill("E2E doc");
    await expectGuard(page);
  });

  test("knowledge spaces: upload dialog", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/knowledge-bases");
    await page.getByRole("button", { name: "Upload file" }).click();
    const dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await expectCleanClose(page);
    await page.getByRole("button", { name: "Upload file" }).click();
    await dlg.locator("input[type=file]").first().setInputFiles({ name: "e2e.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expectGuard(page);
  });

  test("proxy services: new client key dialog", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/model-entries?tab=proxy");
    await page.getByRole("button", { name: "New client key" }).click();
    const dlg = page.getByRole("dialog").first();
    await expect(dlg).toBeVisible();
    await dlg.locator("input").first().fill("e2e-key");
    await expectGuard(page);
  });
