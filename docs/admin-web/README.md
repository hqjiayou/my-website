# admin-web 文档

```yaml
artifact_type: REFERENCE
status: CURRENT
last_verified: 2026-12-14
```

全库分格见 [`../README.md`](../README.md)。

| 格 | 文件 |
|----|------|
| 现在 | [`CURRENT_STATE.md`](./CURRENT_STATE.md) |
| 规格 | [`开发规范.md`](./开发规范.md)、[`ROUTING.md`](./ROUTING.md)、[`API_INTEGRATION.md`](./API_INTEGRATION.md)、[`STATE_AND_QUERY.md`](./STATE_AND_QUERY.md)、[`TESTING.md`](./TESTING.md) |
| 设计规范 | [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md)（admin-web 视觉与组件规格正源：token、间距/圆角阶梯、布局壳与组件规范；2026-12-14 起头部为 V4 现行、未迁移页面暂按 V3 数值；新增或修改页面/元素前必读，硬约束见 `.cursor/rules/admin-web-design.mdc`） |
| 现行视觉（V5，2026-12-16 起） | [`design/v5/`](./design/v5/README.md)：Linear 视觉 / Langfuse 工作台 / LobeHub Agent 配置；亮暗双主题；规格 [`design/v5/DESIGN_SYSTEM.md`](./design/v5/DESIGN_SYSTEM.md)；跟踪 [`../v5-tracking.md`](../v5-tracking.md) |
| 历史视觉（V4，已被 V5 取代） | [`design/v4/`](./design/v4/README.md)：已落地范围仅 Agent Studio（`/agent/:数字id/**`）；原型 `prototype.html`、实施记录 [`IMPLEMENTATION.md`](./design/v4/IMPLEMENTATION.md)。2026-12-14 起为现行视觉权威 |
| 历史 / 参考（V3） | [`design/v3/`](./design/v3/README.md)（`reference.html` 保留不删）：2026-12-14 降级；**尚未迁移到 V4 的页面**（全局壳、`/agent` 列表、`/agent/create`、平台 / 观测 / 系统页、登录）暂按其数值，迁移时以 V4 为准；Studio 范围内不得再依据 V3 修改 |
| 已移除 | V2 任务书与原型（`AGENT_CONSOLE_V2_IMPLEMENTATION.md`、`AGENT_CONSOLE_V2_UI_UX_DEEP_REVIEW_DIRECTIVE.md`、`agent_admin_redesign_v2.html`）、`design-preview.html`、`UI_STYLE_AGENT.md`：已于 2026-12-14 移除，见 git 历史 |
| 摘要 | [`ARCHITECTURE.md`](./ARCHITECTURE.md) 只列技术栈，细节在开发规范 |
| 跳转 | [`MOCK_POLICY.md`](./MOCK_POLICY.md) → [`../rules/MOCK_POLICY.md`](../rules/MOCK_POLICY.md) |

应用代码：`apps/admin-web/`。
