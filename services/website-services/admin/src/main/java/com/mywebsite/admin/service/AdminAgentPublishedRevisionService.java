package com.mywebsite.admin.service;

import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentPublishedRevisionDetailDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentPublishedRevisionListItemDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentRestoreResultDto;
import java.util.List;

public interface AdminAgentPublishedRevisionService {

    AdminAgentPublishedRevisionDetailDto publish(long agentId, String note);

    /** 把 live 指针切到已有修订；不新增/删除修订、不改工作副本。目标已是 live → CONFLICT。 */
    AdminAgentPublishedRevisionDetailDto setLive(long agentId, int revisionNo);

    List<AdminAgentPublishedRevisionListItemDto> list(long agentId);

    AdminAgentPublishedRevisionDetailDto get(long agentId, int revisionNo);

    /** 把已发布修订快照写回工作副本；不改 live_revision_*、不删修订。 */
    AdminAgentRestoreResultDto restore(long agentId, int revisionNo);
}
