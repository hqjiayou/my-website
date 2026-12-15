# 数据字典（Data Dictionary）

```yaml
artifact_type: CONTRACT
status: CURRENT
last_verified: 2026-12-15
```

**仓库权威路径（相对仓库根目录）**：`docs/website-services/数据字典/`。

（历史链接常写 `docs/数据字典/`——该路径现为跳转 stub，正文只在本目录维护。）

本目录是**部分覆盖**的表级数据手册：只有下表「已写入手册的表」这 8 张表（3 篇文档）已逐条对照 Flyway **V1–V80** 校对到 2026-12-15；`services/website-services/infra/src/main/resources/db/migration/` 里其余现存表**没有手册**，见下文「未覆盖的表」。**不要把这三篇当成全库字典。** 与 Flyway 冲突时以 Flyway（最终 schema）为准。

原配套《数据库模型设计 V1》已于 2026-10-29 随 `设计文档/` 整体移除，见 git 历史。

> **改名提示（V33）**：`site` 域整体改名为 `agent`。`平台与站点数据字典.md`、`Site用户数据字典.md` 的**文件名沿用历史名**，正文写的是改名后的表名（`agent`、`agent_user`、`agent_user_profile`），并在旧名处标注原名。

## 归档约定（长期）

| 类别 | 权威路径 |
| --- | --- |
| website-services **设计正文** | `docs/website-services/` 根层各域摘要（`设计文档/` 已于 2026-10-29 移除，见 git 历史） |
| 数据库数据字典（按业务域拆分） | **`docs/website-services/数据字典/`**（本目录） |
| 全栈当前完成度 | **`docs/overview/CURRENT_STATE.md`** |

**禁止**在 `services/website-services/docs/` 维护权威正文（该路径仅保留跳转说明）。凡新增表、变更字段、索引、唯一约束、外键或新增 Flyway migration，**必须同步更新**本目录对应条目（已覆盖的 8 张表）；新增表是否补手册，在同一变更里决定并更新下面的「未覆盖的表」清单。

## 文档索引

已写入手册的表（结构对照到 V78；触发器/注释名对照到 V80）：

| 文档 | 覆盖表 | 说明 |
| --- | --- | --- |
| [平台与站点数据字典](./平台与站点数据字典.md) | `agent`（原 `site`，V33 改名） | 含 V8/V65/V69/V70/V72/V78 对该表的增删列；V80 刷新注释/触发器名 |
| [Admin 认证授权数据字典](./Admin认证授权数据字典.md) | `admin_user`、`admin_role`、`admin_permission`、`admin_user_role`、`admin_role_permission` | 表结构自 V3 后无变化；另摘要了权限/菜单数据迁移 |
| [Site 用户数据字典](./Site用户数据字典.md) | `agent_user`（原 `site_user`）、`agent_user_profile`（原 `site_user_profile`） | V1 建、V33 改名；V80 触发器改名 `tr_agent_user_*` |

## 未覆盖的表（没有手册，以 Flyway 为准）

以下是按 **V1–V80 迁移最终状态**核对后、仍然存在且本目录没有手册的表。**V79** 已 `DROP TABLE`：`site_content`、`site_appearance`（权限 `admin:content:*` 软删）；勿再把这两张表写成现存。V30「通用化全清」只是**软删**模板/预约的数据与权限，`site_template`、`site_reservation` 等表仍在。

**CMS / 历史表（V33 未改名，仍叫 `site_*`；列 `site_id` 同样未改名）**

| 表 | 迁移 | 备注 |
| --- | --- | --- |
| `site_template` | V7 | V30 软删了 6 条行业种子模板；表仍在；是否 DROP 另案 |
| `site_reservation` | V14（V22 加幂等键） | V30 软删其权限；表仍在 |

**媒体**

| 表 | 迁移 | 备注 |
| --- | --- | --- |
| `media_file` | V9（V13 加 `object_purged_at`，V59 加 `scope`） | 列 `site_id` 未改名 |
| `media_reference` | V59 | — |

**Agent AI 会话与用户记忆**

| 表 | 迁移 | 备注 |
| --- | --- | --- |
| `agent_ai_conversation` | V16 建为 `site_ai_conversation`；V20、V21、V55 加列；V33 改名 | — |
| `agent_ai_message` | V16 建为 `site_ai_message`；V21、V25 加列；V33 改名 | — |
| `agent_ai_conversation_share` | V32 建为 `site_ai_conversation_share`；V33 改名 | — |
| `agent_user_memory` | V26 建为 `site_user_memory`；V33 改名 | — |

