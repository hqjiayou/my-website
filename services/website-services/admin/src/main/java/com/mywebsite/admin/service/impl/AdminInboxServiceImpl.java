package com.mywebsite.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.dto.AdminAiExperienceLessonDtos.AdminAiExperienceLessonListItemDto;
import com.mywebsite.admin.dto.AdminInboxDtos.AgentFactsDto;
import com.mywebsite.admin.dto.AdminInboxDtos.AuditDto;
import com.mywebsite.admin.dto.AdminInboxDtos.AuditRequest;
import com.mywebsite.admin.dto.AdminInboxDtos.DispositionDto;
import com.mywebsite.admin.dto.AdminInboxDtos.DispositionRequest;
import com.mywebsite.admin.dto.AdminInboxDtos.DurationStatsDto;
import com.mywebsite.admin.dto.AdminInboxDtos.FailedRunDto;
import com.mywebsite.admin.dto.AdminInboxDtos.InboxAttentionDto;
import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.entity.AdminAiConversationEntity;
import com.mywebsite.admin.entity.AdminAiMessageEntity;
import com.mywebsite.admin.entity.AdminInboxDispositionEntity;
import com.mywebsite.admin.entity.AdminIntentAuditEntity;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.mapper.AdminAiConversationMapper;
import com.mywebsite.admin.mapper.AdminAiMessageMapper;
import com.mywebsite.admin.mapper.AdminInboxDispositionMapper;
import com.mywebsite.admin.mapper.AdminIntentAuditMapper;
import com.mywebsite.admin.mapper.AdminUserMapper;
import com.mywebsite.admin.service.AdminAiExperienceLessonService;
import com.mywebsite.admin.security.AdminCurrentUserIdSupplier;
import com.mywebsite.admin.security.AdminPermissionChecker;
import com.mywebsite.admin.service.AdminInboxService;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

/**
 * V6 值班台聚合：一次查询出全部 Agent 事实 + 失败运行，替代前端 per-agent 扇出。
 * 失败判定与前端 isFailedAssistantTurn 同口径：ASSISTANT 空正文 + trace.status ∈ 失败集。
 */
@Service
public class AdminInboxServiceImpl implements AdminInboxService {

    private static final Set<String> FAILURE_TRACE_STATUSES = Set.of("error", "cancelled", "interrupted");

    private final AdminAgentMapper agentMapper;
    private final AdminAiConversationMapper conversationMapper;
    private final AdminAiMessageMapper messageMapper;
    private final AdminInboxDispositionMapper dispositionMapper;
    private final AdminIntentAuditMapper auditMapper;
    private final AdminAiExperienceLessonService lessonService;
    private final ObjectMapper objectMapper;
    private final AdminPermissionChecker permissionChecker;
    private final AdminCurrentUserIdSupplier currentUserIdSupplier;
    private final AdminUserMapper userMapper;

    public AdminInboxServiceImpl(
            AdminAgentMapper agentMapper,
            AdminAiConversationMapper conversationMapper,
            AdminAiMessageMapper messageMapper,
            AdminInboxDispositionMapper dispositionMapper,
            AdminIntentAuditMapper auditMapper,
            AdminAiExperienceLessonService lessonService,
            ObjectMapper objectMapper,
            AdminPermissionChecker permissionChecker,
            AdminCurrentUserIdSupplier currentUserIdSupplier,
            AdminUserMapper userMapper) {
        this.agentMapper = agentMapper;
        this.conversationMapper = conversationMapper;
        this.messageMapper = messageMapper;
        this.dispositionMapper = dispositionMapper;
        this.auditMapper = auditMapper;
        this.lessonService = lessonService;
        this.objectMapper = objectMapper;
        this.permissionChecker = permissionChecker;
        this.currentUserIdSupplier = currentUserIdSupplier;
        this.userMapper = userMapper;
    }

