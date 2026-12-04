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
| 本文 / CURRENT_STATE / 契约 | 项目事实与全局约束 |
| `.cursor/rules/` | 模块级、文件级开发规范 |
| `.cursor/skills/` | 工作流入口（`/dev` 等），定义怎么完成任务 |
| [`.agents/skills/`](.agents/skills/) | **按需**专业能力（UI / React / API / 安全 / 语言 / 调试）；清单见 [`.agents/SKILLS_MANIFEST.md`](.agents/SKILLS_MANIFEST.md) |
| MCP / CLI | 外部工具与实际操作（浏览器用 Cursor IDE Browser MCP） |
| `.cursor/agents/` | 专项任务执行 |
| Harness / ORCA | 评测、反馈与多 Agent 调度 |

Skills 只补充能力，不重新定义本仓开发流程。UI：已有页复用 `docs/admin-web/DESIGN_SYSTEM.md` 与组件；新产品可用 `ui-ux-pro-max` 定方向，`impeccable` 做视觉审查（**不**另跑 init）。浏览器自动化用 Cursor IDE Browser MCP，不假定其替代 Figma MCP。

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
