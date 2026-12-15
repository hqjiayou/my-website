# MOCK_POLICY

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-15
```

## 原则

- Mock ≠ 后端已完成。  
- **核心业务域禁止**隐式 Mock fallback。  
- admin-web **不再读取** `VITE_USE_MOCK`。设置该变量不会切换任何数据源。  

## FORCE REAL

| API 模块 | 路径前缀 |
|----------|----------|
| `agentApi` Core（原 `siteApi`，文件 `api/apps/agentApi.ts`） | `/admin/agents` |
| `templateApi` | **已移除**（模板模块 2026-10-27 下架；`src/api` 无此文件，后端无 `/templates` 端点） |
| `appearanceApi` | **已移除**（2026-12-15，V79 / Issue #294；`src/api` 无此文件，后端无 `/appearance` 端点） |
| `mediaApi` | `/admin/agents/{agentId}/media` |
| `contentApi` | **已移除**（2026-12-15，V79 / Issue #294；`src/api` 无此文件，后端无 `/contents` 端点） |
| `reservationApi` | **已移除**（预约功能 2026-10-27 下架；`src/api` 无此文件，后端无 `/reservations` 端点） |
| `aiApi` | `/admin/agents/{agentId}/ai/**`（agent 级：Prompt/链/MCP 选择/知识库/会话/预览/运行探测）＋ `/admin/ai/**`（平台级：模型通道与入口、链模板、Prompt 模板、Skills、运行配置、MCP 配置、网关 Key、用量等）；由 `aiPlatformApi`／`aiKnowledgeApi`／`aiAgentRuntimeApi` 合并导出 |
| `authApi` / `rbacApi` | `/auth/admin/**`、`/admin/**` RBAC |

## 无 Mock 域

agent 概览指标由 `deriveAgentRuntimeStatus`（`api/apps/agentRuntimeStatus.ts`，原 `deriveSiteRuntimeStatus`）用现有 REAL API 推导，不是独立 runtime-status 端点，也不走 mock。访问量与当日 AI 会话无后端时为 `null`。发布清单的 AI 配置以 agent 已有 Prompt 工作副本为准（`promptTemplateId`、`systemPrompt`、`temperature` 任一非空；读取失败按未配置计）。

旧 `api/ai/aiApi.ts` 与 `mocks/**` 已删除，不得接回页面。

## 禁止

- 把已移除的 Content / Appearance / Reservation / Template，或 AI 管理重新包回 `USE_MOCK ? mock : http`
- 为 AI 制造假成功冒充 LIVE  
- 把无 consumer 的 `aiMock` 重新接到页面  
