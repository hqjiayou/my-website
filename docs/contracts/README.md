# contracts

```yaml
artifact_type: REFERENCE
status: CURRENT
last_verified: 2026-10-10
```

前后端必须共同遵守的契约。细节以 Controller / DTO / Flyway / admin-web `api/*` 为准；本文浓缩易漂移点。

| 文档 | 内容 |
|------|------|
| [`AUTH_CONTRACT.md`](./AUTH_CONTRACT.md) | Admin/Site 认证、JWT、Cookie |
| [`ADMIN_API_CONTRACT.md`](./ADMIN_API_CONTRACT.md) | 后台资源路径摘要 |
| [`AGENT_API_CONTRACT.md`](./AGENT_API_CONTRACT.md) | 前台 API / Site Auth |
| [`AGENT_TRACE_CONTRACT.md`](./AGENT_TRACE_CONTRACT.md) | 单轮 DONE.trace / Span（schemaVersion=1；Java Preview 已落 `agent_meta.trace`；UI 画树未做） |
| [`STATUS_ENUMS.md`](./STATUS_ENUMS.md) | 状态枚举（Reservation 段已标注下架，仅作历史） |
| [`ERROR_CONTRACT.md`](./ERROR_CONTRACT.md) | ApiResponse / 错误码 |
| [`PAGINATION_CONTRACT.md`](./PAGINATION_CONTRACT.md) | PageResult |
