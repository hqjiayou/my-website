package com.mywebsite.admin.service;

import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentPublishedRevisionDetailDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentPublishedRevisionListItemDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentRestoreResultDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentWorkingCopySnapshotDto;
import java.util.List;

public interface AdminAgentPublishedRevisionService {

    /**
     * @param expectedLiveRevisionNo Publish 前置条件：已有 live 时不可省略（null 按前置过期拒绝），
     *                                仅首发（从未发布）允许 null；非 null 且与当前 live 修订号（从未发布＝0）不一致 →
     *     {@link com.mywebsite.admin.exception.AdminLiveRevisionConflictException}（409 + data）
     */
    AdminAgentPublishedRevisionDetailDto publish(long agentId, String note, Integer expectedLiveRevisionNo);

    /** 把 live 指针切到已有修订；不新增/删除修订、不改工作副本。目标已是 live → CONFLICT。 */
    AdminAgentPublishedRevisionDetailDto setLive(long agentId, int revisionNo, Integer expectedLiveRevisionNo);

    List<AdminAgentPublishedRevisionListItemDto> list(long agentId);

    AdminAgentPublishedRevisionDetailDto get(long agentId, int revisionNo);

    /** 把已发布修订快照写回工作副本；不改 live_revision_*、不删修订。 */
    /**
     * @param expectedLiveRevisionNo 可选前置条件，语义同 {@link #publish}
     * @param expectedWorkingCopyHash 可选前置条件：非空且与当前工作副本 contentHash 不一致 →
     *     {@link com.mywebsite.admin.exception.AdminWorkingCopyConflictException}（409 + data）
     */
    AdminAgentRestoreResultDto restore(
            long agentId, int revisionNo, Integer expectedLiveRevisionNo, String expectedWorkingCopyHash);

    /** 当前工作副本的运行时快照与相对 live 的未发布改动判定；只读，不写任何库。 */
    AdminAgentWorkingCopySnapshotDto getWorkingCopySnapshot(long agentId);
}
