# ENVIRONMENT_VARIABLES

```yaml
artifact_type: RUNBOOK
status: CURRENT
last_verified: 2026-10-30
```

环境变量的**全表权威**：默认值逐项取自当前代码的占位符 / Settings 定义（出处列）。其他文档只引用本文，不复制默认值。本地怎么配、怎么起见 [`LOCAL_DEVELOPMENT.md`](./LOCAL_DEVELOPMENT.md)。

读取方总览：Java 只读 `services/website-services/.env`；Python 只读进程 cwd 下的 `services/agent-services/.env`；前端读各自构建/启动时的 `VITE_*`；根 `docker-compose.yml`（自架）读仓库根 `.env`。`POSTGRES_*` / `REDIS_PASSWORD` / `MINIO_*` 必须与正在运行的 local-stack 容器一致；`.env.example` 中的 `mywebsite` / `CHANGE_ME` 是占位。`AGENT_INTERNAL_SERVICE_TOKEN` 在 Java 与 Python 两边必须相同。

## 1. Java：数据库 / Redis（auth、admin、agent-app 共用占位符）

出处：各服务 `src/main/resources/application.yml` / `application-local.yml`。

| 变量 | 必填 | 代码默认 | 说明 |
|------|------|----------|------|
| `POSTGRES_DB` | 否 | `my_website_dev` | 经 `DB_URL` 占位符嵌套引用 |
| `POSTGRES_USER` | 否 | `mywebsite` | 经 `DB_USERNAME` 回退引用 |
| `POSTGRES_PASSWORD` | **是**（本地须与容器一致） | `CHANGE_ME`（占位） | 经 `DB_PASSWORD` 回退引用 |
| `DB_URL` | 否 | `jdbc:postgresql://localhost:5432/${POSTGRES_DB}` | 直接给 JDBC 时优先 |
| `DB_USERNAME` | 否 | 回退 `POSTGRES_USER` | |
| `DB_PASSWORD` | 否 | 回退 `POSTGRES_PASSWORD` | |
| `AUTH_DB_URL` / `AUTH_DB_USERNAME` / `AUTH_DB_PASSWORD` | 否 | 回退 `DB_*` 同上 | 仅 auth 使用（`auth/application.yml`） |
| `REDIS_HOST` | 否 | `localhost` | |
| `REDIS_PORT` | 否 | `6379` | |
| `REDIS_PASSWORD` | **是**（本地须与容器一致） | `CHANGE_ME`（占位） | |
| `AUTH_REDIS_HOST` / `AUTH_REDIS_PORT` / `AUTH_REDIS_PASSWORD` | 否 | 回退 `REDIS_*` | 仅 auth 使用 |

## 2. Java：JWT / JWKS / 端口（auth）

出处：`auth/src/main/resources/application.yml`、`application-local.yml`。

| 变量 | 必填 | 代码默认 | 说明 |
|------|------|----------|------|
| `AUTH_APP_PORT` | 否 | `8083` | auth 监听端口 |
| `AUTH_JWT_PRIVATE_KEY_PATH` | 否 | `./secrets/local/auth-private.pem` | 相对 auth 模块目录；不要写 `CHANGE_ME`（见 LOCAL_DEVELOPMENT §2） |
| `AUTH_JWT_PUBLIC_KEY_PATH` | 否 | `./secrets/local/auth-public.pem` | |
| `AUTH_JWT_KEY_ID` | 否 | `auth-local-rs256-key-1` | |
| `AUTH_JWKS_URI` | 否 | `http://localhost:8083/.well-known/jwks.json` | 业务服务验签拉取地址 |
| `SECURITY_REFRESH_COOKIE_SECURE` | 否 | `true`（`application.yml`）；local profile 为 `false` | refresh cookie 是否只走 HTTPS |

## 3. Java：Flyway

| 变量 | 必填 | 代码默认 | 说明 |
|------|------|----------|------|
| `FLYWAY_ENABLED` | 否 | `true` | admin 执行迁移（当前至 V35）；auth 的 local profile 关闭 |
| `AGENT_APP_FLYWAY_ENABLED` | 否 | `false` | **agent-app 读的仍是这个历史变量名**（`agent/agent-app/src/main/resources/application.yml`）。注意根 compose 里另设的 `AGENT_APP_FLYWAY_ENABLED` 目前没有代码消费者，不要靠它控制 agent-app |

