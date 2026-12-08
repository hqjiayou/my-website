# admin-web ROUTING

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-08
```

- 路由配置在 `apps/admin-web/src/router/`（见该目录 README 与 `.cursor/rules/admin-web-router.mdc`）。  
- 页面组件：`pages/**/**Page.tsx`（camelCase 文件名）。  
- 受保护路由在 `permission/constants.ts`（精确 path）与 `permission/utils.ts`（`/agent/:id/**` 模式）登记实际 ACTION；守卫按 **allOf** 校验。  
- **默认首页**是 `/agent`（`index`、登录成功、guest 已登录、403／404 回链均指向此）；`/dashboard` 绝对重定向到 `/agent`。工作区是 `/agent/:agentId/*`。旧地址 `/apps/sites`、`/ai/proxy-services`、`/agent/api` 等会跳到现行页。域名路径 `/domain` 回到设置；旧 `/agent/:id/access` redirect 到 Settings（Access 为嵌入只读块，进页仍走 Workspace `admin:agent:list`，块内读模型需 `admin:ai-model:read`）。  
- 侧栏 MENU 分组见 Flyway V76（智能体／平台／观测／系统）；`/ai/prompts`、`/ai/conversations` 等双入口不挂侧栏，路由仍可达。  
- **菜单隐藏 ≠ 授权**：侧栏来自 `auth/me.menus`；直链进页由 `PermissionGuard` + 后端 `@PreAuthorize` 共同约束。  
- 占位（`EmptyModulePage`）：参数配置、分析、系统设置、开发者——**有意仅登录可进**（无对应 ACTION），见下表「仅登录」。

## 权限矩阵（FE-10）

权威实现：`apps/admin-web/src/router/permission/`。后端 ACTION 以 Flyway 种子与 Controller `@PreAuthorize` 为准；前端不发明新 code。

| 路由 | 进页 ACTION（allOf） | 备注 |
|------|----------------------|------|
| `/dashboard` | （无进页 ACTION） | 仅 Navigate → `/agent` |
| `/system/users` | `admin:user:list` | |
| `/system/roles` | `admin:role:list` | |
| `/system/menus` | `admin:menu:list` | |
| `/agent` | `admin:agent:list` | |
| `/agent/create` | `admin:agent:create` | 与后端 `@PreAuthorize` / `PERMISSION_CODES.agentCreate` 一致 |
| `/apps/style` | `admin:agent:list` | Appearance API 同码 |
| `/operation/contents` | `admin:content:list` | |
| `/operation/files` | `admin:media:list` | |
| `/ai/settings` | `admin:ai-model:read` | |
| `/ai/usage` | `admin:ai-model:read` | |
| `/ai/model-entries` · `/ai/mcp-servers` · `/ai/skills` · `/ai/harness-lab` | `admin:ai-model:read` | |
| `/ai/prompts` · `/ai/prompt-templates` | `admin:ai-prompt:read` | |
| `/ai/knowledge-bases` | `admin:ai-kb:list` | |
| `/ai/conversations` | `admin:ai-conversation:list` | |
| `/agent/:id` 概览 / 设置 / 主题 等 | `admin:agent:list` | Workspace 壳；Settings 含嵌入 Access |
| `/agent/:id/agent/config/models` | `admin:agent:list` + `admin:ai-model:read` | |
| `/agent/:id/agent/config/prompt`（含旧 `/prompt`） | `admin:agent:list` + `admin:ai-prompt:read` | |
| `/agent/:id/agent/config/knowledge`（含旧 `/knowledge`） | `admin:agent:list` + `admin:ai-kb:list` | |
| `/agent/:id/agent/config/tools`（含旧 `/runtime`） | `admin:agent:list` + `admin:ai-prompt:read` | Preview MCP |
| `/agent/:id/agent/debug`（含旧 `/preview`） | `admin:agent:list` + `admin:ai-prompt:read` | |
| `/agent/:id/agent/runs`（含旧 `/conversations`） | `admin:agent:list` + `admin:ai-conversation:list` | |
| `/agent/:id/files` | `admin:agent:list` + `admin:media:list` | |
| `/agent/:id/contents` | `admin:agent:list` + `admin:content:list` | |
| `/config/params` · `/analytics` · `/system` · `/developer` | **仅登录** | 占位；`LOGIN_ONLY_PLACEHOLDER_ROUTES` |

回归：`pnpm test:route-permissions`。手工核对见 [`TESTING.md`](./TESTING.md) FE-10 清单。Query Key 隔离见 [`STATE_AND_QUERY.md`](./STATE_AND_QUERY.md)。
