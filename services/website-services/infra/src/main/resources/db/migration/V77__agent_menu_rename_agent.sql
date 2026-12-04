-- =============================================================================
-- website-services | Flyway V77 | 侧栏「智能体」展示名改为 Agent
-- =============================================================================
UPDATE admin_permission
SET permission_name = 'Agent',
    updated_at = clock_timestamp()
WHERE permission_code IN ('admin:menu:apps', 'admin:menu:apps.sites')
  AND deleted = FALSE;
