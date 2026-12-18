-- =============================================================================
-- website-services | Flyway V88 | Inbox 誠信修復：意圖審計綁定操作者
-- action/detail 仍是前端自報內容；actor_* 由後端登入態寫入，content_source 明示來源。
-- =============================================================================

ALTER TABLE intent_audit
    ADD COLUMN actor_user_id BIGINT,
    ADD COLUMN actor_username VARCHAR(128),
    ADD COLUMN content_source VARCHAR(32) NOT NULL DEFAULT 'CLIENT_REPORTED';

COMMENT ON COLUMN intent_audit.actor_user_id IS '操作者 admin_user.id：後端從登入態寫入，不接受前端自報';
COMMENT ON COLUMN intent_audit.actor_username IS '操作者 username 快照：後端從登入態對應用戶寫入';
COMMENT ON COLUMN intent_audit.content_source IS '內容來源：CLIENT_REPORTED=action/detail 為前端自報，非服務端可信審計證據';
