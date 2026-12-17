import { expect, test, type Locator, type Page } from "@playwright/test";

import { installAgentConsoleMocks, loginWithMocks } from "./mockApi";

/** 独立复审 P2 / P3 与 Studio 能力抽屉未保存守卫。 */

async function hitBox(el: Locator) {
  return el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    return [[cx, cy - 21], [cx, cy + 21], [cx - 21, cy], [cx + 21, cy]].map(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return hit === node || node.contains(hit);
    });
  });
}

async function settledOutline(page: Page) {
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const cs = getComputedStyle(el);
    const probe = document.createElement("span");
    probe.style.color = "var(--v5-ring)";
    document.body.appendChild(probe);
    const ring = getComputedStyle(probe).color;
    probe.remove();
    return { text: (el.textContent || "").trim().slice(0, 20), style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, ring, fv: el.matches(":focus-visible") };
  });
}

test.describe("re-review P2", () => {
  test("DateTimePicker hour/minute use V5 Select; menu Esc and option click keep the popover open", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/ai/settings");
    await page.getByRole("button", { name: /Issue|gateway key/i }).first().click().catch(() => {});
    const dt = page.getByTestId("gateway-key-expires");
    await dt.click();
    await expect(page.locator("select")).toHaveCount(0);
    const hour = page.getByRole("combobox", { name: /hour/i });
    await expect(hour).toHaveJSProperty("tagName", "BUTTON");
    await hour.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(page.getByText("In 7 days")).toBeVisible();
    await hour.focus();
    await page.keyboard.press("ArrowDown");
    await page.getByRole("option").nth(9).click();
    await expect(page.getByText("In 7 days")).toBeVisible();
    await expect(hour).toHaveText("09");
    const minute = page.getByRole("combobox", { name: /minute/i });
    await expect(minute).toHaveJSProperty("tagName", "BUTTON");
  });

  test("delete confirm footer buttons are 32", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/system/users");
    const table = page.locator("table.admin-data-table-v5");
    await table.locator("tbody tr", { hasText: "carol" }).locator("input[type=checkbox]").check();
    await page.getByTestId("list-bulk-bar").getByRole("button", { name: "Delete" }).click();
    const dlg = page.getByRole("alertdialog").or(page.getByRole("dialog")).first();
    await expect(dlg).toBeVisible();
    for (const name of ["Cancel", "Delete"]) {
      const b = dlg.getByRole("button", { name, exact: true });
      expect(Math.round((await b.boundingBox())?.height ?? 0)).toBe(32);
    }
  });

  test("Studio Build prompt load error shows shared ErrorState, raw message only in details", async ({ page }) => {
    await loginWithMocks(page);
    await page.route(
      (u) => u.pathname.endsWith("/admin/agents/42/ai/prompt"),
      (r) => r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ message: "Bad Gateway" }) }),
    );
    await page.goto("/agent/42/agent");
    const alert = page.getByRole("alert").filter({ hasText: "Failed to load" });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page.getByText("Bad Gateway")).toBeHidden();
    await alert.getByText("Show details").click();
    await expect(page.getByText("Bad Gateway")).toBeVisible();
  });

  test("390: AI settings / Studio links and tabs, 404, login checkbox hit areas ≥ 44", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginWithMocks(page);
    const check = async (el: Locator, label: string) => {
      await expect(el, label).toBeVisible();
      await el.scrollIntoViewIfNeeded();
      expect(await hitBox(el), label).toEqual([true, true, true, true]);
    };
    await page.goto("/ai/settings");
    const open = page.locator("a.admin-touch-link").first();
    await check(open, "AI settings 前往");

    await page.goto("/agent/42/agent/settings");
    const links = page.locator("a.admin-touch-link");
    await expect(links.first()).toBeVisible();
    for (let i = 0; i < (await links.count()); i++) await check(links.nth(i), `studio settings link ${i}`);

    await page.goto("/agent/42/agent/config/models");
    await check(page.locator("a.admin-touch-link").first(), "Back to Build");
    const tabs = page.locator("nav a.admin-touch-link");
    for (let i = 0; i < (await tabs.count()); i++) await check(tabs.nth(i), `config tab ${i}`);

    await page.goto("/agent/42/agent");
    const manage = page.locator("a.admin-touch-link").first();
    if (await manage.count()) await check(manage, "Manage prompt templates");

    await page.goto("/definitely-missing-page");
    await check(page.locator("a.admin-touch-link").first(), "404 back home");

  });

  test("390: login remember-username checkbox hit area ≥ 44", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installAgentConsoleMocks(page);
    await page.goto("/login");
    await expect(page.getByTestId("login-card")).toBeVisible({ timeout: 20_000 });
    const cb = page.locator("input.admin-v4-checkbox").first();
    await expect(cb).toBeVisible();
    const box = await cb.boundingBox();
    expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
    expect(Math.round(box?.width ?? 0)).toBeGreaterThanOrEqual(44);
  });
});

