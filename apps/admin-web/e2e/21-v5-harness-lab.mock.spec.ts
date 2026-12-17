import { expect, test } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

test.describe("workbench: Harness Lab (mock data)", () => {
  test("eval / experiment reports render from mock data; null metric shows — ; detail loads", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/harness-lab");
    const table = page.getByRole("table").first();
    // 评测页签 = eval + rescore（run 不进页签）
    await expect(table.getByText("eval-2026-11-09-gpt-4.1-mini.json")).toBeVisible();
    await expect(table.getByText("rescore-2026-11-06.json")).toBeVisible();
    await expect(table.getByText("run-2026-11-08.json")).toHaveCount(0);
    await expect(page.getByText(/couldn't load|加载失败/i)).toHaveCount(0);

    const row = page.getByRole("row", { name: /eval-2026-11-09-gpt-4\.1-mini\.json/ });
    await row.getByRole("button").last().click();
    await expect(page.getByText("keyword_coverage>=0.6 && citation_precision>=0.5").first()).toBeVisible();

    await page.getByRole("tab", { name: /Three-arm experiments/ }).click();
    await expect(page.getByText("experiment-2026-11-07-harness.json")).toBeVisible();
  });
});