## 4. Java：对象存储 MinIO

出处：`admin` / `agent-app` 的 `application(-local).yml`。

| 变量 | 必填 | 代码默认 | 说明 |
|------|------|----------|------|
| `MINIO_ENDPOINT` | 否 | `http://localhost:9000` | |
| `MINIO_ACCESS_KEY` | **是**（用存储时） | `CHANGE_ME`（占位；个别模块默认空） | 须与 local-stack MinIO root 一致 |
| `MINIO_SECRET_KEY` | **是**（用存储时） | `CHANGE_ME`（占位；个别模块默认空） | |
| `MINIO_BUCKET` | 否 | `uploads` | |
| `MINIO_SECURE` | 否 | `false` | 是否 HTTPS 访问 MinIO |

## 5. Java：调 Python（admin、agent-app）与模型入口

出处：`admin` / `agent/agent-app` 的 `application.yml`，及 `application-local.yml`。

| 变量 | 必填 | 代码默认 | 说明 |
|------|------|----------|------|
| `AGENT_BASE_URL` | 否 | `http://127.0.0.1:3001` | Java → agent-services 根地址 |
| `AGENT_BUSINESS_API_BASE_URL` | 否 | `http://127.0.0.1:8082`（根 compose 为 `http://agent-service:8082`） | Java 随对话传给 Python 的 agent-app internal 根地址；空则沿用 Python `BUSINESS_API_BASE_URL`。Python 在 Docker 内会把 loopback（`127.0.0.1`/`localhost`）改写为 `host.docker.internal`（Issue #265）；也可显式写成该地址 |
| `AGENT_INTERNAL_SERVICE_TOKEN` | **是** | 本地占位默认 | 与 Python 同名变量必须一致 |
| `AGENT_CONNECT_TIMEOUT_MS` | 否 | `2000` | HttpAgentClient |
| `AGENT_READ_TIMEOUT_MS` | 否 | `120000` | 须大于工具超时 30s，并与站点 SSE 120s 对齐；POST 读超时不重试，避免对话副作用执行两次 |
| `AGENT_RETRY_MAX_ATTEMPTS` | 否 | `1` | |
| `AGENT_TRACE_IO_STORE_MAX_CHARS` | 否 | `4000` | admin 落库 Preview Trace 前，TOOL 节点 `input`/`output` 单字段字符上限（V4 BE-1d 兜底，超出截断加 `…[truncated]` 并标 `ioTruncated`）；`<=0` 不保留 I/O |
| `AGENT_TRACE_IO_STORE_MAX_TOTAL_CHARS` | 否 | `64000` | 同上，整棵树 I/O 总字符预算；超出预算的节点 I/O 置 null 并标 `ioDropped` |
| `AGENT_TRACE_IO_RETENTION_DAYS` | 否 | `30` | admin Trace 节点 I/O 摘录保留期（V4 Q7），单位天。定时任务把早于该天数的 ASSISTANT 消息 `agent_meta.trace.spans[*]` 的 `input`/`output` 置 null、去掉 `ioTruncated`/`ioDropped` 并标 `attributes.ioExpired=true`；Trace 结构与时钟保留。`<=0` 关闭 |
| `AGENT_MEMORY_RETENTION_DAYS` | 否 | `0` | admin 记忆保留期（V4 BE-2d），单位天；`0`（默认）＝不自动删除。大于 0 时定时任务按 `created_at` 软删除超期的 `agent_user_memory`，并按 Agent 写一条 `RETENTION_PURGE` 审计（只记条数） |
| `AI_MODEL_ENTRY_SECRET` | 否 | `local-dev-model-entry-secret`（`application-local.yml`） | 模型入口 api_key 的 AES-GCM 口令；生产必须换成独立口令。空则明文兼容旧行。模型入口双模式（KEY/CLI，Flyway V35）由后台「模型入口」维护，不走环境变量 |
| `PROXY_SERVICES_BASE_URL` | 否 | `http://127.0.0.1:8317`（根 compose 的 admin 为 `http://proxy-services:8317`） | admin 访问 proxy-services 的根地址 |
| `PROXY_INTERNAL_SERVICE_TOKEN` | 否 | 空；`application-local.yml` 与本地 Compose 默认 `（本地自设随机值，无默认值）` | 与 `services/proxy-services/.env` 同名变量相同，形式与 `AGENT_INTERNAL_SERVICE_TOKEN` 一致。Compose 把它注入进程为 `MANAGEMENT_PASSWORD`。空则后台只能看进程是否可达 |

