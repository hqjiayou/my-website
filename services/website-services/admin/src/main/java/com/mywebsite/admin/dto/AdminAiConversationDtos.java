package com.mywebsite.admin.dto;

import com.mywebsite.agent.dto.AgentRunMeta;
import com.mywebsite.agent.dto.AgentTrace;
import java.time.OffsetDateTime;

public final class AdminAiConversationDtos {

    private AdminAiConversationDtos() {}

    /** {@code source}：PORTAL | ADMIN_PREVIEW；预览会话的 {@code agentUserId} 为 null。 */
    public record AdminAiConversationListItemDto(
            Long id,
            Long agentId,
            Long agentUserId,
            String source,
            String title,
            OffsetDateTime lastMessageAt,
            OffsetDateTime createdAt) {}

    /**
     * {@code agentMeta}：ASSISTANT 运行元数据（用量/工具轨迹/skills，以及 Preview 落库的 {@code trace}）；
     * 无 / 历史数据 / 损坏 → null。旧消息无 {@code trace} 时该字段为 null，不得合成树。
     */
    public record AdminAiMessageDto(
            Long id, String role, String content, OffsetDateTime createdAt, AgentRunMeta agentMeta) {}

    public record AdminAiConversationListQuery(Integer pageNum, Integer pageSize) {}

    /**
     * 跨轮 Trace 读模型（V4 BE-1c）：一条有 {@code agent_meta.trace} 的 ASSISTANT 消息对应一项，按消息 id 升序。
     * 不建表、不合成：没有 trace 的旧消息 / 用户消息不出现在列表里。
     */
    public record AdminAiTurnTraceDto(Long messageId, OffsetDateTime createdAt, AgentTrace trace) {}
}
