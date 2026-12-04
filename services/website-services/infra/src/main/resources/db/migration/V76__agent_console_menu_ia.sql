-- =============================================================================
-- website-services | Flyway V76 | Agent Console 侧栏 IA
-- 目标分组（顶级）：智能体／平台／观测／系统。
-- 纠正本地菜单管理把平台叶子全挂到「工具／Agent」下的漂移；不新增 ACTION。
-- 双入口（prompts／conversations／operation／style／dashboard 等）若存在 MENU 则软删。
-- =============================================================================

-- ---------------------------------------------------------------------------
-- §1 分组父节点：恢复／校正 apps（智能体）／新建 platform／恢复 stats（观测）
-- ---------------------------------------------------------------------------
UPDATE admin_permission
SET deleted = FALSE,
    permission_name = '智能体',
    parent_id = NULL,
    sort_order = 10,
    route_path = NULL,
    icon = 'layers',
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:apps';

INSERT INTO admin_permission (
    permission_code, permission_name, resource_type, resource_key, status,
    parent_id, sort_order, route_path, icon, deleted, version)
SELECT 'admin:menu:platform', '平台', 'MENU', 'platform', 'ACTIVE',
       NULL, 20, NULL::VARCHAR, 'blocks', FALSE, 0
WHERE NOT EXISTS (
    SELECT 1 FROM admin_permission p
    WHERE p.permission_code = 'admin:menu:platform'
);

UPDATE admin_permission
SET deleted = FALSE,
    permission_name = '平台',
    parent_id = NULL,
    sort_order = 20,
    route_path = NULL,
    icon = 'blocks',
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:platform';

UPDATE admin_permission
SET deleted = FALSE,
    permission_name = '观测',
    parent_id = NULL,
    sort_order = 30,
    route_path = NULL,
    icon = 'chart',
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:stats';

UPDATE admin_permission
SET permission_name = '系统',
    parent_id = NULL,
    sort_order = 40,
    route_path = NULL,
    icon = 'setting',
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:system'
  AND deleted = FALSE;

-- ---------------------------------------------------------------------------
-- §2 分组绑 admin 角色：先复活软删绑定（避开唯一约束），再补缺
-- ---------------------------------------------------------------------------
UPDATE admin_role_permission rp
SET deleted = FALSE,
    updated_at = clock_timestamp()
WHERE rp.deleted = TRUE
  AND rp.admin_permission_id IN (
        SELECT id FROM admin_permission
        WHERE permission_code IN ('admin:menu:apps', 'admin:menu:platform', 'admin:menu:stats')
    )
  AND rp.admin_role_id IN (
        SELECT id FROM admin_role WHERE role_code = 'admin' AND deleted = FALSE
    )
  AND NOT EXISTS (
        SELECT 1 FROM admin_role_permission live
        WHERE live.admin_role_id = rp.admin_role_id
          AND live.admin_permission_id = rp.admin_permission_id
          AND live.deleted = FALSE
          AND live.id <> rp.id
  );

INSERT INTO admin_role_permission (admin_role_id, admin_permission_id, deleted, version)
SELECT r.id, p.id, FALSE, 0
FROM admin_role r
CROSS JOIN admin_permission p
WHERE r.role_code = 'admin'
  AND r.deleted = FALSE
  AND p.deleted = FALSE
  AND p.status = 'ACTIVE'
  AND p.permission_code IN ('admin:menu:apps', 'admin:menu:platform', 'admin:menu:stats')
  AND NOT EXISTS (
      SELECT 1 FROM admin_role_permission rp
      WHERE rp.admin_role_id = r.id
        AND rp.admin_permission_id = p.id
        AND rp.deleted = FALSE
  );

-- ---------------------------------------------------------------------------
-- §3 智能体组：仅保留列表叶子
-- ---------------------------------------------------------------------------
UPDATE admin_permission
SET permission_name = '智能体',
    parent_id = (
        SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:apps' AND deleted = FALSE
    ),
    sort_order = 10,
    route_path = '/agent',
    icon = 'layers',
    deleted = FALSE,
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:apps.sites';

-- ---------------------------------------------------------------------------
-- §4 平台组叶子：模型／知识／模板／MCP／Skills／运行设置
-- ---------------------------------------------------------------------------
UPDATE admin_permission
SET permission_name = '模型 API',
    parent_id = (
        SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:platform' AND deleted = FALSE
    ),
    sort_order = 10,
    route_path = '/ai/model-entries',
    icon = 'plug',
    deleted = FALSE,
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:ai.modelentries';

INSERT INTO admin_permission (
    permission_code, permission_name, resource_type, resource_key, status,
    parent_id, sort_order, route_path, icon, deleted, version)
