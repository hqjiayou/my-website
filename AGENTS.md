# Agent 指引（my-website）

以 Agent 为中心的 Monorepo。一个后台总控 `apps/admin-web`，一个 Java 服务 `services/website-services`（gateway / auth / admin / agent / common / infra），一个 Python AI `services/agent-services`（internal only，经 Java `HttpAgentClient` 调用），一个 Agent 用户端 `apps/agent-portal`。2026-10-28 起原 site 服务与 agent client 库合并为单一 `agent` 模块（agent-core＋agent-app），公开站前端 `apps/site-web` 已移除；登录在 `apps/agent-portal`（站点用户）与 `apps/admin-web`（管理员）。

## Source of Truth 顺序

| 层次 | 权威 |
|------|------|
| **Current Reality** | 代码 + DB/Flyway → [`docs/overview/CURRENT_STATE.md`](docs/overview/CURRENT_STATE.md) → 域 `CURRENT_STATE` → [`docs/contracts/`](docs/contracts/) → [`docs/decisions/`](docs/decisions/)（ADR） |
| **Open Work** | **GitHub Issues**（[`docs/overview/ROADMAP.md`](docs/overview/ROADMAP.md) 只留 Issue 号） |
| **High-level Direction** | ROADMAP |
| **Historical Evidence** | 已于 2026-10-29 整体移除（原 `docs/audit/`、`docs/implementation-history/`、`docs/archive/`、`docs/analysis/`），需要查当时文字看 git 历史 — **不指导未来实施** |

## 默认阅读顺序（任务开始前）

1. 本文；`.cursor/rules/` 按其 globs 由 Cursor 自动加载命中的那几份，不必每次全读八份（`project.mdc` 为 alwaysApply）
2. [`docs/README.md`](docs/README.md)
3. [`docs/overview/CURRENT_STATE.md`](docs/overview/CURRENT_STATE.md)
4. 相关域 `CURRENT_STATE`
5. [`docs/contracts/`](docs/contracts/)，然后 [`docs/decisions/`](docs/decisions/)（ADR）
6. 未决工作：GitHub Issues（经 ROADMAP 指针）
7. **当前** Task Brief / Instruction（若有）

以下**默认不得**作为当前实现依据：git 历史中的旧文档（原 `docs/implementation-history/`、`docs/audit/`、`docs/analysis/`、`docs/archive/` 已于 2026-10-29 移除）。文档先看 [`docs/README.md`](docs/README.md) 的三格（现在 / 规格 / 历史），不要沿总览和整体架构说明再往下找第二份现状。

## 模块职责（摘要）

| 区域 | 职责 |
|------|------|
| gateway | 路由 / CORS / RequestId；不做业务与鉴权业务 |
| auth | 登录 / 刷新 / JWT 签发 / JWKS |
| admin | 后台 API、RBAC、Resource Server 验签；**AI 业务主数据**（Prompt/KB/Conversation） |
| agent-app | 站点业务 API；AI chat / internal tools（原 site-app） |
| agent-core | 业务实体/Mapper ＋ `HttpAgentClient` 与 Java↔Python 契约 DTO（原 site-core 与 agent 库合并） |
| agent-services | Python AI Execution（internal only，经 Java 调用） |
| common / infra | 横切契约与基础设施；不放单模块业务 |
| admin-web | 管理后台 UI；经 gateway 调 `/api/**` |
| agent-portal | 站点用户端 PWA（登录、AI 对话、会话历史）；经 gateway 调 `/api/agent/**` |

新建、引用和落点以 [`.cursor/rules/project.mdc`](.cursor/rules/project.mdc) 为准。

## Cursor Rules

| Rule | 作用 |
|------|------|
| [`.cursor/rules/project.mdc`](.cursor/rules/project.mdc) | 新建、引用与落点（alwaysApply） |
| [`.cursor/rules/backend-structure.mdc`](.cursor/rules/backend-structure.mdc) | `website-services` Java 与 Flyway SQL |
| [`.cursor/rules/agent-services.mdc`](.cursor/rules/agent-services.mdc) | `agent-services` Python AI Execution |
| [`.cursor/rules/ai-domain.mdc`](.cursor/rules/ai-domain.mdc) | AI 跨模块边界（含 agent 客户端与 `aiApi`） |
| [`.cursor/rules/admin-web.mdc`](.cursor/rules/admin-web.mdc) | `admin-web` 实现边界 |
| [`.cursor/rules/admin-web-router.mdc`](.cursor/rules/admin-web-router.mdc) | router 目录 |
| [`.cursor/rules/admin-web-styles.mdc`](.cursor/rules/admin-web-styles.mdc) | 全局样式分层 |
| [`.cursor/rules/admin-web-design.mdc`](.cursor/rules/admin-web-design.mdc) | 设计系统硬约束与自检清单 |
| [`.cursor/rules/agent-portal.mdc`](.cursor/rules/agent-portal.mdc) | `agent-portal` 实现边界（站点用户端 PWA） |
| [`.cursor/rules/docs.mdc`](.cursor/rules/docs.mdc) | 文档与 CURRENT_STATE 同步 |

