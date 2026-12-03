-- =============================================================================
-- website-services | Flyway V74 | 实验与评测菜单（Issue #276 UoW-3）
-- 工具组新增「实验与评测」只读页菜单（route /ai/harness-lab，icon 用前端
-- ICON_MAP 已登记的 file-text，见 apps/admin-web/src/utils/menu.ts；统计组
-- 组节点已用 chart，故叶节点不用 chart 以免同树重名）。页面展示
-- agent-services 离线评测管线落在本地 evals/reports 的报告（评测/运行/
-- 实验/rescore），数据经 Java 代理 Python 内部端点只读透传，无数据表
-- 变更；写法仿 V71（菜单插入＋admin 角色绑定，均带 NOT EXISTS 幂等守卫）。
-- 工具组内排序：MCP 10、Prompt 模板 20、Skills 货架 40、实验与评测 50。
-- =============================================================================

INSERT INTO admin_permission (
    permission_code, permission_name, resource_type, resource_key, status,
    parent_id, sort_order, route_path, icon, deleted, version)
SELECT 'admin:menu:ai.harnessLab', '实验与评测', 'MENU', 'ai.harnessLab', 'ACTIVE',
       (SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:tools' AND deleted = FALSE),
       50, '/ai/harness-lab', 'file-text', FALSE, 0
WHERE NOT EXISTS (
    SELECT 1 FROM admin_permission p
    WHERE p.permission_code = 'admin:menu:ai.harnessLab' AND p.deleted = FALSE
);

INSERT INTO admin_role_permission (admin_role_id, admin_permission_id, deleted, version)
SELECT r.id, p.id, FALSE, 0
FROM admin_role r
CROSS JOIN admin_permission p
WHERE r.role_code = 'admin'
  AND r.deleted = FALSE
  AND p.deleted = FALSE
  AND p.status = 'ACTIVE'
  AND p.permission_code = 'admin:menu:ai.harnessLab'
  AND NOT EXISTS (
      SELECT 1 FROM admin_role_permission rp
      WHERE rp.admin_role_id = r.id
        AND rp.admin_permission_id = p.id
        AND rp.deleted = FALSE
  );
