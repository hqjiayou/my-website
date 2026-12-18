# admin-web ROUTING

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-19
```

- 路由配置在 `apps/admin-web/src/router/`（见该目录 README 与 `.cursor/rules/admin-web-router.mdc`）。
- 页面组件：`pages/**/**Page.tsx`（camelCase 文件名）。
- 受保护路由在 `permission/constants.ts`（精确 path）与 `permission/utils.ts`（`/agent/:id/**` 模式）登记实际 ACTION；守卫按 **allOf** 校验。
- **默认落点**按偏好：`index` 与 `/dashboard` 经 `LandingRedirect` 到 `/inbox`（需要你，默认）或 `/agent`（Agent 列表）；登录成功 / guest 已登录同走此落点。工作区是 `/agent/:agentId/*`。旧地址 `/apps/sites`、`/ai/proxy-services`、`/agent/api` 等会跳到现行页；旧 `/ai/prompts` 重定向到 Prompt 单入口 `/ai/prompt-templates?tab=agent-prompt` 并保留原 query/hash。域名路径 `/domain` 回到设置；旧 `/agent/:id/access` redirect 到 Settings（Access 为嵌入只读块，进页仍走 Workspace `admin:agent:list`，块内读模型需 `admin:ai-model:read`）。
- 侧栏 MENU 分组见 Flyway V76（智能体／平台／观测／系统）；Prompt 只保留 `/ai/prompt-templates` 单入口（内含模板 / Agent Prompt 分頁），`/ai/conversations` 不挂侧栏、路由仍可达。Playground 为 Agent 工作区宽面页签 `?view=playground`（旧 `/agent/:id/agent/debug`、`/preview` 重定向至此），探针为其内子页签 `?view=playground&panel=probe`，不另设路由；Runs 失败深链 `/agent/:id/agent/runs?id=&view=trace&messageId=` 高亮并滚动到失败轮次。
- **菜单隐藏 ≠ 授权**：侧栏来自 `auth/me.menus`；直链进页由 `PermissionGuard` + 后端 `@PreAuthorize` 共同约束。
- 已下线占位旧址 `/config/params`、`/analytics`、`/system`、`/developer` 统一渲染说明页（已下线原因 + 现行去向 + 返回入口），**仅登录可进**（无业务数据、无对应 ACTION），不裸 404。

## 权限矩阵（FE-10）

权威实现：`apps/admin-web/src/router/permission/`。后端 ACTION 以 Flyway 种子与 Controller `@PreAuthorize` 为准；前端不发明新 code。

| 路由 | 进页 ACTION（allOf） | 备注 |
|------|----------------------|------|
| `/` · `/dashboard` | （无进页 ACTION） | `LandingRedirect` → `/inbox`（默认）或 `/agent`（偏好） |
| `/inbox` | `admin:agent:list` | 值班台 master-detail；聚合按权限过滤（Agent 事实 `admin:agent:list`、失败运行 `admin:ai-conversation:list`、经验/评测 `admin:ai-model:read`），处置/审计写入 `admin:agent:update`；无权限落点分流到有权限既有首页 |
| `/system/users` | `admin:user:list` | |
| `/system/roles` | `admin:role:list` | |
| `/system/menus` | `admin:menu:list` | |
| `/agent` | `admin:agent:list` | |
| `/agent/create` | `admin:agent:create` | 与后端 `@PreAuthorize` / `PERMISSION_CODES.agentCreate` 一致 |
| `/operation/files` | `admin:media:list` | |
| `/ai/settings` | `admin:ai-model:read` | |
| `/ai/usage` | `admin:ai-model:read` | |
| `/ai/model-entries` · `/ai/mcp-servers` · `/ai/skills` · `/ai/harness-lab` | `admin:ai-model:read` | |
| `/ai/prompt-templates`（含 `?tab=agent-prompt`） | `admin:ai-prompt:read` | Prompt 单入口 |
| `/ai/prompts` | `admin:ai-prompt:read` | 旧址重定向 → `/ai/prompt-templates?tab=agent-prompt`，保留 query/hash |
| `/ai/knowledge-bases` | `admin:ai-kb:list` | |
| `/ai/conversations` | `admin:ai-conversation:list` | |
| `/agent/:id` 概览 / 设置 等 | `admin:agent:list` | Workspace 壳；Settings 含嵌入 Access；旧 `/theme` `/contents` redirect → settings（CMS 已下线） |
| `/agent/:id/agent/config/models` | `admin:agent:list` + `admin:ai-model:read` | |
| `/agent/:id/agent/config/prompt`（含旧 `/prompt`） | `admin:agent:list` + `admin:ai-prompt:read` | |
| `/agent/:id/agent/config/knowledge`（含旧 `/knowledge`） | `admin:agent:list` + `admin:ai-kb:list` | |
| `/agent/:id/agent/config/tools`（含旧 `/runtime`） | `admin:agent:list` + `admin:ai-prompt:read` | Preview MCP |
| `/agent/:id/agent/debug`（含旧 `/preview`） | `admin:agent:list` + `admin:ai-prompt:read` | 重定向 → `/agent/:id/agent?view=playground`；探针子页签加 `&panel=probe` | |
| `/agent/:id/agent/runs`（含旧 `/conversations`） | `admin:agent:list` + `admin:ai-conversation:list` | |
| `/agent/:id/files` | `admin:agent:list` + `admin:media:list` | |
| `/config/params` · `/analytics` · `/system` · `/developer` | **仅登录** | 已下线说明页；`LOGIN_ONLY_RETIRED_ROUTES` |

回归：`pnpm test:route-permissions`。手工核对见 [`TESTING.md`](./TESTING.md) FE-10 清单。Query Key 隔离见 [`STATE_AND_QUERY.md`](./STATE_AND_QUERY.md)。
