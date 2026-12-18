package com.mywebsite.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mywebsite.admin.constant.AdminAgentMessageKeys;
import com.mywebsite.admin.dto.AdminAiConversationDtos.AdminAiConversationListItemDto;
import com.mywebsite.admin.dto.AdminAiConversationDtos.AdminAiConversationListQuery;
import com.mywebsite.admin.dto.AdminAiConversationDtos.AdminAiMessageDto;
import com.mywebsite.admin.dto.AdminAiConversationDtos.AdminAiTurnTraceDto;
import com.mywebsite.admin.entity.AdminAiConversationEntity;
import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.entity.AdminAiMessageEntity;
import com.mywebsite.admin.mapper.AdminAiConversationMapper;
import com.mywebsite.admin.mapper.AdminAiMessageMapper;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.service.AdminAiConversationService;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.common.page.PageResult;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.agent.dto.AgentRunMeta;
import com.mywebsite.agent.dto.AgentTraceIoLimiter;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

@Service
public class AdminAiConversationServiceImpl implements AdminAiConversationService {

    private static final Logger log = LoggerFactory.getLogger(AdminAiConversationServiceImpl.class);

    private static final int DEFAULT_PAGE_NUM = 1;
    private static final int DEFAULT_PAGE_SIZE = 20;
    private static final int MAX_PAGE_SIZE = 100;
    /** 与 agent-app 会话标题上限一致（首条用户消息截断）。 */
    private static final int PREVIEW_TITLE_MAX_LENGTH = 60;

    private final AdminAiConversationMapper conversationMapper;
    private final AdminAiMessageMapper messageMapper;
    private final AdminAgentMapper adminAgentMapper;
    private final ObjectMapper objectMapper;
    /** 落库前 Trace 节点 I/O 单字段 / 整树字符上限（V4 BE-1d 兜底，见 AgentTraceIoLimiter）。 */
    private final int traceIoMaxChars;
    private final int traceIoMaxTotalChars;

    public AdminAiConversationServiceImpl(
            AdminAiConversationMapper conversationMapper,
            AdminAiMessageMapper messageMapper,
            AdminAgentMapper adminAgentMapper,
            ObjectMapper objectMapper,
            @Value("${mywebsite.agent.trace-io-max-chars:4000}") int traceIoMaxChars,
            @Value("${mywebsite.agent.trace-io-max-total-chars:64000}") int traceIoMaxTotalChars) {
        this.conversationMapper = conversationMapper;
        this.messageMapper = messageMapper;
        this.adminAgentMapper = adminAgentMapper;
        this.objectMapper = objectMapper;
        this.traceIoMaxChars = traceIoMaxChars;
        this.traceIoMaxTotalChars = traceIoMaxTotalChars;
    }