## 6. Gateway

出处：`gateway/src/main/resources/application.yml`、`application-prod.yml`。

| 变量 | 必填 | 代码默认 | 说明 |
|------|------|----------|------|
| `SPRING_CLOUD_GATEWAY_SERVER_WEBFLUX_TRUSTED_PROXIES` | 否，且不要设置 | `(?!)`（写在 `application.yml` 与 `application-prod.yml`） | 覆盖该值会让匹配到的对端用转发头第一段替换 TCP 地址。不是 `(?!)` 时 `ClientIpGatewayFilter` 拒绝启动。口径见 [`SECURITY.md`](./SECURITY.md) |

## 6.1 Java：i18n（auth / admin / agent-app）

出处：各模块 `application.yml` 的 `app.i18n`（`I18nProperties`）。一般不经环境变量覆盖。

| 配置键 | 必填 | 代码默认 | 说明 |
|--------|------|----------|------|
| `app.i18n.default-locale` | 否 | `zh-CN` | 无 `Accept-Language` 或不在支持列表时回退；根 `messages.properties` 为简体中文 |
| `app.i18n.supported-locales` | 否 | `ja-JP`, `zh-CN`, `en-US` | BCP 47；日文在 `messages_ja_JP.properties` |

admin-web 请求会带 `Accept-Language`（取自用户偏好，默认 `zh-CN`）；agent-portal 固定 `zh-CN`。

## 7. Python：agent-services

出处：`services/agent-services/src/agent_services/config.py`（`Settings`，别名即变量名）与 `observability/otel.py`。`.env` 在进程 cwd。

