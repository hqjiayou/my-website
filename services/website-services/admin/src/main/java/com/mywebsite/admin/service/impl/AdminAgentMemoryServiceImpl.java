package com.mywebsite.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryPolicyDto;
import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemorySummaryDto;
import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.service.AdminAgentMemoryService;
import com.mywebsite.agent.dto.AgentMemoryModes;
import com.mywebsite.agent.entity.AgentUserMemoryEntity;
import com.mywebsite.agent.mapper.AgentUserMemoryMapper;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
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
    private final AgentUserMemoryMapper memoryMapper;
    private final AdminAgentMemoryAuditLog auditLog;

    public AdminAgentMemoryServiceImpl(
            AdminAgentMapper agentMapper, AgentUserMemoryMapper memoryMapper, AdminAgentMemoryAuditLog auditLog) {
        this.agentMapper = agentMapper;
        this.memoryMapper = memoryMapper;
        this.auditLog = auditLog;
    }

    /**
     * Q8 默认：管理端看不到记忆正文与用户标识，只有计数与最近写入时间；
     * 查看 / 删除正文须另行决策（届时走独立权限码 + 审计）。每次查看记一条 VIEW_SUMMARY 审计（BE-2d）。
     */
    @Override
    @Transactional
    public AdminAgentMemorySummaryDto summary(long agentId) {
        AdminAgentEntity agent = requireAgent(agentId);
        long memoryCount = memoryMapper.selectCount(
                new LambdaQueryWrapper<AgentUserMemoryEntity>().eq(AgentUserMemoryEntity::getAgentId, agentId));
        long userCount = 0;
        OffsetDateTime lastCreatedAt = null;
        if (memoryCount > 0) {
            List<Map<String, Object>> rows = memoryMapper.selectMaps(new QueryWrapper<AgentUserMemoryEntity>()
                    .select("COUNT(DISTINCT user_id) AS user_count")
                    .eq("agent_id", agentId));
            if (!rows.isEmpty() && rows.get(0) != null) {
                Object value = rows.get(0).values().stream().findFirst().orElse(null);
                userCount = value instanceof Number number ? number.longValue() : 0L;
            }
            List<AgentUserMemoryEntity> latest = memoryMapper.selectList(
                    new LambdaQueryWrapper<AgentUserMemoryEntity>()
                            .select(AgentUserMemoryEntity::getId, AgentUserMemoryEntity::getCreatedAt)
                            .eq(AgentUserMemoryEntity::getAgentId, agentId)
                            .orderByDesc(AgentUserMemoryEntity::getId)
                            .last("LIMIT 1"));
            lastCreatedAt = latest.isEmpty() ? null : latest.get(0).getCreatedAt();
        }
        auditLog.recordByCurrentAdmin(agentId, AdminAgentMemoryAuditLog.VIEW_SUMMARY, "count=" + memoryCount);
        return new AdminAgentMemorySummaryDto(
                AgentMemoryModes.normalize(agent.getMemoryMode()), memoryCount, userCount, lastCreatedAt);
    }

    @Override
    @Transactional(readOnly = true)
    public java.util.List<com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryAuditEntryDto> audit(
            long agentId, int limit) {
        requireAgent(agentId);
        return auditLog.recent(agentId, limit);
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
        String previous = AgentMemoryModes.normalize(agent.getMemoryMode());
        agent.setMemoryMode(normalized);
        if (agentMapper.updateById(agent) == 0) {
            throw new BusinessException(ErrorCode.CONFLICT);
        }
        log.info("agent {} memory mode set to {}", agentId, normalized);
        auditLog.recordByCurrentAdmin(agentId, AdminAgentMemoryAuditLog.UPDATE_POLICY, previous + " -> " + normalized);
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