    @Override
    public InboxAttentionDto attention() {
        // #299 批三 C：按調用者既有讀碼過濾，無權部分不查詢、不返回、不以 0 冒充。
        boolean canAgents = permissionChecker.hasPermission("admin:agent:list");
        boolean canConversations = permissionChecker.hasPermission("admin:ai-conversation:list");
        boolean canLessons = permissionChecker.hasPermission("admin:ai-model:read");
        OffsetDateTime since = OffsetDateTime.now(ZoneOffset.UTC).minusHours(24);
        List<AdminAgentEntity> agents = canAgents || canConversations
                ? agentMapper.selectList(
                        new LambdaQueryWrapper<AdminAgentEntity>().orderByAsc(AdminAgentEntity::getId))
                : List.of();
        Map<Long, String> agentNames = new HashMap<>();
        agents.forEach(a -> agentNames.put(a.getId(), a.getAgentName()));

        List<AdminAiConversationEntity> conversations = canConversations
                ? conversationMapper.selectList(
                        new LambdaQueryWrapper<AdminAiConversationEntity>()
                                .ge(AdminAiConversationEntity::getLastMessageAt, since))
                : List.of();
        Map<Long, Long> conversationsByAgent = new HashMap<>();
        Map<Long, OffsetDateTime> lastActiveByAgent = new HashMap<>();
        conversations.forEach(c -> {
            conversationsByAgent.merge(c.getAgentId(), 1L, Long::sum);
            if (c.getLastMessageAt() != null) {
                lastActiveByAgent.merge(c.getAgentId(), c.getLastMessageAt(),
                        (a, b) -> a.isAfter(b) ? a : b);
            }
        });

        // 24h 内空正文 ASSISTANT 消息，trace.status 判定失败
        List<AdminAiMessageEntity> candidates = canConversations
                ? messageMapper.selectList(
                        new LambdaQueryWrapper<AdminAiMessageEntity>()
                                .eq(AdminAiMessageEntity::getRole, "ASSISTANT")
                                .ge(AdminAiMessageEntity::getCreatedAt, since)
                                .orderByDesc(AdminAiMessageEntity::getCreatedAt))
                : List.of();
        Map<Long, Long> failedByAgent = new HashMap<>();
        Map<Long, OffsetDateTime> lastFailedByAgent = new HashMap<>();
        Map<Long, FailedRunDto> failedByConversation = new HashMap<>();
        for (AdminAiMessageEntity message : candidates) {
            if (!isFailedTurn(message)) {
                continue;
            }
            failedByAgent.merge(message.getAgentId(), 1L, Long::sum);
            lastFailedByAgent.merge(message.getAgentId(), message.getCreatedAt(),
                    (a, b) -> a.isAfter(b) ? a : b);
            failedByConversation.merge(
                    message.getConversationId(),
                    new FailedRunDto(
                            message.getAgentId(),
                            canAgents ? agentNames.get(message.getAgentId()) : null,
                            message.getConversationId(),
                            1,
                            message.getCreatedAt(),
                            message.getId()),
                    (a, b) -> {
                        boolean aLater = !a.lastFailedAt().isBefore(b.lastFailedAt());
                        return new FailedRunDto(
                                a.agentId(),
                                a.agentName(),
                                a.conversationId(),
                                a.failedTurns() + 1,
                                aLater ? a.lastFailedAt() : b.lastFailedAt(),
                                aLater ? a.lastFailedMessageId() : b.lastFailedMessageId());
                    });
        }

        Map<Long, Long> pendingByAgent = new HashMap<>();
        (canLessons ? lessonService.listByStatus("PENDING") : List.<AdminAiExperienceLessonListItemDto>of()).forEach(lesson -> {
            if (lesson.sourceAgentId() != null) {
                pendingByAgent.merge(lesson.sourceAgentId(), 1L, Long::sum);
            }
        });

        List<AgentFactsDto> facts = new ArrayList<>();
        for (AdminAgentEntity agent : canAgents ? agents : List.<AdminAgentEntity>of()) {
            facts.add(new AgentFactsDto(
                    agent.getId(),
                    agent.getAgentName(),
                    agent.getStatus(),
                    // 無對應讀碼時計數為 null（未知），不得以 0 冒充無活動/無失敗/無待審。
                    canConversations ? conversationsByAgent.getOrDefault(agent.getId(), 0L) : null,
                    canConversations ? failedByAgent.getOrDefault(agent.getId(), 0L) : null,
                    canConversations ? lastFailedByAgent.get(agent.getId()) : null,
                    canLessons ? pendingByAgent.getOrDefault(agent.getId(), 0L) : null,
                    canConversations ? lastActiveByAgent.get(agent.getId()) : null,
                    agent.getLiveRevisionNo()));
        }
        return new InboxAttentionDto(
                facts,
                new ArrayList<>(failedByConversation.values()),
                OffsetDateTime.now(ZoneOffset.UTC));
    }

    @Override
    public DurationStatsDto durationStats(int days) {
        OffsetDateTime since = OffsetDateTime.now(ZoneOffset.UTC).minusDays(Math.max(1, Math.min(days, 90)));
        List<AdminAiMessageEntity> messages = messageMapper.selectList(
                new LambdaQueryWrapper<AdminAiMessageEntity>()
                        .eq(AdminAiMessageEntity::getRole, "ASSISTANT")
                        .ge(AdminAiMessageEntity::getCreatedAt, since)
                        .isNotNull(AdminAiMessageEntity::getAgentMeta));
        List<Long> durations = new ArrayList<>();
        for (AdminAiMessageEntity message : messages) {
            try {
                JsonNode node = objectMapper.readTree(message.getAgentMeta()).path("trace").path("durationMs");
                if (node.isNumber() && node.asLong() > 0) {
                    durations.add(node.asLong());
                }
            } catch (Exception ignored) {
                // 壞 meta 跳過，不合成數據
            }
        }
        if (durations.isEmpty()) {
            return new DurationStatsDto(0, null, null, null, false);
        }
        durations.sort(Long::compareTo);
        long p50 = durations.get((int) Math.ceil(0.50 * durations.size()) - 1);
        long p90 = durations.get((int) Math.ceil(0.90 * durations.size()) - 1);
        long max = durations.get(durations.size() - 1);
        return new DurationStatsDto(durations.size(), p50, p90, max, p90 >= 10_000);
    }

