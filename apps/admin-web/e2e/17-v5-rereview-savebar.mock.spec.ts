import { expect, test, type Page } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

/**
 * V5 独立复审 N4：保存栏不遮挡内容（§11.6）。保存栏在滚动区之外的底部，
 * 滚动区内任何字段在任何滚动位置都不会进入保存栏的区域；滚到底时最后一个控件完整可见。
 */
async function checkBar(page: Page, anchor: ReturnType<Page["locator"]>) {
  const bar = page.getByTestId("settings-save-bar");
  await expect(bar).toBeVisible();
  const slot = page.getByTestId("settings-save-bar-slot");
  // 保存栏在滚动容器之外
  expect(await bar.evaluate((el) => !el.closest("[data-testid=settings-scroll]") && !!el.closest("[data-testid=settings-save-bar-slot]"))).toBe(true);
  await expect(slot).toBeVisible();
  const result = await page.getByTestId("settings-scroll").evaluate((el) => {
    const fields = [...el.querySelectorAll<HTMLElement>("input, textarea, select, button")].filter(
      (f) => f.offsetParent !== null && !f.closest("[hidden]"),
    );
    const max = el.scrollHeight - el.clientHeight;
    let covered = 0;
    for (let t = 0; t <= max + 20; t += 20) {
      el.scrollTop = t;
      const s = el.getBoundingClientRect();
      const b = document.querySelector("[data-testid=settings-save-bar]")!.getBoundingClientRect();
      if (s.bottom > b.top + 1) covered += 1000;
      for (const f of fields) {
        const r = f.getBoundingClientRect();
        // 字段可见部分（裁到滚动区）与保存栏相交
        const visBottom = Math.min(r.bottom, s.bottom);
        if (r.top < s.bottom && visBottom > s.top && visBottom > b.top + 1) covered++;
      }
    }
    el.scrollTop = el.scrollHeight;
    const b = document.querySelector("[data-testid=settings-save-bar]")!.getBoundingClientRect();
    const last = fields[fields.length - 1].getBoundingClientRect();
    return { covered, lastBottom: last.bottom, barTop: b.top, barHeight: b.height };
  });
  expect(result.covered).toBe(0);
  expect(result.lastBottom).toBeLessThanOrEqual(result.barTop + 1);
  expect(Math.round(result.barHeight)).toBe(52);
  // 锚点字段（如 Gemini API key）滚入视野后完整位于保存栏之上
  await anchor.scrollIntoViewIfNeeded();
  const a = (await anchor.boundingBox())!;
  const b = (await bar.boundingBox())!;
  expect(a.y + a.height).toBeLessThanOrEqual(b.y + 1);
}

for (const [w, h] of [[1440, 900], [1440, 600], [390, 844]] as const) {
  test(`AI settings save bar does not cover fields (${w}x${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await loginWithMocks(page);
    await page.goto("/ai/settings");
    const gemini = page.locator("input[type=password]").first();
    await expect(gemini).toBeVisible();
    await gemini.fill("abc");
    await checkBar(page, gemini);
  });

  test(`MCP save bar does not cover fields (${w}x${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await loginWithMocks(page);
    await page.goto("/ai/mcp-servers");
    const command = page.getByRole("textbox", { name: "Command *" });
    await expect(command).toBeVisible();
    await command.fill("npx -y");
    await checkBar(page, command);
  });
}
