# DEPRECATION_POLICY

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-15
```

## 文档

- 过时事实文档：顶部加 `Status: SUPERSEDED` + `Superseded by:`；历史归档目录已于 2026-10-29 整体移除，过时文档按 DOCUMENT_LIFECYCLE 处理或直接删除（git 历史保留）。  
- **不得**通过删除文档抹掉未解决问题。  
- **不得**改写历史 AUDIT / EXECUTION_REPORT 的 PASS/FAIL。  

## 代码

删除前必须搜索：imports、exports、dynamic import、routes、tests、docs、scripts、`.cursor` / AGENTS。  

无法证明无消费者 → **不删**，开 GitHub Issue。  

## 已知退役名（勿复活）

| 旧名 | 当前名 / 状态 |
|------|--------|
| Reservation `COMPLETED` | `DONE`（预约功能已整包移除，勿复活） |
| Appearance `heroStyle` | 曾改名为 `heroLayout`；**Appearance CMS 已于 2026-12-15（V79）整包移除**，勿复活 |
| Appearance `logoPlaceholder` | （v1 无此字段；模块已移除） |
| Content 区块类型 / `admin:content:*` | **已移除**（V79） |
| `operation/userApi` → `/site/users` | `rbacApi` 用户管理 |
| 统一 `USE_MOCK` 业务 API 模式 | 核心域 FORCE REAL |
| `site_template` / `agent.template_id` | 功能已下架（V30）；表与列仍在，**清理另案**（勿在未决策前 DROP） |
