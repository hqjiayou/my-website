package com.mywebsite.admin.service;

import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryPolicyDto;

/** Agent 记忆策略（V4 BE-2a）。 */
public interface AdminAgentMemoryService {

    AdminAgentMemoryPolicyDto getPolicy(long agentId);

    AdminAgentMemoryPolicyDto updatePolicy(long agentId, String memoryMode);
}
