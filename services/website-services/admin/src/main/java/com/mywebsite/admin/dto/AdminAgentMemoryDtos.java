package com.mywebsite.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.time.OffsetDateTime;

/** Agent 记忆策略与治理（V4 BE-2a / BE-2b）。 */
public final class AdminAgentMemoryDtos {

    private AdminAgentMemoryDtos() {}

    /** 工作副本里的记忆策略：OFF / READ_ONLY / ON。 */
    public record AdminAgentMemoryPolicyDto(String memoryMode) {}

    /** 记忆审计条目（V4 BE-2d）：只有动作与元数据，不含记忆正文与终端用户标识。 */
    public record AdminAgentMemoryAuditEntryDto(
            Long id, String action, String detail, Long adminUserId, java.time.OffsetDateTime createdAt) {}

    /**
     * 记忆治理摘要（BE-2b，Q8 默认）：只给元数据与计数，不含任何记忆正文与用户标识。
     * {@code memoryCount}＝本 agent 未删除记忆条数；{@code userCount}＝有记忆的终端用户数。
     */
    public record AdminAgentMemorySummaryDto(
            String memoryMode, long memoryCount, long userCount, OffsetDateTime lastCreatedAt) {}

    public record AdminAgentMemoryPolicyUpdateRequest(
            @NotBlank @Pattern(regexp = "OFF|READ_ONLY|ON") String memoryMode) {}
}
