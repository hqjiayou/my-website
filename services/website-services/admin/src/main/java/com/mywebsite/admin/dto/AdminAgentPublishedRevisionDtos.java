package com.mywebsite.admin.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

public final class AdminAgentPublishedRevisionDtos {

    private AdminAgentPublishedRevisionDtos() {}

    /**
     * Publish body：可选 note；不收配置包（防用 Publish 当 Save）。
     *
     * <p>{@code expectedLiveRevisionNo}：Publish 前置条件（V4 收尾 BE-3b）。调用方基于哪个 live 修订号做的决定；
     * 已有 live 时不可省略（null 按前置过期 409 拒绝），仅首发（从未发布）允许 null；
     * 缺省 / null＝不校验（旧客户端不变）；0＝从未发布过；与服务端当前 live 不一致 → 409，
     * 响应 {@code data.currentLiveRevisionNo} 给出当前值（0＝从未发布）。
     */
    public record AdminAgentPublishRequest(@Size(max = 500) String note, @Min(0) Integer expectedLiveRevisionNo) {}

    /** Set-live body：可选；语义同 {@link AdminAgentPublishRequest#expectedLiveRevisionNo()}。 */
    public record AdminAgentSetLiveRequest(@Min(0) Integer expectedLiveRevisionNo) {}

    /**
     * Restore body：可选；两个前置条件互相独立，缺省/null＝不校验。
     * {@code expectedLiveRevisionNo} 语义同 {@link AdminAgentPublishRequest#expectedLiveRevisionNo()}；
     * {@code expectedWorkingCopyHash}＝调用方所看到的工作副本 {@code contentHash}（working-copy-snapshot 返回值），
     * 与服务端当前工作副本不一致 → 409，响应 {@code data.currentWorkingCopyHash} 给出当前值（防止覆盖别处刚保存的改动）。
     */
    public record AdminAgentRestoreRequest(
            @Min(0) Integer expectedLiveRevisionNo, @Size(max = 128) String expectedWorkingCopyHash) {}

    /** live 前置条件不符的 409 响应 data。 */
    public record AdminAgentLiveRevisionConflictDto(int currentLiveRevisionNo) {}

    /** 工作副本前置条件不符的 409 响应 data。 */
    public record AdminAgentWorkingCopyConflictDto(String currentWorkingCopyHash) {}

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
            List<Long> knowledgeBaseIds,
            // V4 BE-2c：记忆策略 OFF / READ_ONLY / ON（旧快照读出为 ON）
            String memoryMode,
            // #296：工具三态（只含非 RUN 条目；旧快照读出为空）
            Map<String, String> toolPermissionModes) {}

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
