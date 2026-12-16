package com.mywebsite.admin.service.impl;

import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.agent.entity.AgentUserMemoryEntity;
import com.mywebsite.agent.mapper.AgentUserMemoryMapper;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 记忆保留期（V4 BE-2d）：{@code AGENT_MEMORY_RETENTION_DAYS} 默认 0＝不自动删除。
 * 大于 0 时按 {@code created_at} 软删除超期记忆，并按 Agent 记一条 RETENTION_PURGE 审计（只记条数）。
 */
@Component
public class AdminAgentMemoryRetentionJob {

    private static final Logger log = LoggerFactory.getLogger(AdminAgentMemoryRetentionJob.class);

    private final AgentUserMemoryMapper memoryMapper;
    private final AdminAgentMapper agentMapper;
    private final AdminAgentMemoryAuditLog auditLog;
    private final int retentionDays;

    public AdminAgentMemoryRetentionJob(
            AgentUserMemoryMapper memoryMapper,
            AdminAgentMapper agentMapper,
            AdminAgentMemoryAuditLog auditLog,
            @Value("${mywebsite.agent.memory-retention-days:0}") int retentionDays) {
        this.memoryMapper = memoryMapper;
        this.agentMapper = agentMapper;
        this.auditLog = auditLog;
        this.retentionDays = retentionDays;
    }

    @Scheduled(
            initialDelayString = "${mywebsite.agent.memory-retention-initial-delay-ms:600000}",
            fixedDelayString = "${mywebsite.agent.memory-retention-fixed-delay-ms:3600000}")
    public void scheduledPurge() {
        purgeExpired(OffsetDateTime.now(ZoneOffset.UTC));
    }

    /** 返回本次软删除的条数；保留期未开启（<=0）时什么也不做。 */
    public long purgeExpired(OffsetDateTime now) {
        if (retentionDays <= 0) {
            return 0;
        }
        OffsetDateTime cutoff = now.minusDays(retentionDays);
        long total = 0;
        List<AdminAgentEntity> agents = agentMapper.selectList(
                new LambdaQueryWrapper<AdminAgentEntity>().select(AdminAgentEntity::getId));
        for (AdminAgentEntity agent : agents) {
            int deleted = memoryMapper.delete(new LambdaQueryWrapper<AgentUserMemoryEntity>()
                    .eq(AgentUserMemoryEntity::getAgentId, agent.getId())
                    .lt(AgentUserMemoryEntity::getCreatedAt, cutoff));
            if (deleted > 0) {
                total += deleted;
                auditLog.record(
                        agent.getId(),
                        AdminAgentMemoryAuditLog.RETENTION_PURGE,
                        "deleted=" + deleted + ", retentionDays=" + retentionDays,
                        null);
            }
        }
        if (total > 0) {
            log.info("memory retention purged {} rows older than {} days", total, retentionDays);
        }
        return total;
    }
}