    private boolean isFailedTurn(AdminAiMessageEntity message) {
        if (StringUtils.hasText(message.getContent()) || !StringUtils.hasText(message.getAgentMeta())) {
            return false;
        }
        try {
            JsonNode status = objectMapper.readTree(message.getAgentMeta()).path("trace").path("status");
            return status.isTextual() && FAILURE_TRACE_STATUSES.contains(status.asText());
        } catch (Exception ex) {
            return false;
        }
    }

    @Override
    public List<DispositionDto> listDispositions() {
        return dispositionMapper
                .selectList(new LambdaQueryWrapper<AdminInboxDispositionEntity>()
                        .orderByDesc(AdminInboxDispositionEntity::getUpdatedAt))
                .stream()
                .map(e -> new DispositionDto(e.getItemKey(), e.getDismissedUntil()))
                .toList();
    }

    @Override
    @Transactional
    public DispositionDto upsertDisposition(DispositionRequest request) {
        if (request == null || !StringUtils.hasText(request.itemKey())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
        AdminInboxDispositionEntity existing = dispositionMapper.selectOne(
                new LambdaQueryWrapper<AdminInboxDispositionEntity>()
                        .eq(AdminInboxDispositionEntity::getItemKey, request.itemKey()));
        if (existing == null) {
            AdminInboxDispositionEntity row = new AdminInboxDispositionEntity();
            row.setItemKey(request.itemKey());
            row.setDismissedUntil(request.dismissedUntil());
            try {
                dispositionMapper.insert(row);
            } catch (DuplicateKeyException concurrent) {
                // 並發 upsert 撞部分唯一索引（#298 UoW-2）：重讀勝出行改走更新，不 500。
                AdminInboxDispositionEntity winner = dispositionMapper.selectOne(
                        new LambdaQueryWrapper<AdminInboxDispositionEntity>()
                                .eq(AdminInboxDispositionEntity::getItemKey, request.itemKey()));
                if (winner == null) {
                    throw concurrent;
                }
                winner.setDismissedUntil(request.dismissedUntil());
                dispositionMapper.updateById(winner);
            }
        } else {
            existing.setDismissedUntil(request.dismissedUntil());
            dispositionMapper.updateById(existing);
        }
        return new DispositionDto(request.itemKey(), request.dismissedUntil());
    }

    @Override
    @Transactional
    public void deleteDisposition(String itemKey) {
        dispositionMapper.delete(new LambdaQueryWrapper<AdminInboxDispositionEntity>()
                .eq(AdminInboxDispositionEntity::getItemKey, itemKey));
    }

    @Override
    @Transactional
    public AuditDto recordAudit(AuditRequest request) {
        if (request == null || !StringUtils.hasText(request.action())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
        AdminIntentAuditEntity row = new AdminIntentAuditEntity();
        row.setAction(request.action());
        row.setDetail(request.detail());
        // 操作者只認登入態：前端即使自報 actor 字段也不採信（DTO 亦不接收）。
        Long actorUserId = currentUserIdSupplier.currentUserId();
        row.setActorUserId(actorUserId);
        row.setActorUsername(actorUserId == null ? null : usernameOf(actorUserId));
        row.setContentSource("CLIENT_REPORTED");
        row.setCreatedBy(actorUserId);
        row.setUpdatedBy(actorUserId);
        auditMapper.insert(row);
        return toAuditDto(row);
    }

    private String usernameOf(long userId) {
        var user = userMapper.selectById(userId);
        return user == null ? null : user.getUsername();
    }

    private AuditDto toAuditDto(AdminIntentAuditEntity e) {
        return new AuditDto(
                e.getId(),
                e.getAction(),
                e.getDetail(),
                e.getCreatedAt(),
                e.getActorUserId(),
                e.getActorUsername(),
                e.getContentSource() == null ? "CLIENT_REPORTED" : e.getContentSource());
    }

    @Override
    public List<AuditDto> listAudit(int limit) {
        int capped = Math.max(1, Math.min(limit, 200));
        return auditMapper
                .selectList(new LambdaQueryWrapper<AdminIntentAuditEntity>()
                        .orderByDesc(AdminIntentAuditEntity::getId)
                        .last("LIMIT " + capped))
                .stream()
                .map(this::toAuditDto)
                .toList();
    }
}
