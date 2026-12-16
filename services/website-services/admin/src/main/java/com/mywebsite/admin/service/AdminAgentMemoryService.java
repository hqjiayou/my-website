package com.mywebsite.admin.service;

import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryPolicyDto;
import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemorySummaryDto;

/** Agent 记忆策略（V4 BE-2a）。 */
public interface AdminAgentMemoryService {

    AdminAgentMemoryPolicyDto getPolicy(long agentId);

    AdminAgentMemoryPolicyDto updatePolicy(long agentId, String memoryMode);

    /** BE-2b：记忆计数与时间元数据（不含正文，Q8 默认）。 */
    AdminAgentMemorySummaryDto summary(long agentId);

    /** BE-2d：最近的记忆审计条目（新→旧）。 */
    java.util.List<com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryAuditEntryDto> audit(
            long agentId, int limit);
}
