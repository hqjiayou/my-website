package com.mywebsite.admin.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.mywebsite.admin.entity.AdminAiMessageEntity;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface AdminAiMessageMapper extends BaseMapper<AdminAiMessageEntity> {

    /**
     * 每會話最新一輪 ASSISTANT 消息（Runs 列表補列用）：子查詢按會話分組取 MAX(id) 後回查，
     * 返回行數 ≤ 會話數，不拉全部歷史消息。手寫 SQL 不走 {@code @TableLogic}，軟刪須顯式過濾。
     * 呼叫方保證 {@code conversationIds} 非空。
     */
    @Select(
            """
            <script>
            SELECT m.id, m.conversation_id, m.agent_id, m.role, m.content, m.agent_meta,
                   m.created_at, m.created_by, m.updated_at, m.updated_by,
                   m.deleted, m.deleted_at, m.version
            FROM agent_ai_message m
            WHERE m.deleted = FALSE
              AND m.id IN (
                    SELECT MAX(id)
                    FROM agent_ai_message
                    WHERE deleted = FALSE
                      AND agent_id = #{agentId}
                      AND role = 'ASSISTANT'
                      AND conversation_id IN
                      <foreach collection="conversationIds" item="cid" open="(" separator="," close=")">
                        #{cid}
                      </foreach>
                    GROUP BY conversation_id
                  )
            </script>
            """)
    List<AdminAiMessageEntity> selectLatestAssistantByConversations(
            @Param("agentId") long agentId, @Param("conversationIds") List<Long> conversationIds);
}
