import { expect, test } from "@playwright/test";

import { loginWithMocks } from "./mockApi";

/** 阶段 2 工作台（Langfuse）：对话记录表格 + 560 SidePeek + URL 同步 + J / K 翻条。 */
test.describe("workbench: conversations", () => {
  test("table rows are 44 (comfortable), breadcrumb matches the page title", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/conversations");
    const rows = page.getByTestId("conversations-workbench").locator("tbody tr");
    await expect(rows).toHaveCount(2);
    expect(Math.round((await rows.first().boundingBox())?.height ?? 0)).toBe(44);
    await expect(page.locator("header.admin-header")).toContainText("Conversations");
    await expect(page.locator("header.admin-header")).not.toContainText("Workspace /");
  });

  test("row opens a 560 SidePeek; Esc closes it and focus returns to the row", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginWithMocks(page);
    await page.goto("/ai/conversations");
    const row = page.getByRole("row", { name: /Preview debug session/ });
    await row.focus();
    await page.keyboard.press("Enter");
    const peek = page.getByRole("dialog");
    await expect(peek).toBeVisible();
    expect(Math.round((await peek.boundingBox())?.width ?? 0)).toBe(560);
    await expect(peek.getByText("Hello from preview")).toBeVisible();
    await expect(page).toHaveURL(/[?&]id=101\b/);
    await page.keyboard.press("Escape");
    await expect(peek).toHaveCount(0);
    await expect(page).not.toHaveURL(/[?&]id=/);
    await expect(row).toBeFocused();
  });

  test("selected conversation and detail view sync to URL and survive reload", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/conversations");
    await page.getByRole("row", { name: /Preview debug session/ }).click();
    await expect(page).toHaveURL(/[?&]id=101\b/);
    await page.getByTestId("runs-view-trace").click();
    await expect(page).toHaveURL(/[?&]view=trace\b/);
    await page.reload();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByTestId("runs-view-trace")).toHaveAttribute("aria-pressed", "true");
  });

  test("J / K step while open, stop at the ends, focus returns to the last row; ignored in inputs", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/conversations?id=101");
    // 深链直接打开：列表加载完（标题从「会话 #101」变成会话名）后才能翻条
    await expect(page.getByRole("dialog").getByRole("heading")).toHaveText("Preview debug session");
    await page.keyboard.press("j");
    await expect(page).toHaveURL(/[?&]id=102\b/);
    await expect(page.getByRole("dialog").getByRole("heading")).toHaveText("Portal user chat");
    await page.keyboard.press("j");
    await expect(page).toHaveURL(/[?&]id=102\b/);
    await page.keyboard.press("k");
    await expect(page).toHaveURL(/[?&]id=101\b/);
    await expect(page.getByRole("dialog").getByRole("heading")).toHaveText("Preview debug session");
    await page.keyboard.press("j");
    await expect(page).toHaveURL(/[?&]id=102\b/);
    await expect(page.getByRole("dialog").getByRole("heading")).toHaveText("Portal user chat");

    // 输入框里打 j / k 不翻条
    await page.evaluate(() => {
      const input = document.createElement("input");
      input.setAttribute("data-testid", "probe-input");
      document.querySelector('[role="dialog"]')?.appendChild(input);
    });
    await page.getByTestId("probe-input").focus();
    await page.keyboard.type("kkj");
    await expect(page).toHaveURL(/[?&]id=102\b/);
    await expect(page.getByTestId("probe-input")).toHaveValue("kkj");

    await page.getByRole("dialog").getByRole("heading").focus();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("row", { name: /Portal user chat/ })).toBeFocused();
  });

  test("Cmd-K opened over SidePeek: Esc closes the palette, not the SidePeek underneath", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/conversations?id=101");
    await expect(page.getByRole("dialog").getByRole("heading")).toHaveText("Preview debug session");
    await page.keyboard.press("Control+k");
    await expect(page.getByTestId("command-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("command-menu")).toHaveCount(0);
    await expect(page.getByRole("dialog").getByRole("heading")).toHaveText("Preview debug session");
    await expect(page).toHaveURL(/[?&]id=101\b/);
  });

  test("390: conversations render as cards and the peek fills the width", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginWithMocks(page);
    await page.goto("/ai/conversations");
    const row = page.getByRole("row", { name: /Preview debug session/ });
    await expect(row).toBeVisible();
    expect(await row.evaluate((el) => getComputedStyle(el).display)).not.toBe("table-row");
    await row.click();
    const peek = page.getByRole("dialog");
    await expect(peek).toBeVisible();
    expect(Math.round((await peek.boundingBox())?.width ?? 0)).toBe(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("trace tab: waterfall bars use real durations only; Preview / JSON toggle syncs to URL", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/conversations?id=102&view=trace");
    const turn = page.getByTestId("runs-trace-turn");
    await expect(turn).toHaveCount(1);
    await expect(turn.getByTestId("trace-span-bar")).toHaveCount(2);
    // 根节点用 trace.durationMs（700），工具节点自带 40；没有时钟就显示「—」而不是编一个
    await expect(turn.getByTestId("trace-span-duration")).toHaveText(["700 ms", "40 ms"]);
    await page.getByTestId("runs-trace-mode-json").click();
    await expect(page).toHaveURL(/[?&]trace=json\b/);
    await expect(page.getByTestId("runs-trace-json")).toContainText('"traceId": "019a0000-0000-7000-8000-0000000000f1"');
    await expect(turn.getByTestId("trace-span-bar")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("runs-trace-mode-json")).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("runs-trace-mode-preview").click();
    await expect(page).not.toHaveURL(/[?&]trace=/);

    await page.goto("/ai/conversations?id=101&view=trace");
    await expect(page.getByTestId("runs-trace-turn").getByTestId("trace-span-duration")).toHaveText(["900 ms", "—", "—"]);
  });
});


