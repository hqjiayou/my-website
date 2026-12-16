package com.mywebsite.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.entity.AdminAiMessageEntity;
import com.mywebsite.admin.mapper.AdminAiMessageMapper;
import com.mywebsite.agent.dto.AgentTraceIoExpiry;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Trace 节点 I/O 摘录保留期（V4 Q7）：{@code AGENT_TRACE_IO_RETENTION_DAYS} 默认 30 天，{@code <=0} 关闭。
 * 定时把超期 ASSISTANT 消息 {@code agent_meta.trace.spans[*]} 的 input/output 置 null 并标 {@code ioExpired}，
 * Trace 结构与时钟保留（见 {@link AgentTraceIoExpiry}）。按 id 游标分批，只更新 agent_meta 一列。
 */
@Component
public class AdminAiTraceIoRetentionJob {

    private static final Logger log = LoggerFactory.getLogger(AdminAiTraceIoRetentionJob.class);
    static final int BATCH_SIZE = 200;

    private final AdminAiMessageMapper messageMapper;
    private final ObjectMapper objectMapper;
    private final int retentionDays;

    public AdminAiTraceIoRetentionJob(
            AdminAiMessageMapper messageMapper,
            ObjectMapper objectMapper,
            @Value("${mywebsite.agent.trace-io-retention-days:30}") int retentionDays) {
        this.messageMapper = messageMapper;
        this.objectMapper = objectMapper;
        this.retentionDays = retentionDays;
    }

    @Scheduled(
            initialDelayString = "${mywebsite.agent.trace-io-retention-initial-delay-ms:900000}",
            fixedDelayString = "${mywebsite.agent.trace-io-retention-fixed-delay-ms:3600000}")
    public void scheduledExpire() {
        expireOlderThanRetention(OffsetDateTime.now(ZoneOffset.UTC));
    }

    /** 返回本次清理了摘录的消息条数；保留期关闭时什么也不做。 */
    public int expireOlderThanRetention(OffsetDateTime now) {
        if (retentionDays <= 0) {
            return 0;
        }
        OffsetDateTime cutoff = now.minusDays(retentionDays);
        long lastId = 0;
        int expired = 0;
        while (true) {
            List<AdminAiMessageEntity> batch = messageMapper.selectList(new LambdaQueryWrapper<AdminAiMessageEntity>()
                    .select(AdminAiMessageEntity::getId, AdminAiMessageEntity::getAgentMeta)
                    .eq(AdminAiMessageEntity::getRole, "ASSISTANT")
                    .lt(AdminAiMessageEntity::getCreatedAt, cutoff)
                    .gt(AdminAiMessageEntity::getId, lastId)
                    .like(AdminAiMessageEntity::getAgentMeta, "\"spans\"")
                    .orderByAsc(AdminAiMessageEntity::getId)
                    .last("LIMIT " + BATCH_SIZE));
            for (AdminAiMessageEntity message : batch) {
                lastId = message.getId();
                String updated = expire(message.getId(), message.getAgentMeta());
                if (updated != null) {
                    messageMapper.update(null, new LambdaUpdateWrapper<AdminAiMessageEntity>()
                            .set(AdminAiMessageEntity::getAgentMeta, updated)
                            .eq(AdminAiMessageEntity::getId, message.getId()));
                    expired++;
                }
            }
            if (batch.size() < BATCH_SIZE) {
                break;
            }
        }
        if (expired > 0) {
            log.info("trace io retention cleared excerpts on {} messages older than {} days", expired, retentionDays);
        }
        return expired;
    }

    private String expire(Long messageId, String agentMeta) {
        if (agentMeta == null || agentMeta.isBlank()) {
            return null;
        }
        try {
            JsonNode root = objectMapper.readTree(agentMeta);
            return AgentTraceIoExpiry.expire(root) ? objectMapper.writeValueAsString(root) : null;
        } catch (Exception ex) {
            log.warn("skip trace io expiry for message {}: {}", messageId, ex.getMessage());
            return null;
        }
    }
}
