# TEST_STRATEGY

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-01
```

## 层级

| 层 | 现状 |
|----|------|
| Backend unit/MVC | 有（auth/admin/agent-app） |
| Persistence PG (Testcontainers) | 有（`-Ppersistence-verify-pg`） |
| Frontend lint/build/import checks | 有（`apps/admin-web`、`apps/agent-portal` 均有 CI；portal 另含 vitest unit） |
| Frontend 依赖升级 | **按应用独立**（各有锁文件；不强制版本对齐；见 `docs/operations/DEPLOYMENT.md`「前端依赖与升级」） |
| Contract/vertical（UI+API+DB 手工/MVC） | 有 |
| **Browser E2E** | **admin-web：已实现**（mock 冒烟在 `admin-web-ci`；real-stack 黄金路径在 `browser-e2e-ci` / `e2e/run-e2e.sh`）。**agent-portal：未实现** |

禁止：把 MockMvc / `pnpm build` 写成「E2E PASS」；mock 冒烟 ≠ 真实栈；有用例 ≠ 已整体 PASS。

## 命令

见 [`FRONTEND_TEST_MATRIX.md`](./FRONTEND_TEST_MATRIX.md)、[`BACKEND_TEST_MATRIX.md`](./BACKEND_TEST_MATRIX.md)。
