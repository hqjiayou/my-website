# ADMIN_API_CONTRACT

```yaml
artifact_type: CONTRACT
status: CURRENT
last_verified: 2026-10-10
```

前缀：`/api/admin/**`（经 gateway）。均需 Admin JWT + 对应 permission（`@PreAuthorize`）。

| 域 | 主要路径 | 前端 client |
|----|----------|-------------|
| Me / Menus | `GET /auth/me`、`GET /menus`（无菜单写） | `rbacApi` |
| Roles / Permissions | `/roles` CRUD 与权限绑定；`GET /permissions`（不在后台创建权限码） | `rbacApi` |
| Users | `/users`、`/users/{id}/roles`… | `rbacApi`（**不是** legacy `userApi`） |
| Sites / Agents | `/api/admin/agents`：读 list/detail 用 `admin:agent:list`；写分码 create／update／delete／status（含 kind→update）；前端 `PERMISSION_CODES` 同码 | `agentApi` FORCE REAL |
| Appearance | `/sites/{id}/appearance` GET/PUT | `appearanceApi` |
| Media | `/sites/{id}/media` | `mediaApi` |
| Contents | `/sites/{id}/contents` | `contentApi` |
| AI Model Channel | `/ai/model-channels` GET 目录 `{types, channels, unassignedEntryCount}`（只返回已接入类型）、POST 建 API_KEY 通道（`channelType, displayName, apiKey` 必填，`baseUrl` 可选）、`/{id}` PUT（`version` 必填，`apiKey` 留空保留原值，改 key/地址同事务改写其全部条目）/DELETE（仍有条目 409）。OAuth 通道只由 `sync-cli` 维护，写接口拒绝（409）。响应不含 key 正文。权限读 `admin:ai-model:read`、写 `admin:ai-model:update` | `aiApi` FORCE REAL |
| AI Model Entry | `/ai/model-entries`（平台级，不按站点）GET/POST、`/{id}` PUT/DELETE。新建 `channelId` 必填；更新时 `channelId` 可省略——仅当条目本身尚无通道（V75 未回填的存量 KEY 行）走 legacy 路径（保留条目自身凭据/mode/baseUrl）；有通道条目漏传 `channelId` → 400。写入体不再收 `apiKey`/`baseUrl`/`mode`（凭据取自通道、模式由通道类型推出；只能写 API_KEY 通道；`modelSpec` 可只填模型 id，服务端补通道协议前缀）。响应带 `channelId`，不含 `apiKey`，只有 `apiKeyConfigured` 与 `apiKeyHint`。`POST /ai/model-entries/sync-cli` 报告新增 `prefixAssigned/prefixFailed/prefixEnforced`、状态新增 `PREFIX_FAILED`。读写 DTO 含 `alias`（对外模型名，经 `normalizeAlias` 归一化为小写、格式 `^[a-z0-9][a-z0-9_-]{1,63}$`，留空清除；同名冲突 409，网关对外选模型用，见 UoW-2）。权限读 `admin:ai-model:read`、写（含 sync-cli）`admin:ai-model:update`。Agent 自有链经 `ModelChainResolver.resolveMemberChain`（#249 甲：名单首位为主用，不看平台 `defaultEntry`）注入站点对话与预览；`defaultEntry` 仅服务入口管理与两层形态 `resolveChain`。链空时诚实 BLOCKED，不静默回退 | `aiApi` FORCE REAL |
| Gateway Access Key | `/ai/gateway-access-keys` GET 列表、POST 签发、`/{id}/revoke` POST 吊销。读 DTO 不含 `keyHash` 与明文；签发响应额外带明文 `apiKey`（`mwgw_` 前缀，仅此一次返回，之后不可再取回，只存 SHA-256 哈希与尾 4 位 `keyHint`）。吊销幂等（已吊销重复调用保持原样）。权限 `admin:ai-model:read` / `admin:ai-model:update`（复用模型入口权限码）。对外网关认证用途在 UoW-2 | `aiApi` FORCE REAL |
| AI Prompt | `/sites/{id}/ai/prompt-profile` | `aiApi` FORCE REAL |
| AI Knowledge | `/sites/{id}/ai/knowledge-documents` | `aiApi` FORCE REAL |
| AI Conversations | `/sites/{id}/ai/conversations`（只读；列表项含 `source` = `PORTAL`｜`ADMIN_PREVIEW`，预览会话 `agentUserId` 为 null）；`.../{cid}/messages` 的 ASSISTANT 项含 `agentMeta{usage{requests,toolCalls,inputTokens,outputTokens}, tools[{name,ok}], skillsApplied[]}`（无 / 历史数据 / 损坏 → null） | `aiApi` FORCE REAL |
| AI Preview SSE | `POST /sites/{id}/ai/preview/chat/stream`（`DONE` 带非空 `reply` 时 user+assistant 落 `agent_ai_conversation`，`source=ADMIN_PREVIEW`、`agent_user_id=NULL`，不写 user memory；失败/无 `DONE` 不落库）；body `{message, history?, skills?(≤16), todos?(≤20), mode?, modelEntryId?, timezone?, latitude?, longitude?, accuracyMeters?, conversationId?}`。`conversationId` 可选，续写本站点 `ADMIN_PREVIEW` 会话，PORTAL/他站/不存在为 404；落库成功后追加事件 `CONVERSATION`(`{conversationId}`，字符串)。`timezone` 是浏览器 IANA 时区名，只用于钟点，缺省时执行层回退 UTC。`latitude`/`longitude` 是用户授予定位权限后的坐标，不成对则忽略，不从时区推断城市。`modelEntryId` 只决定这一轮调用哪一条，不改默认入口，试聊仍不走备援；不在该模式链上时事件 `ERROR` `MODEL_ENTRY_UNAVAILABLE`。`GET .../ai/preview/model` 回填同链的 `entries[]`（`id`、`displayName`、`modelSpec`）。事件 `START`(`skillsApplied`/`skillsMissing`) / `TEXT_DELTA` / `THINKING`(`delta`，有思考片段时) / `TOOL_START` / `TOOL_RESULT`(`ok`；知识搜索带 `summary`) / `VISUALIZATION`(回复内卡片信封 `{kind: weather|chart, title?, payload}`，Issue #179：天气卡由 `get_weather` 从 Open-Meteo payload 直供、图表卡由 `render_chart` 经运行时校验后产出；仅试聊产出、Java 原样透传、不落库) / `DONE`(`todos`/`usage`/`tools`) / `ERROR`（含 `AGENT_BUDGET_EXCEEDED`） | `streamPreviewChat` |
| AI Preview Skills | `GET /sites/{id}/ai/preview/skills`（`admin:ai-prompt:read`；agent-services 不可用 → 503） | `aiApi.listPreviewSkills` |
| AI Runtime | `GET /sites/{id}/ai/runtime`（`admin:ai-prompt:read`）→ `{reachable, errorCode, status{provider, providerStatus, fallbackProviders[], mcpStatus, mcpServers[{name,enabled}], limits{maxRequests,maxToolCalls,maxTotalTokens,toolTimeoutSeconds,historyMaxChars}, retrievalStatus, retrievalBlockedReason, harness{background,guardrails,toolGuidance}}`；`harness` 只表示三个平台文件是否存在，旧版未回报时为全 false；不可达仍 200 且 `reachable=false`；不含凭证 / URL | `aiApi.getRuntime` |
| AI MCP ready | `GET /sites/{id}/ai/mcp-ready`（同权限，手动深检）→ `{reachable, errorCode, probe{ok, mcpStatus, servers[{name,ok,toolCount,error}], errorCode, message}}`；按该 agent 的 MCP 选择过滤：INHERIT 探全局启用集，OFF 不探，CUSTOM 只探所选名字与全局启用集的交集；agent-services 不可达仍 200 且 `reachable=false`；MCP 不通时 `reachable=true` 且 `probe.ok=false`；不含 URL | `aiApi.probeMcp` |
| AI MCP config | `GET/PUT /api/admin/ai/mcp-config`（`admin:ai-model:read` / `admin:ai-model:update`）。GET 的 `servers[]` 含 `name`/`transport`/`urlConfigured`/`urlHint`/`enabled`/`toolPrefix`/`initTimeoutSeconds`/`command`/`args`/`cwd`/`headers[]`/`env[]`（headers/env 为 `{key, configured, valueHint}`，url 与密钥值永不回明文）以及 `configVersion`/`lastPushStatus`/`lastPushMessage`/`lastPushedAt`/`version`/`updatedAt`。PUT body `{servers[]}`：按 `name` 对齐；url 与 headers/env 的值留空保留、`clear=true` 删键、填值替换，headers/env 传 null 保留整表；其余字段整体替换。空列表表示页面清空。保存后走运行配置同一推送，失败不回滚 | `aiApi.getMcpConfig` / `aiApi.updateMcpConfig` |
| AI MCP selection | `GET/PUT /api/admin/agents/{agentId}/ai/mcp-selection`（`admin:ai-prompt:read` / `admin:ai-prompt:update`）→ `{mode, serverNames}`。`mode` 为 `INHERIT`｜`OFF`｜`CUSTOM`；CUSTOM 的 `serverNames` 非空（≤32，单项 ≤64）。无行时 GET 为 INHERIT。正式对话与试聊按此下发 `mcpServerNames`（INHERIT 缺席、OFF 空列表、CUSTOM 名字列表） | `aiApi.getMcpSelection` / `aiApi.updateMcpSelection` |

细节字段以各 `Admin*Dtos` 与 admin-web `api/**` 为准。分页见 [`PAGINATION_CONTRACT.md`](./PAGINATION_CONTRACT.md)。
