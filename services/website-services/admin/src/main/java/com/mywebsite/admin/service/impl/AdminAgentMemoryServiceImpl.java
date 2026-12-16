package com.mywebsite.admin.service.impl;

import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryPolicyDto;
import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.service.AdminAgentMemoryService;
import com.mywebsite.agent.dto.AgentMemoryModes;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Agent 记忆策略（V4 BE-2a）：工作副本字段 {@code agent.memory_mode}，与 Prompt / 链同级——
 * 保存即进入工作副本，Portal 正式对话在发布后按 live 快照生效（无 live 时直接读本列）。
 */
@Service
public class AdminAgentMemoryServiceImpl implements AdminAgentMemoryService {

    private static final Logger log = LoggerFactory.getLogger(AdminAgentMemoryServiceImpl.class);

    private final AdminAgentMapper agentMapper;

    public AdminAgentMemoryServiceImpl(AdminAgentMapper agentMapper) {
        this.agentMapper = agentMapper;
    }

    @Override
    @Transactional(readOnly = true)
    public AdminAgentMemoryPolicyDto getPolicy(long agentId) {
        return new AdminAgentMemoryPolicyDto(AgentMemoryModes.normalize(requireAgent(agentId).getMemoryMode()));
    }

    @Override
    @Transactional
    public AdminAgentMemoryPolicyDto updatePolicy(long agentId, String memoryMode) {
        AdminAgentEntity agent = requireAgent(agentId);
        String normalized = AgentMemoryModes.normalize(memoryMode);
        agent.setMemoryMode(normalized);
        if (agentMapper.updateById(agent) == 0) {
            throw new BusinessException(ErrorCode.CONFLICT);
        }
        log.info("agent {} memory mode set to {}", agentId, normalized);
        return new AdminAgentMemoryPolicyDto(normalized);
    }

    private AdminAgentEntity requireAgent(long agentId) {
        AdminAgentEntity agent = agentMapper.selectById(agentId);
        if (agent == null) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        return agent;
    }
}