| 变量 | 必填 | 代码默认 | 说明 |
|------|------|----------|------|
| `AGENT_INTERNAL_SERVICE_TOKEN` | **是** | 空 → 启动 fail-fast | 与 Java 同名变量一致 |
| `PORT` | 否 | `3001` | |
| `UVICORN_WORKERS` | 否 | `1` | |
| `AI_MODEL` | 否 | 空 | 进程回退 spec（如 `google:gemini-3-flash-preview`）。Java `ai_model_entry` 有启用的默认入口时，对话用该入口的 spec 和 key；都没有 → BLOCKED（chat 503，ADR-0004） |
| `AI_PROVIDER_API_KEY` | 视 Provider | 空 | OpenAI-compatible / Google 直配凭证。未直配且嵌入模型是 Google 时，读同一份 `.env` 里的 `GEMINI_API_KEY` 或 `GOOGLE_API_KEY` |
| `AI_PROVIDER_BASE_URL` | 否 | 空 | 直配时传给 Provider |
| `AI_FALLBACK_MODELS` | 否 | 空 | 逗号分隔 fallback spec。**只挂进程主模型**（无入口路径）；Java 模型入口的备援来自请求带入的入口链，不读此变量。仅 Provider API 错误时切换。主模型或入口本身 BLOCKED 时不顶替。备用凭证走各 Provider 原生变量，不复用入口 apiKey |
| `AI_ALLOW_PROCESS_MODEL` | 否 | `false` | 请求未带 Java 模型入口时，是否允许用进程 `AI_MODEL` 顶替作答。默认关：入口驱动的对话（门户/试聊/OCR）没选到入口即 BLOCKED，不许环境模型静默顶上（Issue #145 F1）。仅本机调试可设 `true` |
| `RETRIEVAL_DATABASE_URL` | 否 | 空 | 独立 `agent_retrieval` 库（专用 DB 用户，禁止读 Java 业务表）。与下面两个嵌入键任一缺失时，启动日志和 health `retrievalBlockedReason` 列出缺的键名；索引请求 503 `RETRIEVAL_NOT_CONFIGURED`（message 点名缺项，不是 `EXTERNAL_DEPENDENCY_BLOCKED`）。问答仍可用，检索失败只降级 |
| `AI_EMBEDDING_MODEL` | 否 | 空 | 例 `openai:text-embedding-3-small` 或 `google:gemini-embedding-001`。缺失时与上一行同一套启动日志、health 缺项和索引错误 |
| `AI_EMBEDDING_DIMENSIONS` | 否 | `1536` | 遗留 `chunks` 表的向量维度（如 gemini-embedding-001 可设 768）。小于 1 视为未配置，同样列入缺项。同维度的其它嵌入模型共用这张表，查询按模型名过滤；维度不同则另建 `chunks_d<维度>`，不删除已有类 |
| `RETRIEVAL_MIN_SCORE` | 否 | `0.35` | 余弦门槛；低于此分的向量命中不返回。`0` 关闭；越界或非数字 → 启动 fail-fast |
| `RETRIEVAL_SCORE_RATIO_FLOOR` | 否 | `0.7` | 与最高分比值的下限（`config.py`） |
| `RETRIEVAL_MAX_CHUNKS_PER_SOURCE` | 否 | `2` | 每来源最多返回块数 |
| `RETRIEVAL_HNSW_EF_SEARCH` | 否 | `40` | HNSW 检索参数 |
| `RETRIEVAL_RERANK_ENABLED` | 否 | `true` | |
| `RETRIEVAL_RERANK_TIMEOUT_SECONDS` | 否 | `4.0` | |
| `RETRIEVAL_RERANK_MAX_CANDIDATES` | 否 | `12` | |
| `RETRIEVAL_RERANK_CUTOFF` | 否 | `true` | |
| `BUSINESS_API_BASE_URL` | 否 | 空 | Tools 回调 Java agent-app internal（如 `http://127.0.0.1:8082`）；缺失 → 不注册业务工具。容器内对 loopback 的改写同上 |
| `AGENT_SKILLS_DIR` | 否 | 空（源码 `skills/`） | Docker 默认 `/app/skills`（根 compose） |
| `AGENT_HARNESS_DIR` | 否 | 空（源码 `harness/`） | 平台 background / guardrails / tool guidance 目录 |
| `AGENT_DEFAULT_SKILLS` | 否 | `orchestration` | 逗号分隔默认 skill id |
| `AGENT_SKILLS_UNKNOWN_POLICY` | 否 | `ignore` | 或 `reject`；未知 skill id 时记 `skillsMissing` 或 400 |
| `AGENT_SKILLS_MAX_INSTRUCTION_CHARS` | 否 | `12000` | |
| `AGENT_SKILLS_SELF_SELECT_ENABLED` | 否 | `true` | `true` 时注册 `load_skill` / `read_skill_reference` 并注入 skill catalog 摘要，模型可自选 skill 并按需读 references（Issue #195）；CLI 自选读数后默认开，可显式 `false` 关 |
| `AGENT_ENABLE_TODO_TOOLS` | 否 | `true` | `false` 关闭 todo 编排工具 |
| `AGENT_SUBAGENT_ENABLED` | 否 | `true` | |
| `AGENT_SUBAGENT_MAX_PER_RUN` | 否 | `4` | |
| `AGENT_SUBAGENT_TIMEOUT_SECONDS` | 否 | `60` | |
| `AGENT_SUBAGENT_MAX_REQUESTS` | 否 | `6` | |
| `AGENT_BACKGROUND_TASKS_ENABLED` | 否 | `true` | 后台委派总开关（Issue #188）；还需 `AGENT_SUBAGENT_ENABLED` 开才注册 spawn/get/list/cancel 四工具，关时组装逐字回归 |
| `AGENT_BACKGROUND_TASK_MAX_CONCURRENT` | 否 | `2` | 同时 QUEUED/RUNNING 的后台任务上限；超限时 spawn 直接回拒绝信息，不排队 |
| `AGENT_BACKGROUND_TASK_TIMEOUT_SECONDS` | 否 | `300` | 单个后台子任务墙钟超时；子任务请求上限沿用 `AGENT_SUBAGENT_MAX_REQUESTS`，用量记任务记录、不并主 run、不入 Java 用量表 |
| `AGENT_BACKGROUND_TASK_TTL_SECONDS` | 否 | `3600` | 已结束后台任务的结果保留时长，过期后 get/list 不再可见；注册表仅进程内存，进程重启全部丢失（v1，持久化属 v2） |
| `AGENT_MEMORY_EXTRACTION_ENABLED` | 否 | `true` | |
| `AGENT_TRACE_IO_MAX_CHARS` | 否 | `2000` | 仅 Admin 预览：DONE.trace 中 TOOL 节点 `input`/`output` 摘录单字段字符上限（V4 BE-1d）；先按敏感键名脱敏为 `[redacted]`，超出截断加 `…[truncated]` 并标 `ioTruncated`；知识检索输出不摘录（`outputOmitted`）；`0` 关闭；Portal 恒不采集 |
| `AGENT_EXPERIENCE_LESSONS_ENABLED` | 否 | `true` | 已批准经验条目（Issue #184）的组装开关；关闭后请求带 `experienceLessons` 也不注入，系统提示与未启用时逐字一致，供 lessons 关/开对照 |
| `MCP_SERVERS_JSON` | 否 | 空 | MCP 客户端配置 JSON 数组；缺失 → `mcpStatus=DISABLED`。字段：`enabled`/`headers`/`toolPrefix`/`initTimeoutSeconds`/`transport`（`http` 默认，`sse` 或 url 以 `/sse` 结尾；`stdio` 及其它值跳过并告警）。非法 JSON → `INVALID_CONFIG`（进程可起）。已配置但连接失败 → chat `503 MCP_UNAVAILABLE`。页面保存过注册表后以 `agent_runtime_config.mcp_servers_json` 为准（热替换；保存空数组后不再回退本变量；从未保存时本变量仍是基线）。深检 `GET /internal/v1/mcp/ready`；`restrict=true` 时只探重复 query `onlyNames`（列表空＝不探），缺省探全局启用集 |
| `AGENT_MAX_REQUESTS` | 否 | `20` | 单轮最大模型请求数；`<=0` 不限。超限 → chat `422`，`errorCode=AGENT_BUDGET_EXCEEDED` |
| `AGENT_MAX_TOOL_CALLS` | 否 | `50` | 单轮最大成功工具调用数；`<=0` 不限 |
| `AGENT_MAX_TOTAL_TOKENS` | 否 | `0`（不限） | |
| `AGENT_TOOL_TIMEOUT_SECONDS` | 否 | `30` | todo / MCP 均生效；超时 → 模型收到重试提示 |
| `AGENT_HISTORY_MAX_CHARS` | 否 | `24000` | 送模历史字符预算；超出时把被裁前缀摘要进本轮系统提示，不回写会话。摘要模型调用计入同一轮 `AGENT_MAX_*` 总账；摘要失败仍降级为只裁剪 |
| `AGENT_STREAM_WINDOW_CHARS` | 否 | `320` | 流式 `TEXT_DELTA` 窗口缓冲字元数（Issue #198）：最近 N 字延迟下发，后验护栏通过后释放；命中整答替换时丢弃未下发尾部。非绝对防泄露（已释放前缀无法收回）。`<=0` 关闭缓冲 |
| `AGENT_CLEAR_TOOL_RESULTS_ENABLED` | 否 | `true` | `true` 时生产 Agent 挂 `ClearToolResults`（Issue #263 / V3-C）：同 run 内清空过旧工具返回、保留最近 `keep_pairs`；零 LLM。与跨轮 `prepare_history_summary` 并存，**不**叠 `SummarizingCompaction` |
| `AGENT_CLEAR_TOOL_RESULTS_KEEP_PAIRS` | 否 | `3` | `ClearToolResults` 保留的最近工具 call/return 对数 |
| `AGENT_CLEAR_TOOL_RESULTS_MAX_FRACTION` | 否 | `0.9` | 估计 tokens 超过模型上下文窗口该比例时触发清空；`<=0` 或 `>1` 时视为关闭 capability |
| `AGENT_OTEL_INCLUDE_CONTENT` | 否 | `false`（`otel.py` 读环境） | `true` 时 Agent span 记录 prompt/completion/工具参数正文（含 PII，仅排障） |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | 否 | 空 | 设置后启用 OTLP trace |
| `OTEL_SERVICE_NAME` | 否 | `agent-services`（`otel.py`） | OTel resource 属性 |
| `OTEL_DEPLOYMENT_ENVIRONMENT` | 否 | `local`（Settings 别名；`otel.py` 侧缺省 `unknown`） | 部署环境标识 |
| `AGENT_CONTRACT_USE_TEST_MODEL` | 否 | `false` | **仅契约 IT**；注入 TestModel，生产勿设 |

