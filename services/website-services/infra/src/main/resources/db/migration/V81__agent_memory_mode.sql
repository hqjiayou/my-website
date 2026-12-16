-- =============================================================================
-- website-services | Flyway V81 | V4 BE-2a：按 Agent 的记忆策略（工作副本字段）
-- OFF＝不注入不抽取；READ_ONLY＝只注入已有记忆、不抽取新记忆；ON＝注入＋抽取（现行为）。
-- 默认 ON，存量 agent 行为零变化。Portal 正式对话按 live 修订快照生效（见 BE-2c），
-- 无 live 时回退本列。
-- =============================================================================

ALTER TABLE agent
    ADD COLUMN memory_mode VARCHAR(16) NOT NULL DEFAULT 'ON';

ALTER TABLE agent
    ADD CONSTRAINT ck_agent_memory_mode CHECK (memory_mode IN ('OFF', 'READ_ONLY', 'ON'));

COMMENT ON COLUMN agent.memory_mode IS
    'Agent 记忆策略（工作副本）：OFF 不注入不抽取 / READ_ONLY 只注入 / ON 注入+抽取（默认，现行为）';