索引与 Agent 协作流见 [`.cursor/README.md`](.cursor/README.md)（含「发现问题怎么办」处置定式、提交规范与标签纪律）。编排入口的 brief 定式在 [`.cursor/brief-template.md`](.cursor/brief-template.md)。变更审查在 [`.cursor/agents/integration-reviewer.md`](.cursor/agents/integration-reviewer.md)。按域缺陷判定和功能完善盘点在 [`.cursor/agents/area-reviewer.md`](.cursor/agents/area-reviewer.md)。工作方式入口（`/dev`、`/fix`、`/hunt`、`/review`、`/audit`、`/pair`）在 [`.cursor/skills/`](.cursor/skills/)，闸门与续跑在 [`.cursor/hooks.json`](.cursor/hooks.json)，说明见 `.cursor/README.md`。

## Agent 能力分层

| 层级 | 职责 |
|------|------|
| 本文 / CURRENT_STATE / 契约 | 项目事实与全局约束（Cursor / Claude Code / Codex **共用**；Claude 经根目录 `CLAUDE.md` → `@AGENTS.md`） |
| `.cursor/rules/` | 模块级、文件级**硬约束**（落点、边界、设计系统）；与 Skill 冲突时以 Rules / 契约 / 本文为准 |
| `.cursor/skills/` | 工作流入口（`/dev` `/fix` `/hunt` `/review` 等）与 Harness 闸门；定义怎么完成任务 |
| [`.agents/skills/`](.agents/skills/) | 阶段能力补充；权威副本，清单见 [`.agents/SKILLS_MANIFEST.md`](.agents/SKILLS_MANIFEST.md) |
| MCP / CLI | 外部工具与实际操作（浏览器用 Cursor IDE Browser MCP） |
| `.cursor/agents/` | 专项任务执行 |
| Harness / ORCA | 评测、反馈与多 Agent 调度 |

### 阶段 → Skill（强制加载）

不依赖模型「觉得相关再读」。进入下表任一阶段时，**先 Read** 对应 `.agents/skills/<name>/SKILL.md`（可多选），再改代码或下审查结论。工作流 `/dev` `/fix` `/review` `/audit` `/hunt` `/pair` 必须按此表执行；派 subagent 时把 Skill 路径写进派工说明。

Claude Code / Codex 不加载 `.cursor/rules/`、`.cursor/skills/`（工作流）与 `.cursor/hooks.json`：本表与下方「硬约束」列即其约束来源，按改动路径自行 Read 对应 Rule；工作流闸门、stop 续跑与 guard 只在 Cursor 生效。

| 阶段 | 路径 / 条件 | 必须加载的 Skill | 硬约束（非 Skill） |
|------|-------------|------------------|-------------------|
| 开发前需求 / 验收项 | `/dev` 写方案与验收项前；`architecture-planner` 出验收标准时 | `requirements-functional-audit` **仅 A 段**（需求质量；不另装 `spec-driven-development`） | Issue UoW / brief；预期需求 ≠ Current Reality |
| 编码 | `services/website-services/**` | `springboot-patterns` | `backend-structure.mdc` |
| 编码 | `services/agent-services/**` | `python-patterns` | `agent-services.mdc`、ADR-0004/0005 |
| 编码 | `services/proxy-services/**` | `go` | 该目录 `AGENTS.md` |
| 编码 | `apps/admin-web/**`、`apps/agent-portal/**` | `vercel-react-best-practices` | `admin-web*.mdc` / `agent-portal.mdc` |
| 编码 | 改公开 API / 契约 / 模块边界 | `api-and-interface-design` | `docs/contracts/`、`project.mdc` |
| 编码 | 新产品视觉方向（已有页除外） | `ui-ux-pro-max` | 已有页：`DESIGN_SYSTEM.md`，禁止 `impeccable init` |
| 编码 | 明确要求视觉审查 / polish | `impeccable` | 同上；不另建 PRODUCT.md/DESIGN.md |
| 规范检查 | 与上列编码同路径 | 同路径语言 / 前端 Skill | Rules + 工作流验证表（lint/test） |
| 代码审查 | 任意 diff 收尾（`/review`；`/dev` `/fix` `/hunt` 收尾） | `requirements-functional-audit` + 走 `integration-reviewer` 四层（代码质量在 reviewer，不另装 `code-review-and-quality`） | `project.mdc` + 命中的模块 Rules；核心验收 Not verified 不得当需求已完成 |
| 需求功能审计 | `/audit`、模块或整仓分段盘点 | `requirements-functional-audit`（走 `area-reviewer` 功能完善审查） | Current Reality 定义见本文；禁止以代码反证需求 |
| 安全审查 | diff 触及鉴权、输入、会话、SQL、密钥、外部响应 | `security-and-hardening` | reviewer 安全条 + hooks |
| 故障修复 | `/fix`、复现失败、根因未明 | `systematic-debugging` | `/fix` 红绿同轮、「不能跳过」 |