注：旧版文档里 `RETRIEVAL_MIN_SCORE` 条目下关于代码型 token 字面量匹配的长段行为描述属于检索实现细节，已移出参数表（实现以 `config.py` 与检索代码为准）。

## 8. 前端

出处：`apps/admin-web/src`、`apps/agent-portal/src` 的 `import.meta.env` 消费点。

| 变量 | 哪个应用 | 必填 | 代码默认 | 说明 |
|------|----------|------|----------|------|
| `VITE_API_BASE_URL` | admin-web | 否 | `/api`（`src/utils/http/axios.ts`、`src/api/aiApi.ts` 的 `?? '/api'`） | API 基地址；dev 时经 vite proxy 走 gateway |
| `VITE_SITE_WEB_BASE_URL` | admin-web | 否 | 空（回退 `localhost:5174` 的 agent-portal 地址） | 「访问前台」链接用的已部署 agent-portal 地址（`src/utils/agentWebUrl.ts`）。变量名是历史名，指向的是 agent-portal，不是已删除的 site-web |
| `VITE_API_BASE_URL` | agent-portal | 否 | 空（同源相对路径，`src/config/env.ts`） | |
| `VITE_PORTAL_AGENT_ID` | agent-portal | 否 | 空 | 正整数；仅作登录会话缺失时的后备 Agent ID（`/api/agent/{agentId}/ai/**`）。根 compose 部署时它是 `web` 的 build arg，改值必须重建镜像 |
| `VITE_USE_MOCK` | admin-web | — | — | **已无消费者**，不因该变量切换 mock / real（见 `../rules/MOCK_POLICY.md`） |

