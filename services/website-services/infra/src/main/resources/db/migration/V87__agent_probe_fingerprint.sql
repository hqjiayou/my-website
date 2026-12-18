-- =============================================================================
-- website-services | Flyway V87 | 探針證據鏈：上輪結果攜帶配置指紋（跨端 stale 判定）
-- =============================================================================

ALTER TABLE agent_probe ADD COLUMN fingerprint TEXT;

COMMENT ON COLUMN agent_probe.fingerprint IS '上輪運行前凍結的配置指紋規範串；NULL=舊數據無指紋，結論判未知';
