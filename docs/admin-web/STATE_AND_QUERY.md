# admin-web STATE_AND_QUERY

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-01
```

- **Server state**：TanStack Query。约定集中在 `apps/admin-web/src/utils/http/queryKeys.ts`（逐步引用；未迁完的字面量须仍遵守同一 scope）。  
- **Client state**：Zustand（auth、preferences、layout）。  
- 偏好：theme / font / density / language / sidebar → `config/preferences` + store；**后端持久化未实现**。  
- 写成功后 `invalidateQueries` 对应列表 key（如 `queryKeys.sites.root` / `['sites']`）。

## Query Key 隔离（FE-10，配合 FE-02）

| 维度 | 做法 | 不做 |
|------|------|------|
| **用户 / 账号** | 身份终止时 `SessionBridge` 全量 `cancelQueries` + `clear`（`querySessionIsolation`） | 不在各 key 嵌 `adminUserId`；不另造第二套按前缀清缓存 |
| **Agent** | Agent 作用域：`['sites', agentId, ...]`；外观：`['appearances', agentId]` | 不把 Agent A 的 AI/媒体/内容缓存在无 id 的全局 key |
| **平台目录** | `['ai', ...]`（模型入口、知识空间目录、模板、用量等） | 不与某个 agentId 混写 |

知识空间目录已统一为 `queryKeys.ai.knowledgeBases`（`['ai', 'knowledge-bases']`）等，废弃旧扁平键 `ai-knowledge-bases-all`。

回归：`pnpm test:query-session`（FE-02）+ `pnpm test:route-permissions`（含 key 约定断言）。
