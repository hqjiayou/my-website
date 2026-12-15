# website-services CURRENT_STATE

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-15
source_of_truth: services/website-services
supersedes: 总览/当前功能完成度总览.md（作为完成度权威；该文件已于 2026-10-29 移除，见 git 历史）
```

## 模块与端口

Maven reactor（`services/website-services/pom.xml`）六个模块：gateway、common、infra、agent、auth、admin。原 site 服务与 agent client 库已合并为单一 `agent` 模块（`agent-core` 共享逻辑＋`agent-app` 对外服务，包 `com.mywebsite.agent`，Flyway V33 改名）。

| 模块 | 端口 | 说明 |
|------|------|------|
| gateway | 8080 | 统一入口：路由/CORS/RequestId；本身不做鉴权，`Path=/v1/**` 路由到 agent-app |
| admin | 8081 | 后台 Resource Server 与管理业务（`/api/admin/**`） |
| agent（agent-app） | 8082 | 站点 AI chat/stream、对外 API 网关 `/v1/**`、internal 端点 |
| auth | 8083 | Admin＋Agent 会话、RS256 JWT 签发 |
| agent-services（Python，独立部署） | 3001 | AI 执行层（`services/agent-services`），Java 经 `AGENT_BASE_URL` 调用 |

## Flyway 现状

当前最新 **V78**（`infra/src/main/resources/db/migration`）。V44 起的关键脉络：

| 版本 | 内容 |
|------|------|
| V44–V47 | KB 未评估公式计数；`agent_ai_usage` 用量表（#140）；用量菜单；`agent_runtime_config` 运行配置单行表（#146） |
| V48/V49 | 嵌入类登记表与物化标记表（#126 登记制） |
| V50–V56 | 经验沉淀条目表（#184）；用量来源纳入 EXPERIENCE；运行配置加 `mcp_servers_json`（#192）；`agent_ai_mcp_selection`；菜单组图标；会话 `source`（试聊落库）；KB 检索同步问题表（#203） |
| V57–V64 | 知识库解耦（#209 系列）：V57 空间化第一步、V58 同步问题表换 `base_id` 键、V59 媒体平台化（#212）、V60 配置预设（#211）、V61 嵌入类作用域改知识空间、V62 模型入口平台化（#210）、V63 对话链预设、V64 删文档 `agent_id` 列 |
| V65/V66 | `agent_kind` 类型维度（#213 UoW-A）；平台区菜单种子（#213 UoW-C） |
| V67–V73 | 平台区重构（#214/#215）：V67 菜单四组重组、V68 入口 CLI 派生标记 `derived_source`、V69 agent 自有双链、V70 Prompt 模板与 agent 本地副本、V71 Skills 货架菜单、V72 删退役引用列、V73 退役「API 管理」菜单 |
| V74–V77 | AI Harness 菜单；模型通道 V75；Console IA V76；菜单文案 V77 |
| V78 | Agent Studio Publish：`agent_ai_published_revision`（append-only）＋`agent.live_revision_id`/`live_revision_no` |

## Agent / Prompt 写权限（细粒度）

- Agent：`AdminAgentController` 读 `admin:agent:list`；写分别为 `create`／`update`／`delete`／`status`（kind 走 update）。种子 V5→V34 已有对应码并绑 `admin` 角色；`super_admin` 走 Checker 短路。
- Prompt 模板与 Agent Prompt 副本：读 `admin:ai-prompt:read`；写 `admin:ai-prompt:update`（V17）。Per-agent MCP 选择 PUT 同为 `ai-prompt:update`；平台 MCP 注册表仍为 `ai-model:update`。
- **Publish（V78）**：`POST/GET /api/admin/agents/{id}/ai/published-revisions`（写 `admin:agent:update`、读 `admin:agent:list`）。Save（各 PUT）只改工作副本；Publish 冻结 Runtime Bundle 并切 `live_revision_*`。同 hash 空转 409。不复用 `agent.version`。**Restore**：`POST .../published-revisions/{revisionNo}/restore`（`admin:agent:update`，修订缺失 404）单事务把快照写回工作副本（agent 行 + MCP selection + 知识订阅对齐；订阅里已不存在的空间跳过并回 `skippedKnowledgeBaseIds`，自建空间创建者行保留），**不改 `live_revision_*`、不增删修订**，需再 Publish 才对 Portal 生效。**Set live（Rollback，刀 13）**：`POST .../published-revisions/{revisionNo}/set-live`（`admin:agent:update`，与 Publish 同权限；修订缺失 404、目标已是 live 409）单事务只写 `agent.live_revision_id/no`，不增删修订、不改工作副本/MCP/订阅；Portal 每轮读最新指针，回滚即时生效；回滚后再 Publish 照常对比新 live hash，修订号不复用。假历史未做；**admin-web 已接线**（顶栏 Publish + Versions 真列表 + 已发布行「恢复」「设为线上」）。**工作副本快照（刀 15）**：`GET .../ai/working-copy-snapshot`（读权限 `admin:agent:list`，只读事务，agent 缺失 404）返回当前工作副本装配出的闭集快照、其 `contentHash`（与 Publish 同一装配与 `AgentRuntimeBundleCodec.contentHash`）、live 修订的 hash/号，以及与 Publish 409 同口径的 `unpublishedChanges`（live 行存在且 hash 相同 → false；其余含从未发布 → true）；不写库、不改 Publish/Restore/设为线上。
- **Run 归属（刀 12）**：`AgentRunMeta.bundle{source, revisionNo?, contentHash?}` 逐轮落 `agent_meta`（旧 JSON 缺省 null，旧消息不回填）。Portal：`AgentAiConversationServiceImpl.prepare` 经 `AgentLiveRuntimeBundleService.findLive`（`findLiveBundle` 保留为委托）解析出 `LIVE`（`revisionNo` + `AgentRuntimeBundleCodec.contentHash`）或 `WORKING_COPY`，随 `ChatPreparation.bundle` 在 `AgentAiServiceImpl.persistTurn`（同步/流式/断连补落库共用）并入 runMeta，执行层回报的 bundle 不采信；`withoutTrace` 保留 bundle，bundle 不进 SSE 白名单与站点消息 DTO。Admin Preview：`AdminAiPreviewServiceImpl` 落库前恒标 `WORKING_COPY`。`WORKING_COPY` 不记 `contentHash`（工作副本可变，且其装配只在 admin 侧，不为本刀另造第二份）。`GET .../conversations/{id}/messages` 的 `agentMeta.bundle` 自然透出；Python / Trace schemaVersion / Publish·Restore 语义不变。

## 平台区与模型管理（#214/#215）

- 菜单自 V67 起四组结构：**AGENT／模型／工具／统计**（分组父节点为结构容器，AI 用量归统计组）。
- **模型 API 管理**（菜单「模型」，页面 `/ai/model-entries`）：三层 **品牌 → 通道 → 模型**（V75）。通道 `agent_model_channel` 是凭据真相（`/api/admin/ai/model-channels`，GET 目录＋API 通道 POST/PUT/DELETE，响应不含 key 正文）；条目 `agent_model_entry`（`/api/admin/ai/model-entries`）新建必须挂通道，条目上的 `api_key`/`base_url` 是通道凭据的物化副本（通道换 key/改地址同事务改写其全部条目，条目乐观锁冲突整单 409），所以组链、预览、网关、嵌入类读条目的路径不变；`mode` 由通道类型推出（OAUTH→CLI、API_KEY→KEY）。V75 未回填的无通道存量 KEY 行可走 legacy 更新（省略 `channelId`、保留自身凭据）或挂到已有 API 通道；写接口（含 `sync-cli`）权限为 `admin:ai-model:update`，读为 `admin:ai-model:read`。
- 通道类型枚举 `AdminAiModelChannelConstants.ChannelType`：已接入 Codex OAuth／OpenAI API／Azure OpenAI／Claude OAuth／Anthropic API／Antigravity／Gemini API／Muse Code OAuth；Gemini CLI、Vertex AI、Meta API 仅预留（`supported=false`，接口不返回、不可创建）。OAuth 通道每类最多一条（部分唯一索引），只由 CLI 同步创建；人工只能建 API_KEY 通道、只能往 API_KEY 通道加条目；`modelSpec` 可只填模型 id，服务端补通道协议前缀，前缀与通道不符拒绝。通道下仍有条目时不能删。
- CLI 条目由代理账号派生物化（V68 `derived_source`）：打开页面时 `POST .../model-entries/sync-cli` 同步，派生行只读。派生单位是「OAuth 通道 × 模型」：同步给每个 CPA 账号写通道路由前缀（`PATCH /v8/management/credentials/fields`，codex-oauth／claude-oauth／antigravity／muse-oauth），条目 spec 为 `openai:{前缀}/{模型 id}`，同名模型在两个通道是两条；前缀写失败报告 `PREFIX_FAILED`。同步走专用可信快照 `usageSnapshotForSync`，快照不可用时返回 SNAPSHOT_UNAVAILABLE 且不批量停用派生行；V75 前无通道的存量 CLI 行按模型 id 由第一个发布该模型的通道原地认领（id 不变，报告含 claimed 计数），未被认领的人工行不动。代理状态与同步报告带 `force-model-prefix` 实况（本产品要求开启，见 `services/proxy-services/config.yaml`）。
- 代理服务本体端点不变（`/api/admin/ai/proxy-services`：进程与已登录账号、pacing 生效值透传、客户端 API key、CLI 登录）；旧「API 管理」页已退役（V73 菜单软删，`/agent/api` 与 `/ai/proxy-services` 旧路由重定向到模型页），网关访问 Key 管理 `gateway_access_key`（`/api/admin/ai/gateway-access-keys`，签发明文仅一次性返回、只存 SHA-256）自 #215 起挂在模型页分节。
- **Prompt 模板**（工具组，页面 `/ai/prompt-templates`）：V70 把配置预设的 prompt 部分升为独立资产 `agent_prompt_template`（`/api/admin/ai/prompt-templates`）；agent 侧改存本地副本（`prompt_system_prompt`/`prompt_temperature`＋来源留痕 `prompt_template_id`）与自有技能集 `default_skill_ids`，套用模板即拷贝、之后互不联动。配置预设已退役（表保留备查、停读停写，引用列 V72 已删）。
- **MCP**（工具组独立页 `/ai/mcp-servers`，#214 UoW-5 自 AI 设置页搬出）：全局注册表存 `agent_runtime_config.mcp_servers_json`（`/api/admin/ai/mcp-config`），per-agent 三态选择 INHERIT／OFF／CUSTOM（`agent_ai_mcp_selection`）。
- **Skills 货架**（工具组，页面 `/ai/skills`，V71）：`GET /api/admin/ai/skills` 平台级只读目录＋B 层自选开关状态；技能本体仍是 agent-services 的文件定义（见 Python 一节）。B 层自选开关默认开（2026-12-02 提交 f695061）。

## 模型链解析语义（#249 甲）

- 运行时唯一实现是 agent-core 的 `ModelChainResolver`（#132，admin 试聊/预览与站点 chat 共用）。现行生产路径 `resolveMemberChain`（**#249 甲**）：按模式过滤后，**名单首位为主用**（不看平台 `defaultEntry`）；全非默认名单仍生效；主用凭证组装不出（无 spec／无 key）时整链为空（诚实 BLOCKED，备援不得越过坏主用顶上，ADR-0004）；其余成员按名单序备援，凭证组装不出的跳过。平台 `defaultEntry` 仍服务入口管理与两层形态 `resolveChain`，不参与 Agent 对话组链主用判定。
- 链的名单来源是 agent 自有双链字段（V69：`chain_key_entry_ids`/`chain_cli_entry_ids`，按 KEY／CLI 模式各一份有序名单）；`agent_ai_chain_preset` 只是模板库（套用即拷贝，不参与解析）。网关 `/v1` 的 alias 链规则独立，在 `GatewayV1ServiceImpl` 内维护，不走本解析器。
- 与 admin-web 链编辑器（`isPrimary = index === 0`）及 `docs/admin-web/CURRENT_STATE.md` 口径一致。

## API key 与运行配置（#146）

- 检索/嵌入侧四项以**页面配置为真相源**：`agent_runtime_config` 单行表（V47）存 RETRIEVAL_DATABASE_URL、AI_EMBEDDING_MODEL、AI_EMBEDDING_DIMENSIONS、GEMINI_API_KEY（密文＋`config_version`），`GET/PUT /api/admin/ai/runtime-config`＋`POST .../retry-push`，保存后经 `HttpAgentClient` 推送 agent-services 热替换（Python 侧版本防旧、真探活后才原子替换，失败续旧）；`.env` 只剩启动保底。GET 时 DSN 脱敏、key 只回 configured 与末 4 位 hint。agent-services 启动时经 `GET /internal/agent/v1/runtime-config` 反向收敛。
- 对话侧凭证在各模型入口自己的 `api_key`；CLI 模式走代理 OAuth，不用条目 key。

## 知识库（解耦后形态，#209）

- **知识空间**（`agent_ai_knowledge_base`）＋**订阅表**（`agent_ai_knowledge_base_subscription`）：base 的 `created_by_agent_id` 只作创建者留痕；agent 的可达空间集＝自己创建的∪订阅的。文档写入仍限创建者，订阅者只读消费。
- 向量**按空间单写一份、分区键＝`base_id`**；订阅/解链只动订阅行，不扇出或删索引。文档表 `agent_id` 列已删（V64），所有者只经所属空间的创建者推导。
- 嵌入类登记制（#126＋V61 空间作用域）：`agent_embedding_class` 一行一类、只引用模型入口 `entry_id`，spec/key/baseUrl 运行时从被引用入口解析；作用域按知识空间，读取按空间登记在前、全站登记在后合并（上限 4 类）。文档落 `index_embedding_spec` 记录索引所用类集，与当前登记不一致即 `indexStale`。
- 存量索引收官走全量重建端点 `POST /api/admin/ai/knowledge/rebuild-all-spaces`（先清旧 agent 分区、再按空间逐篇重建、回对账报告）。知识中心 `GET /api/admin/ai/knowledge-overview` 给全平台文档/索引健康聚合，`POST .../knowledge/reindex-failed` 批量重试失败文档。

## 对话、试聊与用量（要点）

- Portal 双模式：chat/stream 请求 `mode` 必填（KEY/CLI），按模式组链、备援封闭在模式内；所选模式无可用入口时 Java 直接 BLOCKED、不发执行层。**正式对话配置源（拍板 B）**：有 `live_revision_*` 时读已发布快照（Prompt／技能／双链／MCP／知识订阅 baseId[]）；无 live 时兼容读工作副本。后台试聊（Admin Preview）仍只读工作副本；只注入该模式主用入口、不带备援；预览可传 `mode`/`skills`/`todos`，显式 `skills`（含空数组）以请求为准、缺省读 agent 自有技能集。
- 对外 API 网关 `/v1/**`：`GET /v1/models` 列 enabled 且有 alias 的入口；`POST /v1/chat/completions` 按 alias 精确匹配（第一期只支持 OpenAI 兼容入口），429/5xx/连接失败顺链重试，流式已写出字节后不再切换。
- 用量记账（#140）：`agent_ai_usage` 一表覆盖 Portal 聊天／后台试聊／对外网关／经验提炼四来源，每请求一行、写入失败只 log；`GET /api/admin/ai/usage` 按日/agent/模型聚合＋明细（用量页在统计组）。
- 经验沉淀（#184）：提炼管线、人审界面（`/api/admin/ai/experience-lessons`，AI 设置页「经验沉淀」节）、请求注入均已落地（已批准条目随 `AgentChatRequest.experienceLessons` 下发，Python 侧组装为独立提示段，开关默认开）；剩 UoW-5 全链实走度量收官（本机验收挂账）。

## agent-services（Python）现状

- **DONE.trace（schemaVersion=1）**：流式成功终态携带单轮 Trace（AGENT 根 + 真实 TOOL spans，`toolCallId` 对齐 SSE）；无工具不编造 TOOL；无 Provider 仍 503、中途失败 ERROR 可带 `status=error` 根 span（ADR-0004）。Python **不落库**。Java **ADMIN_PREVIEW** 在有非空 `DONE.reply` 时把 `trace` 写入 ASSISTANT `agent_meta.trace`（回填 `conversationId`/`assistantMessageId`）；`GET .../ai/conversations/{id}/messages` 读回；旧消息无 trace → null。Portal SSE 白名单与落库均不下发/不写 `trace`。admin-web Playground「本轮执行」有真实 spans 才画轻量树（仅 AGENT+TOOL）；无 spans 不合成 PREPARE/MODEL。契约见 [`docs/contracts/AGENT_TRACE_CONTRACT.md`](../contracts/AGENT_TRACE_CONTRACT.md)。
- **harness 四文件分层**（`services/agent-services/harness/`，共约 10.5KB）：`background.md`（665B）、`guardrails.md`（2965B）、`tool_guidance.md`（3409B）、`EXPERIENCE.md`（3500B，L1–L5 存档；现役经验走 #184 条目注入）。每轮对话由 `assemble_harness` 现读磁盘组装，运行时零 Harness² 递归代码。
- **skills 本体**是 `services/agent-services/skills/` 下的文件定义（12 个技能目录）；Java 侧只经货架页与自有技能集引用 id。
- **后台任务工具**（#188 v1）：`agent/background_tasks.py` 提供 spawn/get/list/cancel 四工具，默认注册；注册表仅进程内内存（TTL 1 小时），无 UI 入口、无完成通知，落库/列表页/通知的 v2 未立项。
- **Harness² 离线优化管线**（`src/agent_services/evals/harness2/`，#257–#275）：生产基线→离线递归优化（上游 core 的 recursion/selection/library＋本地 adapter/proposer 适配层）→候选→沙箱评测盖章（eval_binding 强绑定）→发布判定器七条件裁决→人工 apply（原子写＋备份＋可回滚）。全局预算、评测遥测、三臂实验框架（experiment_run）均已落地；上游 schedule 未接入（评估结论：有阻塞）。它是**离线工具链**，不进生产 chat 路径；细节见 `services/agent-services/evals/README.md` 与包内 docstring。
- 检索基线参数：MIN_SCORE 0.35、SCORE_RATIO_FLOOR 0.7、RERANK_CUTOFF 开、MAX_CHUNKS_PER_SOURCE 2（`src/agent_services/retrieval/` 与 config）。

## 域完成度（后端）

- **Site Auth = BACKEND_COMPLETE**（旧「Site 登录未开始」文档已过时）。
- **Menu 写已落地**：`POST/PUT/DELETE /api/admin/menus`（菜单行仍是 `resource_type=MENU` 的权限点）；侧栏只显示 ACTIVE。
- **Content / Appearance = REMOVED**（2026-12-15，V79：表 DROP、API 与权限软删；见 `CONTENT.md`）。

## 已知未决／欠账（如实列）

- **`site_template` / `agent.template_id` 清理另案**：V30 已功能下架（种子软删、API/页移除）；V79 明确不 DROP。现状：`AdminAgentEntity` / `AgentEntity` 仍有字段，MyBatis/H2 夹具仍建 `site_template` 与列，**service / DTO / Admin API 均不读写 `templateId`**。与 `prompt_template_id`（Prompt 模板留痕）不是同一列。清理需新迁移（DROP 列前先确认无 FK/存量业务依赖），未立项前勿动。
- **派生同步真环境复核待做**：CLI 派生同步的快照安全闸与人工行认领已落代码（#248），但下次本机起代理打开模型页前的真环境复核尚未做；派生同步服务已补专属测试（`AdminAiCliEntrySyncServiceImplTest`）。
- **Dependabot 大版本 PR 待单独验证**：Spring Boot 4.2.0、Spring Cloud 2026.0.0、springdoc 3.2.1 等（2026-12-01 时 10 个 open PR），须逐个验证后再合。
- **本机真环境验收挂账**：#126 真环境剩余项、#152 pacing 生效值核实、#179 两轮实走、#180/#182 评测轮次、#184 UoW-5 全链实走、#183 临时绕行 env 移除，均须 kou 本机执行。
- **Harness² 测量挂账**：U01 真基线重建与 U07 三臂真跑待 kou 本机用真模型执行（框架与手册已就绪）；C′ 同步形态永久禁止，C′-lite 仅为评估结论、未立项。

## 仍有效的 SPEC

- `数据字典/*`（与 Flyway 冲突时以 Flyway 为准）
- 结构与命名：`.cursor/rules/backend-structure.mdc`

原 `设计文档/`（基础架构、数据与持久层、权限与后台管理等长文）已于 2026-10-29 整体移除，见 git 历史；阶段联调记录、作业检查、过时完成度总览（原 `docs/archive/`、`implementation-history/`）亦同批移除。