    @Override
    public PageResult<AdminAiConversationListItemDto> listConversations(
            long agentId, AdminAiConversationListQuery query) {
        AdminAgentEntity agent = requireSite(agentId);
        int pageNum = query != null && query.pageNum() != null ? query.pageNum() : DEFAULT_PAGE_NUM;
        int pageSize = query != null && query.pageSize() != null
                ? Math.min(query.pageSize(), MAX_PAGE_SIZE)
                : DEFAULT_PAGE_SIZE;

        String source = query != null ? query.source() : null;
        if (StringUtils.hasText(source)
                && !AdminAiConversationEntity.SOURCE_PORTAL.equals(source)
                && !AdminAiConversationEntity.SOURCE_ADMIN_PREVIEW.equals(source)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
        OffsetDateTime startTime = query != null ? query.startTime() : null;
        OffsetDateTime endTime = query != null ? query.endTime() : null;
        if (startTime != null && endTime != null && startTime.isAfter(endTime)) {
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
        LambdaQueryWrapper<AdminAiConversationEntity> wrapper =
                new LambdaQueryWrapper<AdminAiConversationEntity>()
                        .eq(AdminAiConversationEntity::getAgentId, agentId)
                        .eq(StringUtils.hasText(source), AdminAiConversationEntity::getSource, source)
                        .eq(
                                query != null && query.userId() != null,
                                AdminAiConversationEntity::getAgentUserId,
                                query != null ? query.userId() : null)
                        .ge(startTime != null, AdminAiConversationEntity::getLastMessageAt, startTime)
                        .le(endTime != null, AdminAiConversationEntity::getLastMessageAt, endTime)
                        .orderByDesc(AdminAiConversationEntity::getLastMessageAt)
                        .orderByDesc(AdminAiConversationEntity::getId);
        Page<AdminAiConversationEntity> page =
                conversationMapper.selectPage(new Page<>(pageNum, pageSize), wrapper);
        Map<Long, AgentRunMeta> lastRunByConversation = lastRunMetaByConversation(agentId, page.getRecords());
        return new PageResult<>(
                page.getRecords().stream()
                        .map(entity -> toListItem(entity, agent.getAgentName(), lastRunByConversation.get(entity.getId())))
                        .toList(),
                page.getTotal(),
                (int) page.getCurrent(),
                (int) page.getSize());
    }

    @Override
    public List<AdminAiMessageDto> listMessages(long agentId, long conversationId) {
        return selectConversationMessages(agentId, conversationId).stream()
                .map(this::toMessage)
                .toList();
    }

    @Override
    public List<AdminAiTurnTraceDto> listTraces(long agentId, long conversationId) {
        return selectConversationMessages(agentId, conversationId).stream()
                .filter(message -> AdminAiMessageEntity.ROLE_ASSISTANT.equals(message.getRole()))
                .map(message -> {
                    AgentRunMeta meta = readAgentMeta(message);
                    return meta == null || meta.trace() == null
                            ? null
                            : new AdminAiTurnTraceDto(message.getId(), message.getCreatedAt(), meta.trace());
                })
                .filter(java.util.Objects::nonNull)
                .toList();
    }

    private List<AdminAiMessageEntity> selectConversationMessages(long agentId, long conversationId) {
        requireSite(agentId);
        AdminAiConversationEntity conversation = conversationMapper.selectById(conversationId);
        if (conversation == null || !Long.valueOf(agentId).equals(conversation.getAgentId())) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        return messageMapper.selectList(new LambdaQueryWrapper<AdminAiMessageEntity>()
                .eq(AdminAiMessageEntity::getConversationId, conversationId)
                .eq(AdminAiMessageEntity::getAgentId, agentId)
                .orderByAsc(AdminAiMessageEntity::getId));
    }

    @Override
    @Transactional
    public void softDeleteByAgentId(long agentId) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        List<AdminAiMessageEntity> messages = messageMapper.selectList(
                new LambdaQueryWrapper<AdminAiMessageEntity>().eq(AdminAiMessageEntity::getAgentId, agentId));
        for (AdminAiMessageEntity message : messages) {
            message.setDeletedAt(now);
            messageMapper.updateById(message);
            messageMapper.deleteById(message.getId());
        }
        List<AdminAiConversationEntity> conversations = conversationMapper.selectList(
                new LambdaQueryWrapper<AdminAiConversationEntity>()
                        .eq(AdminAiConversationEntity::getAgentId, agentId));
        for (AdminAiConversationEntity conversation : conversations) {
            conversation.setDeletedAt(now);
            conversationMapper.updateById(conversation);
            conversationMapper.deleteById(conversation.getId());
        }
    }

    @Override
    public void requirePreviewConversation(long agentId, long conversationId) {
        loadPreviewConversation(agentId, conversationId);
    }

    @Override
    @Transactional
    public long recordPreviewExchange(
            long agentId, Long conversationId, String userMessage, String reply, AgentRunMeta runMeta) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        AdminAiConversationEntity conversation;
        if (conversationId == null) {
            conversation = new AdminAiConversationEntity();
            conversation.setAgentId(agentId);
            conversation.setSource(AdminAiConversationEntity.SOURCE_ADMIN_PREVIEW);
            conversation.setTitle(truncateTitle(userMessage));
            conversation.setLastMessageAt(now);
            conversationMapper.insert(conversation);
        } else {
            conversation = loadPreviewConversation(agentId, conversationId);
            conversation.setLastMessageAt(now);
            conversationMapper.updateById(conversation);
        }
        insertMessage(conversation, AdminAiMessageEntity.ROLE_USER, userMessage, null);
        // 先落 ASSISTANT 再回填 trace.conversationId / assistantMessageId（契约预留字段）。
        AdminAiMessageEntity assistant = insertMessage(
                conversation,
                AdminAiMessageEntity.ROLE_ASSISTANT,
                reply,
                writeRunMeta(withTraceRefs(runMeta, conversation.getId(), null)));
        if (runMeta != null && runMeta.trace() != null && assistant.getId() != null) {
            String withIds = writeRunMeta(withTraceRefs(runMeta, conversation.getId(), assistant.getId()));
            if (withIds != null) {
                assistant.setAgentMeta(withIds);
                messageMapper.updateById(assistant);
            }
        }
        return conversation.getId();
    }

    private AdminAiConversationEntity loadPreviewConversation(long agentId, long conversationId) {
        AdminAiConversationEntity conversation = conversationMapper.selectById(conversationId);
        if (conversation == null
                || !Long.valueOf(agentId).equals(conversation.getAgentId())
                || !AdminAiConversationEntity.SOURCE_ADMIN_PREVIEW.equals(conversation.getSource())) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        return conversation;
    }

    private AdminAiMessageEntity insertMessage(
            AdminAiConversationEntity conversation, String role, String content, String agentMeta) {
        AdminAiMessageEntity message = new AdminAiMessageEntity();
        message.setConversationId(conversation.getId());
        message.setAgentId(conversation.getAgentId());
        message.setRole(role);
        message.setContent(content);
        message.setAgentMeta(agentMeta);
        messageMapper.insert(message);
        return message;
    }

