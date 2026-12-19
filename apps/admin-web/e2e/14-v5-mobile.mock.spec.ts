import { expect, test } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

/**
 * V5 §10 移动端（<640）：内容内边距 16、主要可点区域 ≥ 44、页头只留主操作其余收进「⋯」、顶栏无「工作区 /」。
 * 桌面对照：側欄項 32（G3-A 控件 28→32）。
 */
test.describe("V5 mobile §10", () => {
  test("390: padding 16, 44 hit areas, header actions fold into ⋯", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginWithMocks(page);
    await page.goto("/ai/mcp-servers");
    const actions = page.getByTestId("page-header-actions");
    await expect(actions).toBeVisible();

    const main = page.locator("main.admin-main");
    expect(await main.evaluate((el) => getComputedStyle(el).paddingLeft)).toBe("16px");

    // 主操作留在页头，次操作（Import JSON）收进「⋯」
    const more = actions.getByTestId("page-header-more");
    await expect(more).toBeVisible();
    await expect(actions.getByTestId("mcp-add-server")).toBeVisible();
    await expect(actions.getByRole("button", { name: "Import JSON" })).toHaveCount(0);
    // 按鈕視覺高 32（G3-A 默認控件），可點區經透明 ::before 擴到 44×44：中心上下左右 21px 處仍命中按鈕本身
    for (const el of [more, actions.getByTestId("mcp-add-server")]) {
      expect(Math.round((await el.boundingBox())?.height ?? 0)).toBe(32);
      const hits = await el.evaluate((node) => {
        const r = node.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        return [[cx, cy - 21], [cx, cy + 21], [cx - 21, cy], [cx + 21, cy]].map(([x, y]) => {
          const hit = document.elementFromPoint(x, y);
          return hit === node || node.contains(hit);
        });
      });
      expect(hits).toEqual([true, true, true, true]);
    }
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    const panel = page.getByTestId("page-header-more-panel");
    await expect(panel.getByRole("button", { name: "Import JSON" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(more).toBeFocused();

    // 顶栏：无「工作区 /」上级，按钮触控 44
    const header = page.locator("header.admin-header");
    await expect(header.getByTestId("header-crumb-parent")).toBeHidden();
    // 搜索框 44 高（字段直接加高）
    const search = page.getByTestId("page-header-actions").locator("xpath=ancestor::main").locator("input").first();
    if (await search.count()) expect(Math.round((await search.boundingBox())?.height ?? 0)).toBeGreaterThanOrEqual(44);
  });

  test("1440: header actions inline, sidebar items 32", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginWithMocks(page);
    await page.goto("/ai/mcp-servers");
    const actions = page.getByTestId("page-header-actions");
    await expect(actions.getByRole("button", { name: "Import JSON" })).toBeVisible();
    await expect(actions.getByTestId("page-header-more")).toHaveCount(0);
    const nav = page.locator(".admin-nav-item").first();
    expect(Math.round((await nav.boundingBox())?.height ?? 0)).toBe(32);
  });
});
