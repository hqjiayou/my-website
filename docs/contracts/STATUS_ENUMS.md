# STATUS_ENUMS

```yaml
artifact_type: CONTRACT
status: CURRENT
last_verified: 2026-12-15
source_of_truth: Flyway + *Constants.java + apps/admin-web/src/types/*
```

## Reservation（已下架）

2026-10-27 起预约功能下架（Flyway V30）：`NEW` | `CONFIRMED` | `DONE` | `CANCELLED` 仅存于历史数据，代码与 API 已移除。

## Appearance config v1 keys

**已移除**（2026-12-15，V79）。原闭集键不再作为产品契约。

## Agent（原 Site，V33 改名；表 `agent`）

状态：`ACTIVE` | `DISABLED`（`AdminAgentConstants.STATUS_*`）。库没有 CHECK。

类型 `agent kind`（#213）：`SITE`（历史命名保留；Content/Appearance CMS 已于 2026-12-15 移除）| `AI_ONLY`（纯 AI 型）（`AdminAgentConstants.ALLOWED_AGENT_KINDS`，经 `PUT /api/admin/agents/{id}/kind` 修改）。

`agentCode`：`AGENT_CODE_PATTERN`（小写字母开头，后续小写字母/数字/`_`/`-`，总长 2–64）。

用途标签（2026-10-26 起取代旧行业闭集）：自由标签，校验为 `AdminAgentConstants.AGENT_TAG_PATTERN`（1–32 字符、字母/数字开头，可含字母、数字、`_`、`-`、空格；前端对应常量仍名 `SITE_TAG_PATTERN`）；预设 `PERSONAL` | `PORTFOLIO` | `BLOG` | `KNOWLEDGE` | `TOOL` | `OTHER`，亦可自订。旧行业值仍可作自由标签存续（仅历史数据）；行业模板目录已于 2026-10-27 下架（V30 软删种子模板与模板权限）。

## Template（已下架）

模板模块已于 2026-10-27 下架：种子模板软删、`/templates` API 与后台页面移除。`agent.template_id` 列（原 `site.template_id`，V8 加、V33 随表改名，至今未 DROP）与实体字段 `templateId`（`AdminAgentEntity`、`AgentEntity`）仍存在，但 admin / agent 的 service 与 DTO 均不再读写它，存量值只是历史数据；该列与 `site_template` 表是否清理尚未决策。

## Content（已移除）

**已移除**（2026-12-15，V79）。原类型闭集 `hero` | `service` | `case` | `faq` | `news` | `about` | `cta` 与状态 `DRAFT` | `PUBLISHED` | `HIDDEN` 不再作为产品契约。

## Media

`UPLOADING` | `READY` | `FAILED`。

## Admin user status

`ACTIVE` | `DISABLED`（`AdminUserConstants`）。
