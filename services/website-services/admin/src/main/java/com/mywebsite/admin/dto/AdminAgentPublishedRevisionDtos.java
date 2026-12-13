package com.mywebsite.admin.dto;

import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public final class AdminAgentPublishedRevisionDtos {

    private AdminAgentPublishedRevisionDtos() {}

    /** Publish body：仅可选 note；不收配置包（防用 Publish 当 Save）。 */
    public record AdminAgentPublishRequest(@Size(max = 500) String note) {}

    public record AdminAgentPublishedRevisionListItemDto(
            Integer revisionNo,
            String contentHash,
            String note,
            OffsetDateTime publishedAt,
            Long publishedBy,
            boolean live) {}

    public record AdminAgentPublishedRevisionDetailDto(
            Integer revisionNo,
            Integer snapshotSchemaVersion,
            String contentHash,
            String note,
            OffsetDateTime publishedAt,
            Long publishedBy,
            boolean live,
            AdminAgentRuntimeSnapshotDto snapshot) {}

    /**
     * 闭集快照字段（Mvc 断言键集合用）。与 {@code AgentRuntimeBundle} schema v1 对齐。
     */
    public record AdminAgentRuntimeSnapshotDto(
            String systemPrompt,
            BigDecimal temperature,
            Long promptTemplateId,
            List<String> defaultSkillIds,
            List<Long> chainKeyEntryIds,
            List<Long> chainCliEntryIds,
            AdminAgentMcpSnapshotDto mcp,
            List<Long> knowledgeBaseIds) {}

    public record AdminAgentMcpSnapshotDto(String mode, List<String> serverNames) {}

    /**
     * 工作副本运行时快照（只读）：{@code contentHash} 与 Publish 同一算法；
     * {@code unpublishedChanges} 与 Publish 的 409 判定同口径（有 live 时 hash 不同；无 live 恒为 true）。
     */
    public record AdminAgentWorkingCopySnapshotDto(
            String contentHash,
            String liveContentHash,
            Integer liveRevisionNo,
            boolean unpublishedChanges,
            AdminAgentRuntimeSnapshotDto snapshot) {}

    /**
     * Restore 结果：{@code workingCopy} 为写回后重新组装的工作副本（闭集同 snapshot）；
     * {@code skippedKnowledgeBaseIds} 为快照里已不存在、无法订阅的空间。{@code liveRevisionNo} 不变。
     */
    public record AdminAgentRestoreResultDto(
            Integer restoredRevisionNo,
            Integer liveRevisionNo,
            AdminAgentRuntimeSnapshotDto workingCopy,
            List<Long> skippedKnowledgeBaseIds) {}
}