SELECT 'admin:menu:ai.knowledgebases', '知识空间', 'MENU', 'ai.knowledgebases', 'ACTIVE',
       (SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:platform' AND deleted = FALSE),
       20, '/ai/knowledge-bases', 'book-open', FALSE, 0
WHERE NOT EXISTS (
    SELECT 1 FROM admin_permission p
    WHERE p.permission_code = 'admin:menu:ai.knowledgebases'
);

UPDATE admin_permission
SET permission_name = '知识空间',
    parent_id = (
        SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:platform' AND deleted = FALSE
    ),
    sort_order = 20,
    route_path = '/ai/knowledge-bases',
    icon = 'book-open',
    deleted = FALSE,
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:ai.knowledgebases';

UPDATE admin_permission
SET permission_name = 'Prompt 模板',
    parent_id = (
        SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:platform' AND deleted = FALSE
    ),
    sort_order = 30,
    route_path = '/ai/prompt-templates',
    icon = 'file-text',
    deleted = FALSE,
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:ai.prompttemplates';

UPDATE admin_permission
SET permission_name = 'MCP',
    parent_id = (
        SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:platform' AND deleted = FALSE
    ),
    sort_order = 40,
    route_path = '/ai/mcp-servers',
    icon = 'server',
    deleted = FALSE,
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:ai.mcpservers';

UPDATE admin_permission
SET permission_name = 'Skills',
    parent_id = (
        SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:platform' AND deleted = FALSE
    ),
    sort_order = 50,
    route_path = '/ai/skills',
    icon = 'sliders',
    deleted = FALSE,
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:ai.skills';

INSERT INTO admin_permission (
    permission_code, permission_name, resource_type, resource_key, status,
    parent_id, sort_order, route_path, icon, deleted, version)
SELECT 'admin:menu:ai.settings', '运行设置', 'MENU', 'ai.settings', 'ACTIVE',
       (SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:platform' AND deleted = FALSE),
       60, '/ai/settings', 'settings', FALSE, 0
WHERE NOT EXISTS (
    SELECT 1 FROM admin_permission p
    WHERE p.permission_code = 'admin:menu:ai.settings'
);

UPDATE admin_permission
SET permission_name = '运行设置',
    parent_id = (
        SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:platform' AND deleted = FALSE
    ),
    sort_order = 60,
    route_path = '/ai/settings',
    icon = 'settings',
    deleted = FALSE,
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:ai.settings';

INSERT INTO admin_role_permission (admin_role_id, admin_permission_id, deleted, version)
SELECT r.id, p.id, FALSE, 0
FROM admin_role r
CROSS JOIN admin_permission p
WHERE r.role_code = 'admin'
  AND r.deleted = FALSE
  AND p.deleted = FALSE
  AND p.status = 'ACTIVE'
  AND p.permission_code IN ('admin:menu:ai.knowledgebases', 'admin:menu:ai.settings')
  AND NOT EXISTS (
      SELECT 1 FROM admin_role_permission rp
      WHERE rp.admin_role_id = r.id
        AND rp.admin_permission_id = p.id
        AND rp.deleted = FALSE
  );

-- ---------------------------------------------------------------------------
-- §5 观测组：用量／实验与评测
-- ---------------------------------------------------------------------------
UPDATE admin_permission
SET permission_name = 'AI 用量',
    parent_id = (
        SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:stats' AND deleted = FALSE
    ),
    sort_order = 10,
    route_path = '/ai/usage',
    icon = 'chart',
    deleted = FALSE,
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:ai.usage';

UPDATE admin_permission
SET permission_name = '实验与评测',
    parent_id = (
        SELECT id FROM admin_permission
        WHERE permission_code = 'admin:menu:stats' AND deleted = FALSE
    ),
    sort_order = 20,
    route_path = '/ai/harness-lab',
    icon = 'file-text',
    deleted = FALSE,
    status = 'ACTIVE',
    updated_at = clock_timestamp()
WHERE permission_code = 'admin:menu:ai.harnessLab';

-- ---------------------------------------------------------------------------
-- §6 退役：旧「工具／Agent」空壳、旧「模型」空壳、双入口 MENU
-- ---------------------------------------------------------------------------
UPDATE admin_role_permission
SET deleted = TRUE
WHERE deleted = FALSE
  AND admin_permission_id IN (
        SELECT id
        FROM admin_permission
        WHERE permission_code IN (
            'admin:menu:tools',
            'admin:menu:model'
        )
           OR route_path IN (
            '/ai/prompts',
            '/ai/conversations',
            '/operation/contents',
            '/operation/files',
            '/apps/style',
            '/dashboard',
            '/analytics',
            '/config/params',
            '/system',
            '/developer'
        )
    );

UPDATE admin_permission
SET deleted = TRUE,
    updated_at = clock_timestamp()
WHERE deleted = FALSE
  AND (
        permission_code IN ('admin:menu:tools', 'admin:menu:model')
        OR route_path IN (
            '/ai/prompts',
            '/ai/conversations',
            '/operation/contents',
            '/operation/files',
            '/apps/style',
            '/dashboard',
            '/analytics',
            '/config/params',
            '/system',
            '/developer'
        )
  );

-- ---------------------------------------------------------------------------
-- §7 兜底：在册 ACTIVE MENU 无 icon 时补 menu
-- ---------------------------------------------------------------------------
UPDATE admin_permission
SET icon = 'menu',
    updated_at = clock_timestamp()
WHERE resource_type = 'MENU'
  AND deleted = FALSE
  AND (icon IS NULL OR btrim(icon) = '');
