-- =============================================================================
-- website-services | Flyway V79 | 移除 CMS Content + Appearance（2026-12-15 拍板）
-- 公开站已移除；Content / Appearance 不再作为产品能力。Media / Files 保留。
-- site_template / agent.template_id 另案（V30 已功能下架，本迁移不 DROP）。
-- =============================================================================

-- §1 撤回 admin:content:* 角色授权
UPDATE admin_role_permission
SET deleted = TRUE
WHERE deleted = FALSE
  AND admin_permission_id IN (
        SELECT id FROM admin_permission
        WHERE permission_code LIKE 'admin:content:%'
    );

-- §2 软删 admin:content:* 权限本体（含可能残留的 content 菜单码）
UPDATE admin_permission
SET deleted = TRUE
WHERE deleted = FALSE
  AND (
        permission_code LIKE 'admin:content:%'
        OR permission_code = 'admin:menu:operation.contents'
        OR permission_code = 'admin:menu:apps.style'
    );

-- §3 DROP 表（先 content：含 cover_media_id → media_file FK；再 appearance）
DROP TABLE IF EXISTS site_content;
DROP TABLE IF EXISTS site_appearance;