test.describe("workbench: Studio Runs", () => {
  test("same V5 table + SidePeek: 44 rows, Esc returns focus, J / K steps, trace waterfall + JSON", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/agent/42/agent/runs");
    const row = page.getByRole("row", { name: /Preview debug session/ });
    await expect(row).toBeVisible();
    expect(Math.round((await row.boundingBox())?.height ?? 0)).toBe(44);
    await row.focus();
    await page.keyboard.press("Enter");
    const peek = page.getByRole("dialog");
    await expect(peek.getByRole("heading")).toHaveText("Preview debug session");
    expect(Math.round((await peek.boundingBox())?.width ?? 0)).toBe(560);
    await page.keyboard.press("j");
    await expect(page).toHaveURL(/[?&]id=102\b/);
    await expect(peek.getByRole("heading")).toHaveText("Portal user chat");
    await peek.getByTestId("runs-view-trace").click();
    await expect(peek.getByTestId("trace-span-bar")).toHaveCount(2);
    await peek.getByTestId("runs-trace-mode-json").click();
    await expect(peek.getByTestId("runs-trace-json")).toBeVisible();
    await peek.getByRole("heading").focus();
    await page.keyboard.press("Escape");
    await expect(peek).toHaveCount(0);
    await expect(page.getByRole("row", { name: /Portal user chat/ })).toBeFocused();
  });

  test("390: Studio Runs render as cards and the peek fills the width", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginWithMocks(page);
    await page.goto("/agent/42/agent/runs");
    const row = page.getByRole("row", { name: /Preview debug session/ });
    await expect(row).toBeVisible();
    expect(await row.evaluate((el) => getComputedStyle(el).display)).not.toBe("table-row");
    await row.click();
    const peek = page.getByRole("dialog");
    await expect(peek).toBeVisible();
    expect(Math.round((await peek.boundingBox())?.width ?? 0)).toBe(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