Skills 只补充能力，不重新定义本仓开发流程。浏览器自动化用 Cursor IDE Browser MCP，不假定其替代 Figma MCP。

### 跨项目复用（模板提取备忘）

| 可带走（通用） | 留在本仓（专属） |
|----------------|------------------|
| `.agents/skills/` + `skills-lock.json` + 上表「阶段 → Skill」定式 | 本文模块表、CURRENT_STATE、契约、ADR |
| `/dev` `/fix` `/review` 闸门形态、「不能跳过」、双入口 brief | `.cursor/rules/*` 内容、设计系统、Menu/5E |
| `CLAUDE.md` → `@AGENTS.md`、`.agents` 权威 + Claude junction | Harness²、agent-services 运行时 skills、ORCA/编排 |

## Cursor Agents（Subagent 角色）

| Agent | 用途 |
|-------|------|
| `codebase-explorer` | 只读：定位代码、mock/real、调用链 |
| `architecture-planner` | 方案：边界、顺序、验收项（`/dev` 按验收项执行） |
| `admin-backend` | Java admin / Flyway / RBAC / Admin AI API |
| `admin-frontend` | admin-web UI / API 对接 / i18n |
| `portal-frontend` | agent-portal UI / AI 对话 / 模式切换 / 移动端 |
| `agent-services` | Python runtime / SSE / RAG / MCP·Skills·Todo |
| `integration-reviewer` | 变更审查：单文件、逻辑、功能、模块 |
| `area-reviewer` | 按域：长期缺陷审查，或功能完善盘点 |

## 后端权威文档

修改 `services/website-services/` 前阅读：

1. [`docs/website-services/CURRENT_STATE.md`](docs/website-services/CURRENT_STATE.md)
2. [`.cursor/rules/backend-structure.mdc`](.cursor/rules/backend-structure.mdc)（结构与命名以此为准；原《单模块文件结构与AI开发约束规则 V1》《后端包结构与命名规范 V1》已于 2026-10-29 移除，见 git 历史）

修改 `services/agent-services/` 前阅读：

1. [`docs/decisions/ADR-0004`](docs/decisions/ADR-0004-ai-must-fail-honestly-without-provider.md)、[`ADR-0005`](docs/decisions/ADR-0005-java-business-truth-python-ai-execution.md)
2. [`.cursor/rules/agent-services.mdc`](.cursor/rules/agent-services.mdc)（原《Agent 服务技术选型与架构设计 V1》已于 2026-10-29 移除，见 git 历史）

## 前端权威文档（admin-web）

修改 `apps/admin-web/` 前阅读：

1. [`docs/admin-web/CURRENT_STATE.md`](docs/admin-web/CURRENT_STATE.md)
2. [`docs/admin-web/DESIGN_SYSTEM.md`](docs/admin-web/DESIGN_SYSTEM.md)（视觉与组件规格正源；新增/修改页面或元素前必读，硬约束与自检清单见 [`.cursor/rules/admin-web-design.mdc`](.cursor/rules/admin-web-design.mdc)）

## Menu / 5E 现状

Menu 读写在现有 `AdminMenu*` 上。权限目录页不再作为入口；分配菜单走角色权限接口，服务端补上对应操作权限。落点见 `.cursor/rules/backend-structure.mdc` 的 Menu / 5E 节，现状以 `docs/website-services/CURRENT_STATE.md` 为准。
