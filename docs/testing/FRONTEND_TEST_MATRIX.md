# FRONTEND_TEST_MATRIX

```yaml
artifact_type: REFERENCE
status: CURRENT
last_verified: 2026-12-15
```

禁止：把 MockMvc / `pnpm lint` / `pnpm build` 写成「Browser E2E PASS」。有用例 ≠ 全产品面已验证；mock 冒烟 ≠ 真实栈。

细则与黄金路径说明见 [`E2E_GOLDEN_PATHS.md`](./E2E_GOLDEN_PATHS.md)、[`../admin-web/TESTING.md`](../admin-web/TESTING.md)。

## Lint / build / 静态检查

| Check | Command | CI | Notes |
|-------|---------|----|-------|
| admin-web lint | `cd apps/admin-web && pnpm lint` | `admin-web-ci` | |
| admin-web build | `cd apps/admin-web && pnpm build` | `admin-web-ci` | |
| admin-web imports | `cd apps/admin-web && node scripts/check-imports.mjs` | `admin-web-ci` | |
| admin-web import casing | `cd apps/admin-web && node scripts/check-import-casing.mjs` | `admin-web-ci` | |
| admin-web boundary / table / SSE | `pnpm test:boundary` · `pnpm test:table` · `pnpm test:sse` | `admin-web-ci` | 非浏览器；见 admin-web `TESTING.md` |
| admin-web query session / route permissions | `pnpm test:query-session` · `pnpm test:route-permissions` | `admin-web-ci`（mock E2E 之前，失败则跳过 Chromium） | FE-02 账号清缓存；FE-10 权限矩阵 + queryKeys |
| agent-portal lint | `cd apps/agent-portal && pnpm lint` | `agent-portal-ci` | |
| agent-portal unit | `cd apps/agent-portal && pnpm test`（=`test:unit`，vitest） | `agent-portal-ci` | authStore / SSE / sessionLocation；非浏览器 |
| agent-portal build | `cd apps/agent-portal && pnpm build` | `agent-portal-ci` | lint + unit + build；无 Playwright |

## 依赖升级与门禁（工程约束）

两端独立锁文件、按应用升级；**不**以版本对齐为任务。升级验证命令即上表对应 CI 步骤；策略、版本差异快照与回滚见 [`../operations/DEPLOYMENT.md`](../operations/DEPLOYMENT.md)「前端依赖与升级」。未完成工作只记 GitHub Issues，本文不另开 TODO 列表。

## Admin mock E2E

| Item | Fact |
|------|------|
| Command | `cd apps/admin-web && pnpm test:e2e:mock`（`playwright test -c playwright.mock.config.ts`） |
| CI | `admin-web-ci`：install Chromium 后跑 `pnpm test:e2e:mock` |
| Config / specs | `apps/admin-web/playwright.mock.config.ts`；`testMatch` 为 `04`–`08` 的 `*.mock.spec.ts` |
| Coverage | Agent Console V2 冒烟：布局、模型入口页、配置 ResourcePicker、未保存离开／后退拦截、调试 Inspector / Runs |
| Limits | Mock API + `vite preview`（`:4173`）；**不证明**真实后端 / gateway / DB。`99-p0-screenshots.mock.spec.ts` 存在但不在上述 `testMatch`，CI 不跑 |

## Admin real-stack E2E

| Item | Fact |
|------|------|
| Command | `cd apps/admin-web && ./e2e/run-e2e.sh`（或栈就绪后 `pnpm test:e2e`） |
| CI | `browser-e2e-ci`：compose 起可抛栈后 `pnpm test:e2e`（`E2E_BASE_URL=http://localhost:8081`） |
| Stack | `apps/admin-web/e2e/docker-compose.e2e.yml`（gateway + auth + admin + PG + Redis + SeaweedFS + admin-web）；seed：`services/website-services/scripts/local/seed-admin-hqjiayou-super.sql` |
| Documented golden paths | `01-login-create-agent` · `02-user-role-permission`（`03-media-content` 已 VOID，见 `E2E_GOLDEN_PATHS.md`） |
| Limits | 功能黄金路径，非视觉回归；**不含** Python `agent-services` / Java `agent-app`；**不含** agent-portal。Workflow 已接线并会在路径命中时触发；**不得**在未核对当前 Actions 结论前称 real-stack E2E 已整体 PASS |

## Portal unit（有）与 Browser E2E（无）

| Item | Fact |
|------|------|
| Unit | `pnpm test` / `pnpm test:unit`（vitest，`src/**/*.test.ts`）；覆盖 authStore、SSE 增量解析、sessionLocation |
| CI | `agent-portal-ci`：`pnpm lint` → `pnpm test` → `pnpm build`（失败阻止 PR） |
| Browser E2E | **未实现**（无 `e2e/` / Playwright 套件；本矩阵不把 unit 写成 Browser E2E） |
| Tracking | 新覆盖需求走 GitHub Issues；本文不另维护 TODO 列表 |
