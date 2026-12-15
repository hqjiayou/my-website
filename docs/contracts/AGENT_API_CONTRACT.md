# AGENT_API_CONTRACT

```yaml
artifact_type: CONTRACT
status: CURRENT
last_verified: 2026-12-15
```

前缀：`/api/agent/**`（业务）+ `/api/auth/agent/**`（认证）。

| 能力 | 状态 |
|------|------|
| Site Auth login/refresh/logout/me | **BACKEND_COMPLETE** |
| 前台对接 | Agent 用户端为 `apps/agent-portal`（登录整套已对接，含下方 AI 对话）；匿名公开内容接口已随 `apps/site-web` 于 2026-10-28 移除，本行旧述作废 |
| Site AI chat/stream | **BACKEND_COMPLETE**（会话落库；无 `AI_MODEL` 时诚实 503）。运行时配置：有 `agent.live_revision_*` 时 Portal 正式对话读已发布 Runtime Bundle；无 live 时读工作副本（与 Publish 前行为兼容）。每轮 ASSISTANT 消息的 `agent_meta.bundle{source, revisionNo?, contentHash?}` 记录本轮实际用的配置（刀 12）：`LIVE` 带 `revisionNo` 与该修订快照 `contentHash`（`AgentRuntimeBundleCodec.contentHash`），无 live 时 `WORKING_COPY`（无修订号、不记 hash）；以 prepare 解析 bundle 的结果为准，执行层回报的 bundle 不采信；Portal 落库剥 `trace` 但保留 `bundle`，且 `bundle` 不进 SSE 白名单与站点消息 DTO（仅后台观测，admin 读侧透出）；历史消息缺省 null = 未知，不回填。Admin Preview 不走本契约（Preview 恒为 `WORKING_COPY`，见 ADMIN_API_CONTRACT）。SSE 对终端用户下发 `START`(`{}`) / `TEXT_DELTA` / `THINKING`(`delta`，provider 产出思考片段时才有) / `TOOL_START`(`toolName`,`toolCallId`) / `TOOL_RESULT`(`toolName`,`toolCallId`,`ok`；知识搜索另带安全摘要 `summary{query,hitCount,sources[]}`，不带片段正文) / `DONE`(`reply`,`providerStatus`,`citations`——仅本轮实际采用知识库 grounding 时出现，每项 `cite`/`sourceId`/`chunkIndex`/`score`，以及可选 `title`/`location{page,sheet,rowStart,rowEnd}`；旧的三字段载荷仍可解析) / `CONVERSATION`(`conversationId`) / `ERROR`(`errorCode` ∈ `EXTERNAL_DEPENDENCY_BLOCKED`·`MCP_UNAVAILABLE`·`AGENT_BUDGET_EXCEEDED`·`SYSTEM_ERROR`)；工具返回正文、用量、skills、原始错误信息、以及 Python 侧可能附带的 `DONE.trace`（schemaVersion=1，见 [`AGENT_TRACE_CONTRACT.md`](./AGENT_TRACE_CONTRACT.md)）均不下发终端用户（站点白名单重写）。知识检索由 agent 经 `search_site_knowledge` 工具在 run 内执行，runtime 不再预取注入（Java `knowledgeContext` 片段仅在 Python 检索服务缺失时作兜底）。请求可带 `attachments`（`{mediaType,data}`，`image/jpeg|image/png|image/webp|image/gif`，每条 ≤3、单张解码后 ≤2MiB、合计 ≤5MiB）；请求另可带 `documents`（`{fileName,mediaType,data}`，扩展名限 `pdf|docx|xlsx|pptx|txt|md`，≤3 份、单份解码后 ≤10MiB）：站点层抽取纯文本（超 60,000 字截断并标 `truncated`）后作为本轮文档上下文经 internal 契约 `documents[]{name,text,truncated}` 交 agent，原文不落库；抽取失败或无可抽取文本（如扫描版 PDF，聊天路径不做 OCR）以 `BAD_REQUEST` 拒绝整轮。`message` 可空白仅当 attachments 或 documents 非空。历史消息带回 `attachments`；文档轮的 attachments 只含描述项（`kind=DOCUMENT`、`fileName`、派生 `mediaType`、无 `data`），历史回放不重送文档。消息列表 DTO 的 ASSISTANT 项另含 `citations`（`sourceId`/`chunkIndex`/`score`；无引用或 `agentMeta` 无法解析时为 null）与 `process` 过程摘要（`tools[]{name,ok}`＋`searches[]{query,hitCount}`，自 `agentMeta` 回放，与实时事件同一白名单；无过程记录时为 null，旧消息只有 `tools`）。请求可带 `mode`（`KEY` 直连 API key / `CLI` 经 CLI 代理池；空 = 不分模式整链）：带 mode 时服务端按模式过滤入口组链（主用 = 该模式默认入口，备援封闭在模式内，模式内无默认即整链不带、回退进程模型），非法值 `BAD_REQUEST`。`GET /{agentId}/ai/model-modes` 返回两种模式的可用性（该模式链非空）、主用模型名 `label`，以及该模式生效链上的 `entries[]`（`id`、`displayName`、`modelSpec`，含全站默认，不含 key）。请求可带可选 `timezone`（IANA 时区名，只传名称不传客户端时间戳，只用于钟点；缺省或无法解析时执行层回退 UTC，并在会话上下文标明 fallback，不因此返回 500）。请求可带可选 `latitude`、`longitude`、`accuracyMeters`：浏览器或手机定位权限授予后的坐标，不成对或越界则忽略，不从时区推断城市，也不因此返回 500。请求可带可选 `modelEntryId`：这一轮把该入口当作主用，同模式其余入口仍作备援，不改默认入口；不在链上（停用、删除、解不开 key）返回 `1009`，不改走默认。消息列表的 ASSISTANT 项带回 `requestedModel`（当时请求的入口 spec）。会话管理见下 |
| 访客内容公开 API | **已移除**（2026-10-28，随 `apps/site-web`）：`/api/agent/public/**` 现仅有 AI 分享读取 `GET /api/agent/public/ai/shares/{token}`，无匿名站点摘要 / 内容端点。CMS Content internal（`/contents`）已于 2026-12-15（V79）一并移除。预约功能已下架（2026-10-27，V30）。现行 agent 级 internal 工具回调见下方「Agent internal 工具回调」：资料摘要 + 知识文档枚举 |

