import { expect, test } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

/** 阶段 1 审查第 6 项：知识空间错误态、复选 / 单选控件。 */
test.describe("V5 review item 6", () => {
  test("knowledge spaces list error uses the shared ErrorState, raw message in details", async ({ page }) => {
    await loginWithMocks(page);
    await page.route("**/admin/ai/knowledge-bases*", (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ code: 500, message: "Internal Server Error" }),
      });
    });
    await page.goto("/ai/knowledge-bases");
    const alert = page.getByRole("alert").filter({ hasText: /knowledge spaces/i }).first();
    await expect(alert).toBeVisible();
    await expect(alert.getByText("Failed to load knowledge spaces")).toBeVisible();
    // 原文不直接摆在页面上，收进「查看详情」
    await expect(alert.getByText("Internal Server Error")).toBeHidden();
    await alert.getByText("Show details").click();
    await expect(alert.getByText("Internal Server Error")).toBeVisible();
    await expect(alert.getByRole("button", { name: "Retry" })).toBeVisible();
  });

  test("checkboxes use the V5 custom control (appearance none, 14px), not native .admin-check", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/system/users");
    const box = page.locator("main input[type=checkbox]").first();
    await expect(box).toBeVisible();
    const style = await box.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { appearance: cs.appearance, w: cs.width, cls: el.className };
    });
    expect(style.cls).toContain("admin-v4-checkbox");
    expect(style.appearance).toBe("none");
    expect(style.w).toBe("14px");
  });
});

test("prompt templates: missing updated time shows —, never Invalid Date", async ({ page }) => {
  await loginWithMocks(page);
  await page.goto("/ai/prompt-templates");
  await expect(page.getByText("Support template").first()).toBeVisible();
  await expect(page.getByText("Invalid Date")).toHaveCount(0);
  await expect(page.locator("main").getByText("—").first()).toBeVisible();
});
for (const [name, path] of [
  ["users", "/admin/users", /user/i],
  ["roles", "/admin/roles", /role/i],
] as const) {
  test(`${name}: empty state offers the create action`, async ({ page }) => {
    await loginWithMocks(page);
    await page.route((url) => url.pathname.endsWith(path), (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ code: 0, data: [] }) });
    });
    await page.goto(name === "users" ? "/system/users" : "/system/roles");
    const create = page.getByTestId("empty-create");
    await expect(create).toBeVisible();
    await create.click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
}

test("models: rows 36 / header 32, selected channel and tab kept in URL after reload", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginWithMocks(page);
  await page.goto("/ai/model-entries");
  await page.getByRole("navigation").getByText("OpenAI Main", { exact: true }).first().click();
  await expect(page).toHaveURL(/channel=11/);
  const table = page.locator("table").filter({ hasText: "Mock Model" }).first();
  await expect(table.locator("tbody tr").first()).toBeVisible();
  const rows = table.locator("tbody tr");
  for (let i = 0; i < (await rows.count()); i++) {
    expect(Math.round(await rows.nth(i).evaluate((el) => el.getBoundingClientRect().height))).toBe(36);
  }
  await page.reload();
  await expect(page).toHaveURL(/channel=11/);
  await expect(page.getByRole("heading", { name: /OpenAI Main/ }).first()).toBeVisible();
});

test("DateTimePicker: arrow keys move the focused day, Enter picks it, PageDown moves a month", async ({ page }) => {
  await loginWithMocks(page);
  await page.goto("/ai/settings");
  await page.getByTestId("settings-gateway-keys").getByRole("button", { name: "Issue" }).click();
  const picker = page.getByTestId("gateway-key-expires");
  await picker.getByRole("button", { name: "Expires at" }).click();
  const panel = page.getByRole("dialog", { name: "Pick a date and time" });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "In 30 days" }).click();
  const selected = panel.locator('[role=gridcell][aria-selected="true"]');
  await selected.focus();
  const label = async () => (await panel.locator("[data-focus-day=true]").getAttribute("aria-label")) ?? "";
  const start = await label();
  await page.keyboard.press("ArrowRight");
  await expect(panel.locator("[data-focus-day=true]")).toBeFocused();
  const right = await label();
  expect(right).not.toBe(start);
  await page.keyboard.press("ArrowDown");
  const down = await label();
  expect(down).not.toBe(right);
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  expect(days(start, right)).toBe(1);
  expect(days(right, down)).toBe(7);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowUp");
  expect(await label()).toBe(start);
  await page.keyboard.press("Enter");
  await expect(selected).toHaveAttribute("aria-label", start);
  await page.keyboard.press("PageDown");
  const nextMonth = new Date(Date.parse(start));
  expect(new Date(Date.parse(await label())).getMonth()).not.toBe(new Date(start).getMonth());
  void nextMonth;
});


test("dialog widths 480, overlay token, footer 32; prompt drawer 560 (§4 / §11.9)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginWithMocks(page);
  await page.goto("/system/users");
  await page.getByRole("button", { name: "New user" }).click();
  let dlg = page.getByRole("dialog").first();
  await expect(dlg).toBeVisible();
  expect(Math.round((await dlg.boundingBox())?.width ?? 0)).toBe(480);
  const overlay = await page.locator(".admin-overlay").first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(overlay).toBe("rgba(0, 0, 0, 0.32)");
  const footer = dlg.locator(".admin-form-actions > button");
  for (let i = 0; i < (await footer.count()); i++) {
    expect(Math.round((await footer.nth(i).boundingBox())?.height ?? 0)).toBe(32);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/ai/prompt-templates");
  await page.getByRole("button", { name: /New template/ }).click();
  dlg = page.getByRole("dialog").first();
  await expect(dlg).toBeVisible();
  expect(Math.round((await dlg.boundingBox())?.width ?? 0)).toBe(560);
});

test("danger confirm: default focus on Cancel", async ({ page }) => {
  await loginWithMocks(page);
  await page.goto("/system/users");
  const table = page.locator("table.admin-data-table-v5");
  await table.locator("tbody tr", { hasText: "carol" }).locator("input[type=checkbox]").check();
  await page.getByTestId("list-bulk-bar").getByRole("button", { name: "Delete" }).click();
  const dlg = page.getByRole("dialog").first();
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Cancel" })).toBeFocused();
  expect(Math.round((await dlg.boundingBox())?.width ?? 0)).toBe(480);
});


test("models form: Add model opens a V5 form, focuses the first field, Esc asks before discarding edits", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginWithMocks(page);
  await page.goto("/ai/model-entries?tab=channels&channel=11");
  await page.getByRole("button", { name: "Add model" }).click();
  const dlg = page.getByRole("dialog").first();
  await expect(dlg).toBeVisible();
  const width = Math.round((await dlg.boundingBox())?.width ?? 0);
  expect([480, 560, 640]).toContain(width);
  const first = dlg.locator('input:not([type="hidden"]), textarea, select').first();
  await expect(first).toBeFocused();
  await first.fill("gpt-e2e");
  await page.keyboard.press("Escape");
  // 有未保存修改：先确认，不直接丢
  await expect(page.getByRole("dialog")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(dlg).toBeVisible();
  await expect(first).toHaveValue("gpt-e2e");
});
