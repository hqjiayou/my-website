import { expect, test } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

const rowOf = (page: import("@playwright/test").Page, name: string) =>
  page.getByTestId("lab-table").getByRole("row", { name: new RegExp(name.replace(/[.]/g, "\\.")) });

test.describe("workbench: Harness Lab comparison table", () => {
  test("evals: one column per metric, 36 rows, same-model baseline deltas, missing citation is —, rescore only refusal", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/harness-lab");
    const body = page.getByTestId("lab-table").locator("tbody tr");
    await expect(body).toHaveCount(4); // eval ×3 + rescore；run 不进页签
    await expect(page.getByTestId("lab-table").getByText("run-2026-11-08.json")).toHaveCount(0);

    const latest = rowOf(page, "eval-2026-11-09-gpt-4.1-mini.json");
    expect(Math.round((await latest.boundingBox())?.height ?? 0)).toBe(36);
    // 82.0% 相对同模型上一份（11-02，76.0%）+6.0 个百分点，正差为 success 色
    const passed = latest.getByTestId("lab-metric-passed");
    await expect(passed).toHaveText("82.0%+6.0");
    await expect(passed.getByTestId("lab-delta")).toHaveClass(/text-success-emphasis/);
    // 上一份缺 citation_precision：本行只有值、没有差；上一份本身显示「—」
    await expect(latest.getByTestId("lab-metric-citation_precision")).toHaveText("74.0%");
    await expect(rowOf(page, "eval-2026-11-02-gpt-4.1-mini.json").getByTestId("lab-metric-citation_precision")).toHaveText("—");
    // 没有同模型更早评测：不显示差
    await expect(rowOf(page, "eval-2026-11-05-claude-sonnet.json").getByTestId("lab-delta")).toHaveCount(0);
    // rescore 只重判拒答口径
    const rescore = rowOf(page, "rescore-2026-11-06.json");
    await expect(rescore.getByTestId("lab-metric-refusal_correct")).toHaveText("92.0%");
    await expect(rescore.getByTestId("lab-metric-passed")).toHaveCount(0);
    await expect(page.getByTestId("lab-delta-note")).toBeVisible();
  });

  test("experiments: one column per arm with deltas vs the baseline arm", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/harness-lab?tab=experiments");
    const row = rowOf(page, "experiment-2026-11-07-harness.json");
    await expect(row.getByTestId("lab-arm-baseline")).toHaveText("74.0%");
    await expect(row.getByTestId("lab-arm-library")).toHaveText("80.0%+6.0");
    await expect(row.getByTestId("lab-arm-proposer")).toHaveText("83.0%+9.0");
    await expect(page.getByRole("columnheader", { name: "baseline (baseline)" })).toBeVisible();
  });

  test("URL state: tab / kind / model / q / report survive reload; SidePeek Esc clears report", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/harness-lab");
    await page.getByRole("tablist").nth(1).getByRole("tab").nth(1).click();
    await expect(page).toHaveURL(/[?&]kind=eval\b/);
    await page.getByPlaceholder(/./).first().fill("gpt");
    await expect(page).toHaveURL(/[?&]q=gpt\b/);
    await expect(page.getByTestId("lab-table").locator("tbody tr")).toHaveCount(2);
    await rowOf(page, "eval-2026-11-09-gpt-4.1-mini.json").click();
    await expect(page).toHaveURL(/[?&]report=eval-2026-11-09/);
    const peek = page.getByRole("dialog");
    await expect(peek.getByText("keyword_coverage>=0.6 && citation_precision>=0.5").first()).toBeVisible();

    await page.reload();
    await expect(page.getByRole("dialog").getByText("keyword_coverage>=0.6 && citation_precision>=0.5").first()).toBeVisible();
    await expect(page.getByRole("tablist").nth(1).getByRole("tab").nth(1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]report=/);
    await expect(page).toHaveURL(/[?&]q=gpt\b/);

    await page.getByRole("tab", { name: /Three-arm experiments/ }).click();
    await expect(page).toHaveURL(/[?&]tab=experiments\b/);
    await expect(page).not.toHaveURL(/[?&](kind|q)=/);
  });

  test("390: rows become cards, SidePeek fills the width, no horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginWithMocks(page);
    await page.goto("/ai/harness-lab");
    const row = rowOf(page, "eval-2026-11-09-gpt-4.1-mini.json");
    await expect(row).toBeVisible();
    expect(await row.evaluate((el) => getComputedStyle(el).display)).not.toBe("table-row");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await row.click();
    const peek = page.getByRole("dialog");
    await expect(peek).toBeVisible();
    expect(Math.round((await peek.boundingBox())?.width ?? 0)).toBe(390);
  });

  test("list failure shows the shared error state with retry; filter miss shows the empty state", async ({ page }) => {
    await loginWithMocks(page);
    await page.route("**/admin/ai/harness-lab/reports", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ code: 50000, message: "boom", data: null }) }));
    await page.goto("/ai/harness-lab");
    // 共享 ErrorState：统一标题 + 可展开详情（含「报告清单加载失败」）+ 重试
    const alert = page.getByTestId("lab-table").getByRole("alert");
    await expect(alert).toContainText("Failed to load");
    await expect(alert.getByRole("button", { name: /Retry/i })).toBeVisible();

    await page.unroute("**/admin/ai/harness-lab/reports");
    await page.goto("/ai/harness-lab?model=");
    await expect(page.getByTestId("lab-table").locator("tbody tr")).toHaveCount(4);

    await page.goto("/ai/harness-lab?q=zzz-no-match");
    await expect(page.getByTestId("lab-table").getByText(/No matching reports|无匹配报告/)).toBeVisible();
  });
});