Audience 必须为 **AGENT**（原 SITE，V33/改名后）；Admin token 不可调用 Agent 受保护资源（反之亦然）。

### Site AI 会话

与 `GET /api/agent/{agentId}/ai/conversations` 同级。不存在或不属于当前 Agent 用户时为 NOT_FOUND，且不删除任何数据。

| 方法 | 路径 | 请求 / 响应 |
|------|------|-------------|
| PATCH | `/api/agent/{agentId}/ai/conversations/{conversationId}` | 请求体 `title`（非空白，最长 60）；成功返回更新后的会话 |
| DELETE | `/api/agent/{agentId}/ai/conversations/{conversationId}` | 无请求体；成功时 `data` 为 null |
| DELETE | `/api/agent/{agentId}/ai/conversations/{conversationId}/messages/{messageId}` | 硬删该消息及其之后全部消息（编辑/重新生成的真截断）；会话或消息不存在/非本人为 NOT_FOUND；截断后 `lastMessageAt` 回退、Todo 快照清空；成功时 `data` 为 null |
| POST | `/api/agent/{agentId}/ai/conversations/{conversationId}/share` | 创建或刷新分享（每会话至多一条；已有则复用 token 并把快照更新为当前内容）；快照只含消息正文与附件计数/文件名，不含图片数据、引用与过程；返回 `token` |
| GET | `/api/agent/{agentId}/ai/conversations/{conversationId}/share` | 当前分享的 `token`；未分享时 `data` 为 null |
| DELETE | `/api/agent/{agentId}/ai/conversations/{conversationId}/share` | 撤销分享（物理删行，token 立即失效）；成功时 `data` 为 null |
| GET | `/api/agent/public/ai/shares/{token}` | **公开**（permitAll，仅 GET）：凭 token 读分享快照（`title`/`sharedAt`/`messages[]{role,content,createdAt,imageCount,documentNames}`）；token 不存在为 NOT_FOUND。会话硬删时分享行级联删除、链接失效 |
| GET | `/api/agent/{agentId}/ai/search?q=` | 跨会话全文搜索（本 agent＋本人作用域）：消息正文 ILIKE 匹配（`%`/`_` 已转义），按消息 id 倒序最多 30 条；每条含 `conversationId`/`conversationTitle`/`messageId`/`role`/`snippet`（命中词 ±30 字）/`createdAt`；空白查询返回空数组 |

### Site AI 记忆

`GET /api/agent/{agentId}/ai/memories` 返回当前用户记忆（`id`、`content`、`createdAt`，时间倒序）；`DELETE /api/agent/{agentId}/ai/memories/{memoryId}` 删除自己的一条（非本人 NOT_FOUND，成功 `data` 为 null）；`DELETE /api/agent/{agentId}/ai/memories` 清空自己的（成功 `data` 为 null）。每用户最多 50 条，超出时先删最旧再写入。

站点 chat 与 chat/stream：服务端注入该用户最近 20 条记忆，并在成功回复后把本轮抽取结果去重落库；抽取为空或缺失时不写入。终端 SSE 不下发抽取结果。

### 对外 API 网关 `/v1`（UoW-2）