## 9. 根 compose（自架部署）读的 `.env`

出处：仓库根 `docker-compose.yml`。只列与启动直接相关者，全量以该文件 `${}` 引用为准：`POSTGRES_DB` / `POSTGRES_USER` / `POSTGRES_PASSWORD`、`REDIS_PASSWORD`、`AGENT_INTERNAL_SERVICE_TOKEN`、`AI_MODEL`、`AI_PROVIDER_API_KEY`、`RETRIEVAL_DATABASE_URL`、`AGENT_RETRIEVAL_DB` / `AGENT_RETRIEVAL_USER` / `AGENT_RETRIEVAL_PASSWORD`、`AI_EMBEDDING_MODEL` / `AI_EMBEDDING_DIMENSIONS`（默认 `1536`）、`AI_MODEL_ENTRY_SECRET`（默认 `local-dev-model-entry-secret`）、`PROXY_INTERNAL_SERVICE_TOKEN`（无默认，Compose 以 `${...:?}` 强制要求，注入 proxy-services 为 `MANAGEMENT_PASSWORD`）、`AUTH_JWT_PRIVATE_KEY_PATH` / `AUTH_JWT_PUBLIC_KEY_PATH` / `AUTH_JWT_KEY_ID`、`SECURITY_REFRESH_COOKIE_SECURE`（默认 `false`）、`FLYWAY_ENABLED`（默认 `true`）、`VITE_PORTAL_AGENT_ID`（默认空）。细节见 [`SELF_HOSTING.md`](./SELF_HOSTING.md)。
