# Content / Appearance（已移除）

```yaml
artifact_type: SPEC
status: SUPERSEDED
last_verified: 2026-12-15
```

CMS Content（`site_content`）与 Appearance（`site_appearance`）已于 **2026-12-15** 下线（决策见 GitHub Issue #294；迁移 `V79__retire_cms_content_and_appearance.sql`）。

- Admin API `/contents`、`/appearance` 删除
- Python 工具 `list_site_contents` 删除
- 权限 `admin:content:*` 软删
- 表 `site_content`、`site_appearance` DROP
- **Media / Files 保留**（`media_file`、`admin:media:*`）
- `site_template` / `agent.template_id` 仍另案（V30 功能下架）

历史实现细节见 git 历史。