前缀 `/v1/**`（独立于 `/api/agent/**`，无 `agentId` 路径段）。鉴权为 `Authorization: Bearer mwgw_...`（网关访问 Key，签发见 `ADMIN_API_CONTRACT.md` 的 `gateway-access-keys`），不走站点 JWT；缺失/格式错/查无/已吊销/已过期一律 **401**，响应体为 OpenAI 错误形状 `{"error":{"message":"...","type":"authentication_error","code":"invalid_api_key"}}`，不区分具体原因。

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/v1/models` | 列出 enabled 且 `alias` 非空、未删除的模型入口：`{"object":"list","data":[{"id":<alias>,"object":"model","created":0,"owned_by":"my-website"}]}` |
| POST | `/v1/chat/completions` | 请求体 `model` 字段即入口 `alias`（精确匹配、enabled、未删除；查无或禁用一律 404 `{"error":{"code":"model_not_found"}}`）。仅支持 `modelSpec` 以 `openai:` 开头的入口，其余形状 400 `{"error":{"code":"model_not_supported"}}`。转发 `POST {baseUrl}/chat/completions`（`baseUrl` 空则 `https://api.openai.com/v1`），`model` 换成 spec 去掉 `openai:` 前缀后的上游模型名，其余字段原样透传；`Authorization` 用解密后的入口 key。上游响应（状态码＋错误体）原样透传，不重写形状 |

备援：alias 命中入口为主用（不要求是默认入口），备援链按主用入口的 agentId 作用域 × mode 沿用站点 chat 组链规则生成（`AgentModelChainUtils`，与 `AgentAiServiceImpl.loadModelChain` 共享同一套查询/组装，只是从共享工具类调用，不单独维护一份），只保留 `openai:` 形状。主用上游回 429/5xx 或连接失败时按链顺序试下一个；全部失败回最后一个上游的状态与错误体（纯连接失败没有真实响应体时，合成 502 `{"error":{"code":"upstream_unavailable"}}`）。

流式：请求体 `stream:true` 时整段同步阻塞转发（非 `SseEmitter`，直接写 `HttpServletResponse`，响应头 `text/event-stream`），SSE 字节逐块透传给客户端，不重写事件。备援只在**尚未向客户端写出任何字节前**允许切换；已开始输出后上游中断直接结束流，不切换、不补发。

不做请求记账（UoW-3）；不支持非 `openai:` 形状入口（第一期）。

### Agent internal 工具回调

匿名公开内容端点（原 `/api/agent/public/{siteCode}[/contents[/{contentId}]]`）已随 `apps/site-web` 移除；`/api/agent/public/**`（permitAll、仅 GET）现只服务 AI 分享读取。CMS Content 的 internal `GET .../contents` 已于 **2026-12-15（V79）** 下线。

现行 `AgentInternalController`（`/internal/**` 由 `InternalServiceTokenFilter` 鉴权，不走 JWT）：

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/internal/agent/v1/agents/{agentId}` | agent 资料：`id`、`agentName`、`agentType`、`description` |
| GET | `/internal/agent/v1/agents/{agentId}/knowledge-documents` | 知识文档元数据枚举（Issue #181；分页 limit 默认 100、上限 200） |
| GET | `/internal/agent/v1/agents/{agentId}/contents` | **已移除**（2026-12-15）：原 `list_site_contents` 工具与端点一并下线 |

### 派生索引 `PUT /internal/v1/retrieval/documents`

Java 在正文与原件重抽一致时才带下列可选字段。不一致、读不到原件或抽取失败时字段缺席。缺席 `tables` 不改变切块，并清掉该 `sourceId` 已入库的结构化行。

| 字段 | 说明 |
|------|------|
| `segments` | 可选。位置段：`text`，以及 `page` 或 `sheet` + `rowStart`/`rowEnd`。缺省时仍按 `content` 整篇切块 |
| `tables` | 可选。结构化表：`sheet`、`headerRow`、`headers`、`rows[{rowNumber, cells}]`、`truncated`。`rowNumber` 是工作表原始行号；表头行不在 `rows` 里。单元格为原始文本。仅写入 Python `agent_retrieval`，不进 Java 主库 |

分区键为知识空间（Issue #209 UoW-2 起由 `agentId` 换为 `baseId`）：文档只属一个空间、只写一份，agent 的订阅关系由 Java 侧展开。同步与删除以 `baseId` 定位：`PUT` 体带 `baseId`；`DELETE /internal/v1/retrieval/documents?baseId=&sourceId=` 删单份；`DELETE /internal/v1/retrieval/bases/{baseId}` 整空间清理；`GET /internal/v1/retrieval/documents?baseId=` 回该空间已索引的 `sourceIds` 清单（存量对账用）。检索 `POST /internal/v1/retrieval/search` 带 `spaces` 空间集（UoW-3 起取代 `baseIds`＋请求级 `embeddingClasses`）：每项为 `{baseId, embeddingClasses?}`，类集按空间各自下发（嵌入登记是空间级的），未带类集的空间落请求级 `embeddingSpec` 凭证、再落进程默认类；跨空间按名次合并，命中带 `baseId`（未带空间的旧命中不写出该字段）；chat 请求以 `knowledgeBaseIds` 下发本 agent 可检索的空间集，知识工具据此检索，`agentId` 只作会话标识。

管理端知识库文档列表与详情另有 `unevaluatedFormulaCount`（未求值公式格数量，0 表示没有）。大于 0 时正文里这些格子为空，界面标记「含未计算的公式，数值可能缺失」。该计数不阻断索引。
