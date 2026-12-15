# AGENT（agent-app 对外能力）

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-16
```

对照 `services/website-services/agent/agent-app` 的 Controller（2026-12-16）。原标题 “SITE” 与 `SiteAiController` / `SiteInternalController` 等站点命名已随 Agent 模块合并（Flyway V33）与 V79 下线不再存在。模块、端口与 Flyway 现状见 [`CURRENT_STATE.md`](./CURRENT_STATE.md)。

| 能力 | 状态 | 代码 / 路径 |
|------|------|-------------|
| Agent Auth `me` | 已有 | `AgentAuthMeController` `GET /api/agent/auth/me` |
| 登录 / 刷新 / 登出 | 在 auth，不在 agent-app | 见 [`AUTH.md`](./AUTH.md) |
| Agent AI 对话 | 已有 | `AgentAiController` `POST /api/agent/{agentId}/ai/chat`、`/chat/stream`（SSE）、`GET .../model-modes` |
| 知识检索 / 文档 | 已有 | `POST .../ai/knowledge/search`、`GET .../ai/knowledge-documents[/{documentId}]` |
| 会话 | 已有 | `.../ai/conversations` 列表、消息读取、重命名（PATCH）、删除会话 / 单条消息；`GET .../ai/search` 会话搜索 |
| 会话分享 | 已有 | `POST/GET/DELETE .../ai/conversations/{conversationId}/share`；公开读取 `GET /api/agent/public/ai/shares/{token}` |
| 记忆 | 已有 | `GET .../ai/memories`、`DELETE .../ai/memories[/{memoryId}]` |
| 对外 API 网关（OpenAI 兼容） | 已有 | `GatewayV1Controller` `GET /v1/models`、`POST /v1/chat/completions`；独立安全链（`GatewayAccessKeyAuthFilter`），经 gateway 的 `/v1/**` 路由进入 |
| 给 Python 的内部工具 | 已有 | `AgentInternalController` `/internal/agent/v1/agents/{agentId}`（读 Agent 信息、`/knowledge-documents`）；`AgentInternalRuntimeConfigController` `GET /internal/agent/v1/runtime-config`（平台级，不挂 agentId）；均由 `InternalServiceTokenFilter` 鉴权，不走 JWT，不经对公产品页 |
| 健康探针 | 已有 | `AgentPingController` `GET /api/agent/ping` |
| 用户端前端 | `apps/agent-portal` | 登录与 AI 对话；`apps/site-web` 已于 2026-10-28 移除 |
| 内容 / 预约公开 API | 没有 | 内容（CMS）已由 V79 下线（Issue #294），预约已于 2026-10-27 删除 |
| runtime-status 独立端点 | 没有 | 管理端用现有 API 推导 |

Admin 侧 Agent CRUD、AI 配置、发布修订（Publish / 设为线上 / Restore）、媒体与用户属于 admin 模块（`/api/admin/**`），不在 agent-app；接口见 [`../contracts/ADMIN_API_CONTRACT.md`](../contracts/ADMIN_API_CONTRACT.md)。