**Agent AI 配置与资产**

| 表 | 迁移 | 备注 |
| --- | --- | --- |
| `agent_ai_prompt_profile` | V16 建为 `site_ai_prompt_profile`；V33 改名 | V70 起运行时停读，表保留备查 |
| `agent_ai_config_preset` | V60 | V70 起停读停写，表保留备查（V72 已删 `agent` 上的引用列） |
| `agent_ai_chain_preset` | V63 | 现为「链模板库」（套用即拷贝） |
| `agent_prompt_template` | V70 | Prompt 模板资产 |
| `agent_ai_mcp_selection` | V53 | — |
| `agent_ai_published_revision` | V78 | append-only，触发器拒绝 UPDATE/DELETE |
| `agent_runtime_config` | V47（V52 加 `mcp_servers_json`） | 运行配置单行表 |
| `agent_experience_lesson` | V50 | — |

**Agent AI 模型入口与网关**

| 表 | 迁移 | 备注 |
| --- | --- | --- |
| `agent_model_entry` | V23 建为 `ai_model_entry`；V24、V35、V36、V62、V68、V75 改列；V33 改名 | `agent_id` 自 V62 起退役但列仍在 |
| `agent_model_channel` | V75 | — |
| `gateway_access_key` | V36 | — |
| `agent_ai_usage` | V45（V51 加来源约束） | — |

**Agent AI 知识库与嵌入**

| 表 | 迁移 | 备注 |
| --- | --- | --- |
| `agent_ai_knowledge_document` | V18 建为 `site_ai_knowledge_document`；V27、V28、V29、V42–V44 改列；V33 改名；V57 `agent_id` 可空；V64 删 `agent_id` | — |
| `agent_ai_knowledge_base` | V29 建为 `site_ai_knowledge_base`；V31 加 `deleted_at`；V33 改名；V57 `agent_id`→`created_by_agent_id` | — |
| `agent_ai_knowledge_base_subscription` | V29 建为 `site_ai_knowledge_base_link`；V33 改名为 `agent_ai_knowledge_base_link`；V57 再改名 | — |
| `agent_ai_knowledge_retrieval_sync_issue` | V56（V58 换 `base_id` 键） | — |
| `agent_embedding_class` | V48（V61 加 `base_id`、删 `agent_id`） | — |
| `agent_embedding_class_materialization` | V49 | — |

迁移里另有函数 `fn_touch_updated_at()`（V1）与 `fn_reject_agent_ai_published_revision_mutation()`（V78），不是表。

> 上表的表名按「迁移文件里的 `CREATE TABLE` + 之后的 `RENAME`」逐条推出；**2026-12-15** 已对 `my_website_dev` 抽检 agent / agent_user* 对象名，与迁移推导一致。

## 对应 Migration（代码路径）

DDL 在 `services/website-services/infra/src/main/resources/db/migration/`，当前最新 **V80**（`V80__refresh_agent_comments_and_triggers.sql`；此前 V79 移除 CMS Content/Appearance）。

**实库核对（2026-12-15）**：对本机 `my_website_dev` 执行 Flyway migrate 至 v80；已确认 `agent` 索引/约束名、`agent_user*` 索引/FK 名与下文推导名一致；`site_content`/`site_appearance` 已 DROP；`admin:content:*` 均为 `deleted=true`；agent* 表 COMMENT/`tr_agent_*` 触发器已刷新。

表、函数 `fn_touch_updated_at` 及关键列在 V1 脚本末尾有 `COMMENT ON`；V33 改名后旧文字曾残留，**V80** 已按 Agent 语义覆盖 `agent` / `agent_user*` 及相关 AI 表注释，并重命名 agent* 表上的 `tr_site_*` 触发器。未改名的 CMS 残留表（如 `site_template`）仍用原注释/触发器名。

Flyway 执行策略见 [`services/website-services/README.md`](../../../services/website-services/README.md)。

## 维护流程（强制）

凡发生以下任一情况，须在同一变更交付内更新本字典（针对已覆盖的 8 张表），并核对上面「未覆盖的表」清单是否需要增删：

- 新增表、删除表或更名表
- 新增 / 修改 / 删除字段（类型、非空、默认值）
- 新增或调整索引、唯一约束（含 partial unique）
- 新增或调整外键或关联语义
- 新增 Flyway migration 版本（同步更新本页「最新 V*」与 `last_verified`）

推荐顺序：**编写或审查 migration SQL → 更新本目录（数据字典）**。
