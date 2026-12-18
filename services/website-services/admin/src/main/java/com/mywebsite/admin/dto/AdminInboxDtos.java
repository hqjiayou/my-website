package com.mywebsite.admin.dto;

import java.time.OffsetDateTime;
import java.util.List;

/** V6 值班台后端批（G1 聚合 / G3 处置 / G5 审计）。 */
public final class AdminInboxDtos {

    private AdminInboxDtos() {}

    public record AgentFactsDto(
            long agentId,
            String agentName,
            String status,
            Long conversations24h,
            Long failedTurns24h,
            OffsetDateTime lastFailedAt,
            Long pendingLessons,
            OffsetDateTime lastActiveAt,
            Integer liveRevisionNo) {}

    /** lastFailedMessageId：最新失敗輪次的消息 id，作失敗事件標識與精確深鏈（#298 UoW-2）。 */
    public record FailedRunDto(
            long agentId,
            String agentName,
            long conversationId,
            long failedTurns,
            OffsetDateTime lastFailedAt,
            Long lastFailedMessageId) {}

    public record InboxAttentionDto(
            List<AgentFactsDto> facts, List<FailedRunDto> failedRuns, OffsetDateTime fetchedAt) {}

    public record DispositionDto(String itemKey, OffsetDateTime dismissedUntil) {}

    public record DispositionRequest(String itemKey, OffsetDateTime dismissedUntil) {}

    public record AuditRequest(String action, String detail) {}

    /**
     * actorUserId/actorUsername 由後端登入態綁定；action/detail 是前端自報內容，
     * contentSource 固定 CLIENT_REPORTED，不冒充服務端可信審計證據。
     */
    public record AuditDto(
            long id,
            String action,
            String detail,
            OffsetDateTime createdAt,
            Long actorUserId,
            String actorUsername,
            String contentSource) {}

    /** 活 Trace 介入門檻統計（deep1 G8 前置）：P90 <10s 只做回放不做介入。 */
    public record DurationStatsDto(
            long sampleCount, Long p50Ms, Long p90Ms, Long maxMs, boolean interventionWorthwhile) {}
}