test.describe("Studio capability drawer dirty guard", () => {
  test("tools drawer: changing MCP mode then Esc asks before discarding", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/agent/42/agent?cap=tools");
    const panel = page.getByTestId("studio-capability-panel");
    await expect(panel).toBeVisible();
    const radios = panel.locator("input[type=radio]");
    await expect(radios.first()).toBeAttached();
    const n = await radios.count();
    for (let i = 0; i < n; i++) {
      if (!(await radios.nth(i).isChecked())) {
        await radios.nth(i).check({ force: true });
        break;
      }
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
    await page.getByRole("button", { name: "Keep editing", exact: true }).filter({ hasText: "Keep editing" }).click();
    await expect(panel).toBeVisible();
  });

  test("models drawer: removing a chain member then Esc asks before discarding", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/agent/42/agent?cap=models");
    const panel = page.getByTestId("studio-capability-panel");
    await expect(panel).toBeVisible();
    await panel.getByRole("tab", { name: /^KEY/ }).click();
    await panel.getByRole("button", { name: "Remove", exact: true }).last().click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toBeVisible();
  });

  test("tools drawer: untouched, Esc closes directly", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/agent/42/agent?cap=tools");
    const panel = page.getByTestId("studio-capability-panel");
    await expect(panel).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Unsaved changes" })).toHaveCount(0);
  });
});

test.describe("re-review P3", () => {
  test("users and roles empty states have a description", async ({ page }) => {
    await loginWithMocks(page);
    await page.route(
      (u) => /\/admin\/(users|roles)$/.test(u.pathname),
      (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ code: 0, message: "ok", data: [] }) }),
    );
    await page.goto("/system/users");
    await expect(page.getByText("Create a user, then assign roles or enable and disable the account here.")).toBeVisible();
    await page.goto("/system/roles");
    await expect(page.getByText("Create a role, then choose which menus it can open here.")).toBeVisible();
  });

  test("keyboard focus rings are visible and use --v5-ring", async ({ page }) => {
    await loginWithMocks(page);
    await page.goto("/system/users");
    await expect(page.locator("table.admin-data-table-v5 tbody tr").first()).toBeVisible();
    const want = ["New user", "Refresh", "Search", "Mock Admin", "Actions"];
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("Tab");
      const o = await settledOutline(page);
      const label = await page.evaluate(() => { const el = document.activeElement as HTMLElement; return (el.textContent || "") + " " + (el.getAttribute("aria-label") || ""); });
      const key = want.find((w) => label.includes(w));
      if (!key || !o.fv) continue;
      seen.add(key);
      expect(o.style, `${key} outline style`).toBe("solid");
      expect(o.width, `${key} outline width`).toBe("2px");
      expect(o.color, `${key} outline colour`).toBe(o.ring);
    }
    expect([...seen].sort()).toEqual([...want].sort());
  });

  test("experience lessons manual candidate form uses the 200 label column on desktop", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginWithMocks(page);
    await page.goto("/ai/settings");
    const h = page.getByRole("heading", { name: "New candidate" });
    await expect(h).toBeVisible();
    const form = h.locator("xpath=ancestor::form[1]");
    const fields = form.locator(".admin-form-field");
    await expect(fields).toHaveCount(4);
    const label = await fields.first().locator("label").boundingBox();
    const input = await fields.first().locator("input").boundingBox();
    expect(Math.round((input?.x ?? 0) - (label?.x ?? 0))).toBe(216);
    expect(Math.abs((input?.y ?? 0) - (label?.y ?? 0))).toBeLessThan(12);
  });
});
