# FEATURE_MATRIX

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-15
```

| Feature | Backend | DB | Admin API | admin-web | agent-portal | Tests (non-browser) | Browser E2E | Status |
|---------|---------|----|-----------|-----------|----------|---------------------|-------------|--------|
| Admin login/refresh/logout | ✅ | ✅ | ✅ auth | ✅ | — | ✅ MVC | ✅*（路径 01 登录段） | COMPLETE_V1（XFF 取 TCP 对端，Issue #136） |
| Agent login/refresh/logout/me（原 Site Auth） | ✅ | ✅ | ✅ auth | — | ✅ | ✅ | ❌（Portal 无浏览器 E2E） | COMPLETE_V1 |
| RBAC roles/permissions | ✅ | ✅ | ✅ | ✅ | — | ✅ | ❌ | COMPLETE_V1 |
| Menu read | ✅ | ✅ | ✅ | ✅ | — | ✅ | ❌ | COMPLETE_V1 |
| Menu write | ✅ | seed 字段已够 | ✅ | ✅ 增删改 | — | ✅ 单测 | ❌ | COMPLETE_V1 |
| Admin users CRUD | ✅ | ✅ | ✅ | ✅ rbacApi | — | ✅ | ✅*（路径 02） | COMPLETE_V1 |
| Agent CRUD/status（原 Site） | ✅ | ✅ | ✅ | FORCE REAL | 登录后消费 | ✅+PG | ✅*（路径 01） | COMPLETE_V1 |
| Site runtime-status | ❌ | ❌ | ❌ | 由 REAL API 推导（访问量 / 当日 AI 会话为 null） | — | — | ❌ | PLACEHOLDER |
| Template list/status | ❌ | 软删（V30） | ❌ | ❌ | — | — | ❌ | REMOVED（2026-10-27，PR #72） |
| Template body CRUD | ❌ | — | ❌ | ❌ | — | — | ❌ | REMOVED（同上；不再是延期） |
| Appearance get/put | ❌ | DROP（V79） | ❌ | ❌ | — | — | ❌ | REMOVED（2026-12-15，Issue #294；旧 `/theme` 路由 redirect → settings） |
| Media | ✅ | ✅ | ✅ | FORCE REAL | — | ✅ | ❌（原路径 03 已随 Content 下线删除，Media 浏览器 E2E 待另补） | COMPLETE_V1 |
| Content | ❌ | DROP（V79） | ❌ | ❌ | — | — | ❌ | REMOVED（2026-12-15，Issue #294；旧 `/contents` 路由 redirect → settings；运营 Contents 聚合已撤） |
| ~~Reservation admin~~ | ❌ | ❌ | ❌ | ❌ | — | — | ❌ | REMOVED（2026-10-27 整包删除；规格文档已于 2026-10-29 随历史文档一并移除，见 git 历史） |
| AI admin Prompt/KB/Conversation/Preview | ✅ | ✅（迁移至 V35） | ✅ | FORCE REAL | 对话在 Portal | ✅ MVC | ❌ | COMPLETE_V1_ADMIN_SCOPE |
| AI LIVE provider | path ✅ / env | — | agent+admin SSE | preview | ✅ Portal 对话 | contract IT | ❌ | RESOLVED（2026-10-25 本机实证；部署环境需各自配置 key，见 CURRENT_STATE #5） |
| Analytics/System | ❌ | ❌ | ❌ | placeholder | — | — | ❌ | PLACEHOLDER |

Legend: ✅ present · ❌ absent · FORCE REAL = admin-web 该域走真实 API。`VITE_USE_MOCK` 已无消费者。

\* Browser E2E：admin-web Playwright 套件已于 PR #111 合入（real-stack 路径见 [`../testing/E2E_GOLDEN_PATHS.md`](../testing/E2E_GOLDEN_PATHS.md)；mock / CI 命令见 [`../testing/FRONTEND_TEST_MATRIX.md`](../testing/FRONTEND_TEST_MATRIX.md)）。✅* 只表示「有用例覆盖」，不表示当前 Actions 已整体 PASS；agent-portal 无浏览器 E2E。