    /** Preview 落库：把会话 / 助手消息 id 写进 trace（Python 常缺省），并兜底限长节点 I/O。无 trace 时原样返回。 */
    private AgentRunMeta withTraceRefs(AgentRunMeta runMeta, Long conversationId, Long assistantMessageId) {
        if (runMeta == null || runMeta.trace() == null) {
            return runMeta;
        }
        String cid = conversationId == null ? runMeta.trace().conversationId() : String.valueOf(conversationId);
        String mid =
                assistantMessageId == null ? runMeta.trace().assistantMessageId() : String.valueOf(assistantMessageId);
        return new AgentRunMeta(
                runMeta.usage(),
                runMeta.tools(),
                runMeta.skillsApplied(),
                runMeta.searches(),
                runMeta.model(),
                runMeta.requestedModel(),
                runMeta.mode(),
                runMeta.citations(),
                AgentTraceIoLimiter.limit(
                        runMeta.trace().withRefs(cid, mid), traceIoMaxChars, traceIoMaxTotalChars),
                runMeta.bundle());
    }

    /** 观测数据序列化失败不得让已成功的一轮回滚：记日志后存 NULL（与 agent-app 同口径）。 */
    private String writeRunMeta(AgentRunMeta runMeta) {
        if (runMeta == null || runMeta.equals(AgentRunMeta.EMPTY)) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(runMeta);
        } catch (JsonProcessingException ex) {
            log.warn("Failed to serialize preview agent run meta, stored as null", ex);
            return null;
        }
    }

    private static String truncateTitle(String message) {
        String trimmed = message.trim();
        return trimmed.length() <= PREVIEW_TITLE_MAX_LENGTH ? trimmed : trimmed.substring(0, PREVIEW_TITLE_MAX_LENGTH);
    }

    private AdminAgentEntity requireSite(long agentId) {
        AdminAgentEntity agent = adminAgentMapper.selectById(agentId);
        if (agent == null) {
            throw new BusinessException(ErrorCode.NOT_FOUND.getCode(), AdminAgentMessageKeys.AGENT_NOT_FOUND);
        }
        return agent;
    }

    /** 本頁會話最近一輪 ASSISTANT 的 agentMeta（一次批量查，id 降序取首見）；無元數據不入表。 */
    private Map<Long, AgentRunMeta> lastRunMetaByConversation(
            long agentId, List<AdminAiConversationEntity> conversations) {
        if (conversations.isEmpty()) {
            return Map.of();
        }
        List<Long> conversationIds = conversations.stream().map(AdminAiConversationEntity::getId).toList();
        List<AdminAiMessageEntity> messages = messageMapper.selectList(
                new LambdaQueryWrapper<AdminAiMessageEntity>()
                        .eq(AdminAiMessageEntity::getAgentId, agentId)
                        .in(AdminAiMessageEntity::getConversationId, conversationIds)
                        .eq(AdminAiMessageEntity::getRole, AdminAiMessageEntity.ROLE_ASSISTANT)
                        .orderByDesc(AdminAiMessageEntity::getId));
        Map<Long, AgentRunMeta> result = new HashMap<>();
        java.util.Set<Long> seen = new HashSet<>();
        for (AdminAiMessageEntity message : messages) {
            // 只認最近一輪：最新助手消息無 meta 時狀態/耗時/模型為未知，不回退更早輪次冒充。
            if (!seen.add(message.getConversationId())) {
                continue;
            }
            AgentRunMeta meta = readAgentMeta(message);
            if (meta != null) {
                result.put(message.getConversationId(), meta);
            }
        }
        return result;
    }

    private static AdminAiConversationListItemDto toListItem(
            AdminAiConversationEntity entity, String agentName, AgentRunMeta lastRun) {
        return new AdminAiConversationListItemDto(
                entity.getId(),
                entity.getAgentId(),
                agentName,
                entity.getAgentUserId(),
                entity.getSource(),
                entity.getTitle(),
                entity.getLastMessageAt(),
                entity.getCreatedAt(),
                lastRun != null && lastRun.trace() != null ? lastRun.trace().status() : null,
                lastRun != null && lastRun.trace() != null ? lastRun.trace().durationMs() : null,
                lastRun != null ? lastRun.model() : null);
    }

    private AdminAiMessageDto toMessage(AdminAiMessageEntity entity) {
        return new AdminAiMessageDto(
                entity.getId(),
                entity.getRole(),
                entity.getContent(),
                entity.getCreatedAt(),
                readAgentMeta(entity));
    }

    /** 观测数据损坏不影响会话浏览：忽略并记日志。 */
    private AgentRunMeta readAgentMeta(AdminAiMessageEntity entity) {
        if (!StringUtils.hasText(entity.getAgentMeta())) {
            return null;
        }
        try {
            return objectMapper
                    .readerFor(AgentRunMeta.class)
                    .without(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
                    .readValue(entity.getAgentMeta());
        } catch (JsonProcessingException ex) {
            log.warn("agent_ai_message {} has malformed agent_meta, ignored", entity.getId(), ex);
            return null;
        }
    }
}
