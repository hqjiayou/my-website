package com.mywebsite.admin.dto;

import com.mywebsite.agent.dto.AgentRunMeta;
import com.mywebsite.agent.dto.AgentTrace;
import java.time.OffsetDateTime;

public final class AdminAiConversationDtos {

    private AdminAiConversationDtos() {}

    /**
     * {@code source}：PORTAL | ADMIN_PREVIEW；预览会话的 {@code agentUserId} 为 null。
     * G4-B Runs 全寬補列：{@code agentName} 為所屬 Agent 名；{@code lastRunStatus} /
     * {@code lastDurationMs} / {@code lastModel} 取最近一輪 ASSISTANT 的 agentMeta
     * （trace.status / trace.durationMs / model），無落庫元數據時為 null（未知，不合成）。
     */
    public record AdminAiConversationListItemDto(
            Long id,
            Long agentId,
            String agentName,
            Long agentUserId,
            String source,
            String title,
            OffsetDateTime lastMessageAt,
            OffsetDateTime createdAt,
            String lastRunStatus,
            Integer lastDurationMs,
            String lastModel) {}

    /**
     * {@code agentMeta}：ASSISTANT 运行元数据（用量/工具轨迹/skills，以及 Preview 落库的 {@code trace}）；
     * 无 / 历史数据 / 损坏 → null。旧消息无 {@code trace} 时该字段为 null，不得合成树。
     */
    public record AdminAiMessageDto(
            Long id, String role, String content, OffsetDateTime createdAt, AgentRunMeta agentMeta) {}

    /**
     * 分面筛选（#295）：全部可选，缺省与旧行为一致。source ∈ PORTAL|ADMIN_PREVIEW；
     * startTime/endTime 按 lastMessageAt 过滤，ISO-8601 带时区。
     */
    public record AdminAiConversationListQuery(
            Integer pageNum,
            Integer pageSize,
            String source,
            Long userId,
            OffsetDateTime startTime,
            OffsetDateTime endTime) {

        public AdminAiConversationListQuery(Integer pageNum, Integer pageSize) {
            this(pageNum, pageSize, null, null, null, null);
        }
    }

    /**
     * 跨轮 Trace 读模型（V4 BE-1c）：一条有 {@code agent_meta.trace} 的 ASSISTANT 消息对应一项，按消息 id 升序。
     * 不建表、不合成：没有 trace 的旧消息 / 用户消息不出现在列表里。
     */
    public record AdminAiTurnTraceDto(Long messageId, OffsetDateTime createdAt, AgentTrace trace) {}
}
