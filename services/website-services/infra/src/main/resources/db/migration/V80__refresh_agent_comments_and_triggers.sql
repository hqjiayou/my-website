-- =============================================================================
-- website-services | Flyway V80 | 刷新 V1/改名遗留 COMMENT ON + 触发器名
-- 不修改已执行的 V1/V33 脚本。V33 改名表/列后 COMMENT 文本与 tr_site_* 触发器名
-- 仍保留旧 site 语义；本迁移按现行 Agent 语义覆盖注释，并重命名触发器。
-- V79 已 DROP site_content / site_appearance；template_id 注释去掉外观真相源表述。
-- CMS 残留表（site_template / site_reservation / media_file）表名未改，触发器仍用 tr_site_*。
-- =============================================================================

-- ---------------------------------------------------------------------------
-- §1 agent（原 site）
-- ---------------------------------------------------------------------------
COMMENT ON TABLE agent IS 'Agent 主数据（原前台站点）；用途标签见 agent_type，类型维度见 agent_kind；不设 tenant_id';
COMMENT ON COLUMN agent.agent_code IS 'Agent 编码，全平台唯一（软删除除外）';
COMMENT ON COLUMN agent.agent_name IS 'Agent 展示名称';
COMMENT ON COLUMN agent.agent_type IS '自由文本用途标签（如 PERSONAL/BLOG/自订）；不承担类型语义，与 agent_kind 无关';
COMMENT ON COLUMN agent.status IS '状态：ACTIVE、DISABLED 等（权威枚举见契约 STATUS_ENUMS）';
COMMENT ON COLUMN agent.default_domain IS '默认访问域名（可选）';
COMMENT ON COLUMN agent.description IS '说明';
COMMENT ON COLUMN agent.template_id IS '选用的平台模板 site_template.id（V30 模板功能已下架；列保留另案清理）';

-- ---------------------------------------------------------------------------
-- §2 agent_user / agent_user_profile（原 site_user*）
-- ---------------------------------------------------------------------------
COMMENT ON TABLE agent_user IS 'Agent 端用户；与 admin_user 隔离';
COMMENT ON COLUMN agent_user.agent_id IS '所属 Agent；多 Agent 隔离用 agent_id，不使用 tenant_id';
COMMENT ON TABLE agent_user_profile IS 'Agent 端用户资料';

-- ---------------------------------------------------------------------------
-- §3 admin_user 措辞（仍属 V1 注释）
-- ---------------------------------------------------------------------------
COMMENT ON TABLE admin_user IS '后台管理员账号；不属于任一 Agent';
COMMENT ON COLUMN admin_user.status IS '账号状态：ACTIVE、DISABLED、LOCKED 等（权威枚举见契约）';


-- ---------------------------------------------------------------------------
-- §3b admin_permission.resource_type（V1 注释曾列 API；种子仅 MENU/ACTION）
-- ---------------------------------------------------------------------------
COMMENT ON COLUMN admin_permission.resource_type IS '资源类型：MENU（侧栏）、ACTION（接口鉴权）；现行种子仅用这两类';
-- ---------------------------------------------------------------------------
-- §4 V16/V18 随表改名遗留的「站点」措辞（同属改名后 COMMENT 漂移）
-- ---------------------------------------------------------------------------
COMMENT ON TABLE agent_ai_prompt_profile IS 'Agent 级 AI Prompt/参数配置（旧表；现行 Prompt 副本在 agent 列，见 V70）；trusted internal field';
COMMENT ON COLUMN agent_ai_prompt_profile.system_prompt IS 'Agent system prompt；NULL 用运行时默认';
COMMENT ON TABLE agent_ai_conversation IS 'AI 会话；归属 agent_user；Python 侧 stateless';
COMMENT ON TABLE agent_ai_message IS 'AI 消息（append-only 业务语义）；role 闭集 USER|ASSISTANT';
COMMENT ON COLUMN agent_ai_message.agent_id IS '冗余 Agent 归属，避免跨会话越权查询多一跳';
COMMENT ON TABLE agent_ai_knowledge_document IS 'AI 知识库文档（SoT）；派生索引在 agent_retrieval，允许滞后';

-- ---------------------------------------------------------------------------
-- §5 触发器改名：仅 agent* 改名表上的 tr_site_* → tr_agent_*（V33 未改）
--    保留 site_template / site_reservation / media_file 等未改名表上的 tr_site_*。
-- ---------------------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
    new_name TEXT;
BEGIN
    FOR r IN
        SELECT t.relname AS table_name, tr.tgname AS trigger_name
        FROM pg_trigger tr
        JOIN pg_class t ON t.oid = tr.tgrelid
        WHERE t.relnamespace = 'public'::regnamespace
          AND NOT tr.tgisinternal
          AND tr.tgname LIKE 'tr_site_%'
          AND (
                t.relname = 'agent'
                OR t.relname LIKE 'agent\_%' ESCAPE '\'
              )
    LOOP
        new_name := replace(replace(replace(r.trigger_name,
                        'site_ai', 'agent_ai'), 'site_user', 'agent_user'), 'site', 'agent');
        IF new_name <> r.trigger_name THEN
            EXECUTE format('ALTER TRIGGER %I ON %I RENAME TO %I',
                           r.trigger_name, r.table_name, new_name);
        END IF;
    END LOOP;
END $$;