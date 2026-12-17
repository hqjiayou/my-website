import { expect, test } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

/** 阶段 2 工作台（Langfuse）：对话记录 URL 同步与 J / K 翻条。 */
test.describe("workbench: conversations", () => {
  test("selected conversation and detail view sync to URL and survive reload", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/conversations");
    await page.getByText("Preview debug session").click();
    await expect(page).toHaveURL(/[?&]id=101\b/);
    await page.getByTestId("runs-view-trace").click();
    await expect(page).toHaveURL(/[?&]view=trace\b/);
    await page.reload();
    await expect(page.getByTestId("runs-view-trace")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("#101").first()).toBeVisible();
  });

  test("J / K step through conversations while detail is open, stopping at the ends", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/conversations?id=101");
    await expect(page.getByText("#101").first()).toBeVisible();
    await page.keyboard.press("j");
    await expect(page).toHaveURL(/[?&]id=102\b/);
    await page.keyboard.press("j");
    await expect(page).toHaveURL(/[?&]id=102\b/);
    await page.keyboard.press("k");
    await expect(page).toHaveURL(/[?&]id=101\b/);
  });
});
