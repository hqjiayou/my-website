-- =============================================================================
-- website-services | Flyway V83 | #296 工具三态权限（工作副本字段）
-- JSON map：skillId -> RUN|APPROVAL|OFF；只存非 RUN 条目，缺省/空 = 全 RUN（现行为）。
-- OFF 不注册；APPROVAL 无批准通道时不静默放行（ADR-0004）。
-- =============================================================================

ALTER TABLE agent
    ADD COLUMN tool_permission_modes TEXT;

COMMENT ON COLUMN agent.tool_permission_modes IS
    '工具三态权限 JSON map（工作副本）：skillId->APPROVAL|OFF，只存非 RUN；空=全 RUN';
