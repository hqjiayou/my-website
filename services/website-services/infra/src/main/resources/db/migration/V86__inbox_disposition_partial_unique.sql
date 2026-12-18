-- =============================================================================
-- website-services | Flyway V86 | 审查修复：处置表唯一键与逻辑删除冲突（H4）
-- 原 UNIQUE(item_key) + 逻辑删除：忽略→undo→再忽略必撞唯一键。
-- 改部分唯一索引（仅未删除行唯一），已删行可复活/重插。
-- =============================================================================

ALTER TABLE inbox_disposition DROP CONSTRAINT IF EXISTS inbox_disposition_item_key_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inbox_disposition_item_key_active
    ON inbox_disposition (item_key)
    WHERE deleted = false;

CREATE TRIGGER tr_inbox_disposition_touch_updated_at
    BEFORE UPDATE ON inbox_disposition
    FOR EACH ROW EXECUTE PROCEDURE fn_touch_updated_at();

CREATE TRIGGER tr_intent_audit_touch_updated_at
    BEFORE UPDATE ON intent_audit
    FOR EACH ROW EXECUTE PROCEDURE fn_touch_updated_at();

CREATE TRIGGER tr_agent_probe_touch_updated_at
    BEFORE UPDATE ON agent_probe
    FOR EACH ROW EXECUTE PROCEDURE fn_touch_updated_at();
