import { expect, test } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

test.describe("workbench: AI usage dashboard", () => {
  test("KPIs, stacked chart, breakdown share and URL-synced toggles", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/usage");
    const kpis = page.getByTestId("usage-kpi");
    await expect(kpis).toHaveCount(4);
    // mock 是确定性数据：KPI 必须是真实数字，不是占位「—」
    await expect(kpis.nth(0)).not.toContainText("—");
    await expect(page.getByTestId("usage-chart").locator(".recharts-bar-rectangle").first()).toBeVisible();
    await expect(page.getByTestId("usage-legend")).toBeVisible();

    await page.getByTestId("usage-trend-mode-calls").click();
    await expect(page).toHaveURL(/[?&]trend=calls\b/);
    await page.getByTestId("usage-trend-mode-table").click();
    await expect(page.getByTestId("usage-trend").getByRole("row")).toHaveCount(15);

    const shares = page.getByTestId("usage-breakdown").getByTestId("usage-share");
    await expect(shares).toHaveCount(4);
    await expect(shares.first()).toContainText("52.0%");
    await page.getByTestId("usage-breakdown-mode-model").click();
    await expect(page).toHaveURL(/[?&]by=model\b/);
    await expect(page.getByTestId("usage-breakdown")).toContainText("gpt-4.1-mini");

    await page.reload();
    await expect(page.getByTestId("usage-trend-mode-table")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("usage-breakdown-mode-model")).toHaveAttribute("aria-pressed", "true");
  });

  test("source / days in the URL drive the request params", async ({ page }) => {
    await loginWithMocks(page);
    const req = page.waitForRequest((r) => r.url().includes("/admin/ai/usage") && r.url().includes("source=PORTAL") && r.url().includes("days=30"));
    await page.goto("/ai/usage?source=PORTAL&days=30");
    await req;
    await expect(page.getByRole("tab", { selected: true })).toHaveCount(2);
    await expect(page.getByTestId("usage-chart")).toBeVisible();
  });

  test("empty window shows the empty state, not a zero chart", async ({ page }) => {
    await loginWithMocks(page);
    await page.route("**/admin/ai/usage**", (route) =>
      route.fulfill({ contentType: "application/json", body: JSON.stringify({ code: 0, message: "ok", data: { daily: [], byAgent: [], byModel: [], recent: [] } }) }),
    );
    await page.goto("/ai/usage");
    await expect(page.getByTestId("usage-trend-empty")).toBeVisible();
    await expect(page.getByTestId("usage-chart")).toHaveCount(0);
  });

  test("390: KPIs in two columns, no horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginWithMocks(page);
    await page.goto("/ai/usage");
    await expect(page.getByTestId("usage-chart")).toBeVisible();
    const tops = await page.getByTestId("usage-kpi").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(tops[0]).toBe(tops[1]);
    expect(tops[2]).toBeGreaterThan(tops[0]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
