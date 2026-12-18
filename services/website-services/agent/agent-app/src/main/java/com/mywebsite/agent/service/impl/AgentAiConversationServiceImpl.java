package com.mywebsite.agent.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mywebsite.agent.dto.AgentAttachmentDto;
import com.mywebsite.agent.dto.AgentChatHistoryMessage;
import com.mywebsite.agent.dto.AgentCitation;
import com.mywebsite.agent.dto.AgentPromptProfile;
import com.mywebsite.agent.dto.AgentRunMeta;
import com.mywebsite.agent.dto.AgentTodoItem;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.agent.dto.AgentAiAttachmentDto;
import com.mywebsite.agent.dto.AgentAiConversationDto;
import com.mywebsite.agent.dto.AgentAiConversationRenameRequestDto;
import com.mywebsite.agent.dto.AgentAiMessageDto;
import com.mywebsite.agent.dto.AgentAiSearchHitDto;
import com.mywebsite.agent.dto.AgentAiShareDto;
import com.mywebsite.agent.dto.AgentAiSharedConversationDto;
import com.mywebsite.agent.entity.AgentAiConversationEntity;
import com.mywebsite.agent.entity.AgentAiConversationShareEntity;
import com.mywebsite.agent.entity.AgentAiMessageEntity;
import com.mywebsite.agent.entity.AgentEntity;
import com.mywebsite.agent.dto.AgentRuntimeBundle;
import com.mywebsite.agent.mapper.AgentAiConversationMapper;
import com.mywebsite.agent.mapper.AgentAiConversationShareMapper;
import com.mywebsite.agent.mapper.AgentAiMessageMapper;
import com.mywebsite.agent.mapper.AgentMapper;
import com.mywebsite.agent.service.AgentAiConversationService;
import com.mywebsite.agent.service.AgentLiveRuntimeBundleService;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

@Service
public class AgentAiConversationServiceImpl implements AgentAiConversationService {

    /** 每次 chat 携带的最大历史条数（含 USER/ASSISTANT），控制上下文成本。 */
    private static final int HISTORY_LIMIT = 20;

    /** 历史重播带给模型的图片张数上限。按消息 id（追加顺序）从新到旧计数。 */
    private static final int HISTORY_IMAGE_LIMIT = 4;

    /** 文字为空且图片已超出重播上限时的占位，避免送出空 content。 */
    private static final String DROPPED_IMAGE_PLACEHOLDER = "[图片]";
    private static final String DROPPED_DOCUMENT_PLACEHOLDER = "[文件]";

    /** 与 {@link AgentAiConversationRenameRequestDto#TITLE_MAX_LENGTH} 同一上限：生成标题截断，重命名由 DTO 拒绝更长值。 */
    private static final int TITLE_MAX_LENGTH = AgentAiConversationRenameRequestDto.TITLE_MAX_LENGTH;
    private static final int CONVERSATION_LIST_LIMIT = 50;

    private static final Logger log = LoggerFactory.getLogger(AgentAiConversationServiceImpl.class);

    private static final SecureRandom SHARE_TOKEN_RANDOM = new SecureRandom();

    private final AgentAiConversationMapper conversationMapper;
    private final AgentAiMessageMapper messageMapper;
    private final AgentMapper agentMapper;
    private final AgentAiConversationShareMapper shareMapper;
    private final AgentLiveRuntimeBundleService liveRuntimeBundleService;
    private final ObjectMapper objectMapper;

    public AgentAiConversationServiceImpl(
            AgentAiConversationMapper conversationMapper,
            AgentAiMessageMapper messageMapper,
            AgentMapper agentMapper,
            AgentAiConversationShareMapper shareMapper,
            AgentLiveRuntimeBundleService liveRuntimeBundleService,
            ObjectMapper objectMapper) {
        this.conversationMapper = conversationMapper;
        this.messageMapper = messageMapper;
        this.agentMapper = agentMapper;
        this.shareMapper = shareMapper;
        this.liveRuntimeBundleService = liveRuntimeBundleService;
        this.objectMapper = objectMapper;
    }

    @Override
    public ChatPreparation prepare(long agentId, long agentUserId, String conversationIdOrNull) {
        AgentAiConversationEntity conversation;
        List<AgentChatHistoryMessage> history;
        if (StringUtils.hasText(conversationIdOrNull)) {
            conversation = requireOwnConversation(agentId, agentUserId, parseId(conversationIdOrNull));
            history = loadHistory(conversation.getId());
        } else {
            conversation = new AgentAiConversationEntity();
            conversation.setAgentId(agentId);
            conversation.setAgentUserId(agentUserId);
            history = List.of();
        }
        // 拍板 B：有 live 修订则正式对话读冻结快照；无 live 兼容读工作副本。
        java.util.Optional<AgentLiveRuntimeBundleService.LiveBundle> live = liveRuntimeBundleService.findLive(agentId);
        if (live.isPresent()) {
            AgentRuntimeBundle bundle = live.get().bundle();
            return new ChatPreparation(
                    conversation,
                    history,
                    toPromptProfile(bundle),
                    readTodos(conversation),
                    // #296：OFF 关闭、APPROVAL 无批准通道不注册（不静默放行）；
                    // 全被阻断时下发显式空集，绝不回落进程默认（审查 H1）
                    explicitSkillIds(
                            bundle.defaultSkillIds(),
                            com.mywebsite.agent.dto.AgentToolPermissionModes.runnableSkills(
                                    bundle.defaultSkillIds(), bundle.toolPermissionModes())),
                    live.get().toRunBundle(),
                    com.mywebsite.agent.dto.AgentToolPermissionModes.blockedSkillIds(
                            bundle.toolPermissionModes()));
        }
        AgentEntity agent = agentMapper.selectById(agentId);
        return new ChatPreparation(
                conversation,
                history,
                toPromptProfile(agent),
                readTodos(conversation),
                ownSkillIds(agent),
                AgentRunMeta.Bundle.workingCopy(),
                com.mywebsite.agent.dto.AgentToolPermissionModes.blockedSkillIds(
                        readToolPermissionModes(agent)));
    }

    @Override
    @Transactional
    public void recordExchange(
            AgentAiConversationEntity conversation,
            String userMessage,
            String reply,
            List<AgentTodoItem> todos,
            AgentRunMeta runMeta) {
        recordExchange(conversation, userMessage, reply, todos, runMeta, null);
    }

    @Override
    @Transactional
    public void recordExchange(
            AgentAiConversationEntity conversation,
            String userMessage,
            String reply,
            List<AgentTodoItem> todos,
            AgentRunMeta runMeta,
            List<AgentAttachmentDto> userAttachments) {
        recordExchange(conversation, userMessage, reply, todos, runMeta, userAttachments, null);
    }

    @Override
    @Transactional
    public void recordExchange(
            AgentAiConversationEntity conversation,
            String userMessage,
            String reply,
            List<AgentTodoItem> todos,
            AgentRunMeta runMeta,
            List<AgentAttachmentDto> userAttachments,
            List<AgentCitation> citations) {
        recordExchange(conversation, userMessage, reply, todos, runMeta, userAttachments, citations, null, null);
    }

    @Override
    @Transactional
    public void recordExchange(
            AgentAiConversationEntity conversation,
            String userMessage,
            String reply,
            List<AgentTodoItem> todos,
            AgentRunMeta runMeta,
            List<AgentAttachmentDto> userAttachments,
            List<AgentCitation> citations,
            String requestedModelSpec,
            String mode) {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        conversation.setAgentTodos(writeTodos(todos));
        if (conversation.getId() == null) {
            conversation.setTitle(truncateTitle(userMessage));
            conversation.setLastMessageAt(now);
            conversationMapper.insert(conversation);
        } else {
            conversation.setLastMessageAt(now);
            conversationMapper.updateById(conversation);
        }
        insertMessage(conversation, AgentAiMessageEntity.ROLE_USER, userMessage, null, writeAttachments(userAttachments));
        insertMessage(
                conversation,
                AgentAiMessageEntity.ROLE_ASSISTANT,
                reply,
                writeAgentMeta(withAttribution(runMeta, requestedModelSpec, mode), citations),
                null);
    }

    @Override
    public List<AgentAiConversationDto> listConversations(long agentId, long agentUserId) {
        List<AgentAiConversationEntity> conversations = conversationMapper.selectList(
                new LambdaQueryWrapper<AgentAiConversationEntity>()
                        .eq(AgentAiConversationEntity::getAgentId, agentId)
                        .eq(AgentAiConversationEntity::getAgentUserId, agentUserId)
                        .orderByDesc(AgentAiConversationEntity::getLastMessageAt)
                        .last("LIMIT " + CONVERSATION_LIST_LIMIT));
        return conversations.stream().map(AgentAiConversationServiceImpl::toDto).toList();
    }

    @Override
    public List<AgentAiMessageDto> listMessages(long agentId, long agentUserId, long conversationId) {
        requireOwnConversation(agentId, agentUserId, conversationId);
        return messageMapper
                .selectList(new LambdaQueryWrapper<AgentAiMessageEntity>()
                        .eq(AgentAiMessageEntity::getConversationId, conversationId)
                        .orderByAsc(AgentAiMessageEntity::getId))
                .stream()
                .map(m -> new AgentAiMessageDto(
                        m.getId(),
                        m.getRole(),
                        m.getContent(),
                        m.getCreatedAt(),
                        readPublicAttachments(m),
                        readCitations(m),
                        readProcess(m),
                        readRequestedModel(m)))
                .toList();
    }

    @Override
    public AgentAiConversationDto renameConversation(
            long agentId, long agentUserId, long conversationId, String title) {
        AgentAiConversationEntity conversation = requireOwnConversation(agentId, agentUserId, conversationId);
        conversation.setTitle(title.trim());
        conversationMapper.updateById(conversation);
        return toDto(conversation);
    }

    @Override
    @Transactional
    public void deleteConversation(long agentId, long agentUserId, long conversationId) {
        requireOwnConversation(agentId, agentUserId, conversationId);
        messageMapper.deleteByConversationId(conversationId);
        conversationMapper.deleteByIdPhysical(conversationId);
    }

    @Override
    @Transactional
    public void truncateMessages(long agentId, long agentUserId, long conversationId, long fromMessageId) {
        AgentAiConversationEntity conversation = requireOwnConversation(agentId, agentUserId, conversationId);
        AgentAiMessageEntity target = messageMapper.selectById(fromMessageId);
        if (target == null || !Objects.equals(target.getConversationId(), conversationId)) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        int deleted = messageMapper.deleteFromMessage(conversationId, fromMessageId);
        if (deleted <= 0) {
            return;
        }
        List<AgentAiMessageEntity> latest = messageMapper.selectList(
                new LambdaQueryWrapper<AgentAiMessageEntity>()
                        .eq(AgentAiMessageEntity::getConversationId, conversationId)
                        .orderByDesc(AgentAiMessageEntity::getId)
                        .last("LIMIT 1"));
        conversation.setLastMessageAt(
                latest.isEmpty() ? conversation.getCreatedAt() : latest.get(0).getCreatedAt());
        conversation.setAgentTodos(null);
        conversationMapper.updateById(conversation);
    }

    @Override
    @Transactional
    public AgentAiShareDto createOrRefreshShare(long agentId, long agentUserId, long conversationId) {
        AgentAiConversationEntity conversation = requireOwnConversation(agentId, agentUserId, conversationId);
        String snapshot = buildShareSnapshot(conversation);
        AgentAiConversationShareEntity existing = findShare(conversationId);
        if (existing != null) {
            existing.setSnapshot(snapshot);
            shareMapper.updateById(existing);
            return new AgentAiShareDto(existing.getToken());
        }
        AgentAiConversationShareEntity share = new AgentAiConversationShareEntity();
        share.setConversationId(conversationId);
        share.setAgentId(agentId);
        share.setAgentUserId(agentUserId);
        share.setToken(generateShareToken());
        share.setSnapshot(snapshot);
        shareMapper.insert(share);
        return new AgentAiShareDto(share.getToken());
    }

    @Override
    public AgentAiShareDto getShare(long agentId, long agentUserId, long conversationId) {
        requireOwnConversation(agentId, agentUserId, conversationId);
        AgentAiConversationShareEntity share = findShare(conversationId);
        return share == null ? null : new AgentAiShareDto(share.getToken());
    }

    @Override
    @Transactional
    public void revokeShare(long agentId, long agentUserId, long conversationId) {
        requireOwnConversation(agentId, agentUserId, conversationId);
        shareMapper.deleteByConversationId(conversationId);
    }

    @Override
    public AgentAiSharedConversationDto getSharedConversation(String token) {
        if (!StringUtils.hasText(token)) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        AgentAiConversationShareEntity share = shareMapper.selectOne(
                new LambdaQueryWrapper<AgentAiConversationShareEntity>()
                        .eq(AgentAiConversationShareEntity::getToken, token.trim())
                        .last("LIMIT 1"));
        if (share == null) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        try {
            return objectMapper.readValue(share.getSnapshot(), AgentAiSharedConversationDto.class);
        } catch (JsonProcessingException ex) {
            log.warn("agent ai conversation share {} has malformed snapshot, treated as gone", share.getId(), ex);
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
    }

    @Override
    public List<AgentAiSearchHitDto> searchConversations(long agentId, long agentUserId, String query) {
        String trimmed = query == null ? "" : query.trim();
        if (trimmed.isEmpty()) {
            return List.of();
        }
        List<Long> conversationIds = conversationMapper
                .selectList(new LambdaQueryWrapper<AgentAiConversationEntity>()
                        .select(AgentAiConversationEntity::getId)
                        .eq(AgentAiConversationEntity::getAgentId, agentId)
                        .eq(AgentAiConversationEntity::getAgentUserId, agentUserId))
                .stream()
                .map(AgentAiConversationEntity::getId)
                .toList();
        if (conversationIds.isEmpty()) {
            return List.of();
        }
        String pattern = likePattern(trimmed);
        List<AgentAiMessageEntity> hits = messageMapper.selectList(
                new LambdaQueryWrapper<AgentAiMessageEntity>()
                        .in(AgentAiMessageEntity::getConversationId, conversationIds)
                        .apply("content ILIKE {0} ESCAPE '\\'", pattern)
                        .orderByDesc(AgentAiMessageEntity::getId)
                        .last("LIMIT 30"));
        if (hits.isEmpty()) {
            return List.of();
        }
        Map<Long, String> titles = conversationMapper
                .selectBatchIds(
                        hits.stream().map(AgentAiMessageEntity::getConversationId).collect(Collectors.toSet()))
                .stream()
                .collect(Collectors.toMap(
                        AgentAiConversationEntity::getId,
                        c -> c.getTitle() == null ? "" : c.getTitle(),
                        (a, b) -> a));
        return hits.stream()
                .map(m -> new AgentAiSearchHitDto(
                        m.getConversationId(),
                        titles.getOrDefault(m.getConversationId(), ""),
                        m.getId(),
                        m.getRole(),
                        snippet(m.getContent(), trimmed),
                        m.getCreatedAt()))
                .toList();
    }

    /** LIKE 模式：转义反斜杠与通配符后包裹 %，与 SQL 的 ESCAPE '\' 对应。 */
    static String likePattern(String trimmedQuery) {
        return "%"
                + trimmedQuery.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
                + "%";
    }

    /** 围绕首个命中位置截取 ±30 字摘要（空白折叠）；找不到时退化为开头 60 字。 */
    private static String snippet(String content, String query) {
        if (content == null) {
            return "";
        }
        int index = content.toLowerCase().indexOf(query.toLowerCase());
        if (index < 0) {
            return content.length() > 60 ? content.substring(0, 60) + "…" : content;
        }
        int start = Math.max(0, index - 30);
        int end = Math.min(content.length(), index + query.length() + 30);
        String part = content.substring(start, end).replaceAll("\\s+", " ");
        return (start > 0 ? "…" : "") + part + (end < content.length() ? "…" : "");
    }

    private AgentAiConversationShareEntity findShare(long conversationId) {
        return shareMapper.selectOne(
                new LambdaQueryWrapper<AgentAiConversationShareEntity>()
                        .eq(AgentAiConversationShareEntity::getConversationId, conversationId)
                        .last("LIMIT 1"));
    }

    private static String generateShareToken() {
        byte[] bytes = new byte[32];
        SHARE_TOKEN_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    /** 分享快照：只存正文与附件的计数/文件名——图片数据、引用与过程信息都不进分享。 */
    private String buildShareSnapshot(AgentAiConversationEntity conversation) {
        List<AgentAiMessageEntity> messages = messageMapper.selectList(
                new LambdaQueryWrapper<AgentAiMessageEntity>()
                        .eq(AgentAiMessageEntity::getConversationId, conversation.getId())
                        .orderByAsc(AgentAiMessageEntity::getId));
        Map<String, Object> root = new LinkedHashMap<>();
        root.put("title", conversation.getTitle());
        root.put("sharedAt", OffsetDateTime.now().toString());
        List<Map<String, Object>> items = new ArrayList<>();
        for (AgentAiMessageEntity message : messages) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("role", message.getRole());
            item.put("content", message.getContent());
            item.put("createdAt", message.getCreatedAt() == null ? null : message.getCreatedAt().toString());
            int imageCount = 0;
            List<String> documentNames = new ArrayList<>();
            List<AgentAiAttachmentDto> attachments = readPublicAttachments(message);
            if (attachments != null) {
                for (AgentAiAttachmentDto attachment : attachments) {
                    if ("DOCUMENT".equals(attachment.kind())) {
                        if (attachment.fileName() != null) {
                            documentNames.add(attachment.fileName());
                        }
                    } else {
                        imageCount += 1;
                    }
                }
            }
            item.put("imageCount", imageCount);
            item.put("documentNames", documentNames);
            items.add(item);
        }
        root.put("messages", items);
        try {
            return objectMapper.writeValueAsString(root);
        } catch (JsonProcessingException ex) {
            throw new BusinessException(ErrorCode.SYSTEM_ERROR);
        }
    }

    private AgentAiConversationEntity requireOwnConversation(long agentId, long agentUserId, long conversationId) {
        AgentAiConversationEntity conversation = conversationMapper.selectById(conversationId);
        // 跨站/跨用户统一 404，不泄露归属
        if (conversation == null
                || !Objects.equals(conversation.getAgentId(), agentId)
                || !Objects.equals(conversation.getAgentUserId(), agentUserId)) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        return conversation;
    }

    private List<AgentChatHistoryMessage> loadHistory(long conversationId) {
        List<AgentAiMessageEntity> latest = messageMapper.selectList(
                new LambdaQueryWrapper<AgentAiMessageEntity>()
                        .eq(AgentAiMessageEntity::getConversationId, conversationId)
                        .orderByDesc(AgentAiMessageEntity::getId)
                        .last("LIMIT " + HISTORY_LIMIT));
        List<AgentAiMessageEntity> chronological = latest.stream()
                .sorted(Comparator.comparing(AgentAiMessageEntity::getId))
                .toList();
        HistoryReplay replay = replayAttachments(chronological);
        return chronological.stream().map(message -> toHistoryMessage(message, replay)).toList();
    }

    private record HistoryReplay(Map<Long, List<AgentAttachmentDto>> attachments, Set<Long> documentTurns) {}

    /**
     * 全历史最多保留最近 {@link #HISTORY_IMAGE_LIMIT} 张。同一条消息放不下时保留列表前缀，其余丢掉。
     * 文档描述符不回放，只记下轮次 id，供无文字的文档轮在历史里用文件占位符保轮。
     */
    private HistoryReplay replayAttachments(List<AgentAiMessageEntity> chronological) {
        Map<Long, List<AgentAttachmentDto>> replay = new HashMap<>();
        Set<Long> documentTurns = new HashSet<>();
        int remaining = HISTORY_IMAGE_LIMIT;
        for (int i = chronological.size() - 1; i >= 0; i--) {
            AgentAiMessageEntity message = chronological.get(i);
            if (!AgentAiMessageEntity.ROLE_USER.equals(message.getRole())) {
                continue;
            }
            StoredAttachments stored = readStoredAttachments(message);
            if (!stored.present()) {
                continue;
            }
            if (stored.hasDocuments()) {
                documentTurns.add(message.getId());
            }
            if (stored.items().isEmpty() || remaining <= 0) {
                replay.put(message.getId(), List.of());
                continue;
            }
            if (stored.items().size() <= remaining) {
                replay.put(message.getId(), stored.items());
                remaining -= stored.items().size();
            } else {
                replay.put(message.getId(), List.copyOf(stored.items().subList(0, remaining)));
                remaining = 0;
            }
        }
        return new HistoryReplay(replay, documentTurns);
    }

    private AgentChatHistoryMessage toHistoryMessage(AgentAiMessageEntity message, HistoryReplay replay) {
        String content = message.getContent() == null ? "" : message.getContent();
        if (!AgentAiMessageEntity.ROLE_USER.equals(message.getRole())
                || !replay.attachments().containsKey(message.getId())) {
            return new AgentChatHistoryMessage(message.getRole(), content);
        }
        List<AgentAttachmentDto> kept = replay.attachments().get(message.getId());
        if (kept.isEmpty()) {
            if (!StringUtils.hasText(content)) {
                content = replay.documentTurns().contains(message.getId())
                        ? DROPPED_DOCUMENT_PLACEHOLDER
                        : DROPPED_IMAGE_PLACEHOLDER;
            }
            return new AgentChatHistoryMessage(message.getRole(), content);
        }
        return new AgentChatHistoryMessage(message.getRole(), content, kept);
    }

    private StoredAttachments readStoredAttachments(AgentAiMessageEntity message) {
        String raw = message.getAttachments();
        if (!StringUtils.hasText(raw)) {
            return StoredAttachments.none();
        }
        try {
            AgentAttachmentDto[] parsed = objectMapper.readValue(raw, AgentAttachmentDto[].class);
            List<AgentAttachmentDto> items = new ArrayList<>();
            boolean hasDocuments = false;
            if (parsed != null) {
                for (AgentAttachmentDto item : parsed) {
                    if (item == null) {
                        continue;
                    }
                    if (AgentAttachmentDto.KIND_DOCUMENT.equals(item.kind())) {
                        hasDocuments = true;
                        continue;
                    }
                    if (StringUtils.hasText(item.mediaType()) && StringUtils.hasText(item.data())) {
                        items.add(item);
                    }
                }
            }
            return new StoredAttachments(true, List.copyOf(items), hasDocuments);
        } catch (JsonProcessingException ex) {
            log.warn("agent ai message {} has malformed attachments, ignored", message.getId(), ex);
            return new StoredAttachments(true, List.of(), false);
        }
    }

    private List<AgentAiAttachmentDto> readPublicAttachments(AgentAiMessageEntity message) {
        if (!AgentAiMessageEntity.ROLE_USER.equals(message.getRole()) || !StringUtils.hasText(message.getAttachments())) {
            return null;
        }
        try {
            AgentAiAttachmentDto[] parsed = objectMapper.readValue(message.getAttachments(), AgentAiAttachmentDto[].class);
            if (parsed == null || parsed.length == 0) {
                return null;
            }
            List<AgentAiAttachmentDto> items = new ArrayList<>();
            for (AgentAiAttachmentDto item : parsed) {
                if (item != null) {
                    items.add(item);
                }
            }
            return items.isEmpty() ? null : List.copyOf(items);
        } catch (JsonProcessingException ex) {
            log.warn("agent ai message {} has malformed attachments, ignored", message.getId(), ex);
            return null;
        }
    }

    /**
     * Prompt 本地副本解析（Issue #214 UoW-4）：直接读 agent 行上的本地副本
     * （{@code prompt_system_prompt}／{@code prompt_temperature}，来源留痕
     * {@code prompt_template_id}）。回退口径定死：三者皆空（含 agent 行不存在）
     * 返回 null、不记日志——这是未配置的常态，与旧「无预设返回 null」逐字
     * 一致；任一非空即组装 profile，含 V70 从名称型预设拷出的「只有留痕、
     * prompt 与温度皆空」形态（旧解析下预设行存在同样返回非 null profile）。
     * 配置预设与旧表 {@code agent_ai_prompt_profile} 自本单起停读。
     */
    private static AgentPromptProfile toPromptProfile(AgentEntity agent) {
        if (agent == null
                || (agent.getPromptTemplateId() == null
                        && !StringUtils.hasText(agent.getPromptSystemPrompt())
                        && agent.getPromptTemperature() == null)) {
            return null;
        }
        Double temperature =
                agent.getPromptTemperature() == null ? null : agent.getPromptTemperature().doubleValue();
        return new AgentPromptProfile(agent.getPromptSystemPrompt(), temperature);
    }

    private static AgentPromptProfile toPromptProfile(AgentRuntimeBundle bundle) {
        if (bundle.promptTemplateId() == null
                && !StringUtils.hasText(bundle.systemPrompt())
                && bundle.temperature() == null) {
            return null;
        }
        Double temperature = bundle.temperature() == null ? null : bundle.temperature().doubleValue();
        return new AgentPromptProfile(bundle.systemPrompt(), temperature);
    }

    /**
     * agent 自有默认 skill 集（Issue #211 UoW-9 引入、#214 UoW-4 改读自有字段）：
     * {@code default_skill_ids} 是有序 JSON 数组文本，解析后原序透传——未知 id
     * 不在 Java 侧过滤，处置政策只有一个点（Python
     * {@code agent_skills_unknown_policy}）。无自有集、空集或脏 JSON 一律返回
     * null：请求 skills 字段缺席，Python env 默认兜底逐字不变；脏 JSON 记
     * warn，不拖垮对话主流程。
     */
    private List<String> ownSkillIds(AgentEntity agent) {
        if (agent == null || !StringUtils.hasText(agent.getDefaultSkillIds())) {
            return null;
        }
        try {
            List<String> parsed = objectMapper.readValue(
                    agent.getDefaultSkillIds(), new TypeReference<List<String>>() {});
            if (parsed == null) {
                return null;
            }
            // 保序去重：写侧（admin Prompt 配置）已规范化，读侧再兜一层——绕过管理面
            // 直写 DB 的重复 id 不原样重复下发执行层。
            List<String> skills =
                    new ArrayList<>(new LinkedHashSet<>(parsed.stream().filter(Objects::nonNull).toList()));
            List<String> runnable = com.mywebsite.agent.dto.AgentToolPermissionModes.runnableSkills(
                    skills, readToolPermissionModes(agent));
            // 原集非空但全被三态阻断：显式空集（审查 H1），不回落进程默认；
            // 原集本就为空：null，进程默认照旧
            if (runnable.isEmpty()) {
                return skills.isEmpty() ? null : List.of();
            }
            return List.copyOf(runnable);
        } catch (JsonProcessingException ex) {
            log.warn(
                    "agent {} has malformed default_skill_ids, treated as no default skills",
                    agent.getId(),
                    ex);
            return null;
        }
    }

    private java.util.Map<String, String> readToolPermissionModes(AgentEntity agent) {
        if (agent == null) {
            return java.util.Map.of();
        }
        String raw = agent.getToolPermissionModes();
        if (!StringUtils.hasText(raw)) {
            return java.util.Map.of();
        }
        try {
            java.util.Map<String, String> parsed = objectMapper.readValue(
                    raw, new TypeReference<java.util.Map<String, String>>() {});
            return com.mywebsite.agent.dto.AgentToolPermissionModes.normalize(parsed);
        } catch (JsonProcessingException ex) {
            // fail-closed（审查 H5）：权限字段损坏不得按全 RUN 放行
            log.warn("agent {} has malformed tool_permission_modes, blocking chat", agent.getId());
            throw new com.mywebsite.common.exception.BusinessException(
                    com.mywebsite.common.enums.ErrorCode.EXTERNAL_DEPENDENCY_BLOCKED);
        }
    }

    /** 原集非空而过滤后为空 = 全被阻断，下发显式空集；原集为空才 null（进程默认）。 */
    private static List<String> explicitSkillIds(List<String> original, List<String> runnable) {
        if (original == null || original.isEmpty()) {
            return ownSkillIds(runnable);
        }
        return runnable == null || runnable.isEmpty() ? List.of() : ownSkillIds(runnable);
    }

    private static List<String> ownSkillIds(List<String> skillIds) {
        if (skillIds == null || skillIds.isEmpty()) {
            return null;
        }
        List<String> skills =
                new ArrayList<>(new LinkedHashSet<>(skillIds.stream().filter(Objects::nonNull).toList()));
        return skills.isEmpty() ? null : List.copyOf(skills);
    }

    private List<AgentTodoItem> readTodos(AgentAiConversationEntity conversation) {
        String raw = conversation.getAgentTodos();
        if (!StringUtils.hasText(raw)) {
            return List.of();
        }
        try {
            return List.of(objectMapper.readValue(raw, AgentTodoItem[].class));
        } catch (JsonProcessingException ex) {
            // 脏快照不阻断聊天：按无 todo 继续，下一轮成功后被覆盖
            log.warn("agent ai conversation {} has malformed agent_todos, ignored", conversation.getId(), ex);
            return List.of();
        }
    }

    private String writeTodos(List<AgentTodoItem> todos) {
        if (todos == null || todos.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(todos);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize agent todos", ex);
        }
    }

    private String writeAttachments(List<AgentAttachmentDto> attachments) {
        if (attachments == null || attachments.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(attachments);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Failed to serialize chat attachments", ex);
        }
    }

    /**
     * citations 为空时原样返回 {@link #writeRunMeta}。非空时写入 {@code citations} 字段；
     * 已有 run meta 的键保留，观测数据仍可被按原结构读取。
     */
    private String writeAgentMeta(AgentRunMeta runMeta, List<AgentCitation> citations) {
        String meta = writeRunMeta(runMeta);
        if (citations == null || citations.isEmpty()) {
            return meta;
        }
        try {
            ObjectNode node =
                    meta == null ? objectMapper.createObjectNode() : objectMapper.readValue(meta, ObjectNode.class);
            node.set("citations", objectMapper.valueToTree(citations));
            return objectMapper.writeValueAsString(node);
        } catch (RuntimeException | JsonProcessingException ex) {
            log.warn("Failed to serialize citations into agent meta, kept previous payload", ex);
            return meta;
        }
    }

    /** 无 citations、空数组或 agentMeta 损坏时返回 null，不让消息列表失败。 */
    private List<AgentAiMessageDto.Citation> readCitations(AgentAiMessageEntity message) {
        if (!StringUtils.hasText(message.getAgentMeta())) {
            return null;
        }
        try {
            JsonNode root = objectMapper.readTree(message.getAgentMeta());
            if (root == null || !root.isObject()) {
                log.warn("agent ai message {} has malformed agent_meta citations, ignored", message.getId());
                return null;
            }
            JsonNode citations = root.get("citations");
            if (citations == null || citations.isNull()) {
                return null;
            }
            if (!citations.isArray()) {
                log.warn("agent ai message {} has malformed agent_meta citations, ignored", message.getId());
                return null;
            }
            AgentAiMessageDto.Citation[] parsed =
                    objectMapper.treeToValue(citations, AgentAiMessageDto.Citation[].class);
            if (parsed == null || parsed.length == 0) {
                return null;
            }
            List<AgentAiMessageDto.Citation> items = new ArrayList<>();
            for (AgentAiMessageDto.Citation item : parsed) {
                if (item != null) {
                    items.add(item);
                }
            }
            return items.isEmpty() ? null : List.copyOf(items);
        } catch (Exception ex) {
            log.warn("agent ai message {} has malformed agent_meta citations, ignored", message.getId(), ex);
            return null;
        }
    }

    /**
     * 过程摘要回放：读 agent_meta 顶层的 tools / searches（与实时事件同一白名单，
     * 只有工具名与成败、查询词与命中数）。两者皆空、缺失或损坏时返回 null，不让消息列表失败。
     * 旧消息没有 searches 时只回放 tools。
     */
    private AgentAiMessageDto.Process readProcess(AgentAiMessageEntity message) {
        if (!StringUtils.hasText(message.getAgentMeta())) {
            return null;
        }
        try {
            JsonNode root = objectMapper.readTree(message.getAgentMeta());
            if (root == null || !root.isObject()) {
                return null;
            }
            List<AgentAiMessageDto.Process.Tool> tools = new ArrayList<>();
            JsonNode toolsNode = root.get("tools");
            if (toolsNode != null && toolsNode.isArray()) {
                for (JsonNode item : toolsNode) {
                    if (item != null && item.isObject() && item.hasNonNull("name")) {
                        tools.add(new AgentAiMessageDto.Process.Tool(
                                item.path("name").asText(""), item.path("ok").asBoolean(false)));
                    }
                }
            }
            List<AgentAiMessageDto.Process.Search> searches = new ArrayList<>();
            JsonNode searchesNode = root.get("searches");
            if (searchesNode != null && searchesNode.isArray()) {
                for (JsonNode item : searchesNode) {
                    if (item != null && item.isObject()) {
                        searches.add(new AgentAiMessageDto.Process.Search(
                                item.path("query").asText(""), item.path("hitCount").asInt(0)));
                    }
                }
            }
            if (tools.isEmpty() && searches.isEmpty()) {
                return null;
            }
            return new AgentAiMessageDto.Process(List.copyOf(tools), List.copyOf(searches));
        } catch (Exception ex) {
            log.warn("agent ai message {} has malformed agent_meta process, ignored", message.getId(), ex);
            return null;
        }
    }

    /** 助手消息上当时请求的主用入口 spec。用户消息、旧数据或损坏的 meta 为 null。 */
    private String readRequestedModel(AgentAiMessageEntity message) {
        if (message == null || !"ASSISTANT".equals(message.getRole()) || !StringUtils.hasText(message.getAgentMeta())) {
            return null;
        }
        try {
            JsonNode node = objectMapper.readTree(message.getAgentMeta()).get("requestedModel");
            if (node == null || node.isNull() || !StringUtils.hasText(node.asText())) {
                return null;
            }
            return node.asText().trim();
        } catch (Exception ex) {
            log.warn("agent ai message {} has malformed agent_meta requestedModel, ignored", message.getId(), ex);
            return null;
        }
    }

    /**
     * 归属只补 requestedModel 与 mode，绝不覆盖执行层回报的实际作答 model
     * （备援切换后 actual 与 requested 不同，覆盖即失真，Issue #145 F2）。
     * 两项都空白则保持原样。
     */
    private static AgentRunMeta withAttribution(AgentRunMeta runMeta, String requestedModelSpec, String mode) {
        boolean hasRequested = StringUtils.hasText(requestedModelSpec);
        boolean hasMode = StringUtils.hasText(mode);
        if (!hasRequested && !hasMode) {
            return runMeta;
        }
        String requested = hasRequested ? requestedModelSpec.trim() : null;
        String resolvedMode = hasMode ? mode.trim() : null;
        if (runMeta == null) {
            return new AgentRunMeta(null, null, null, null, null, requested, resolvedMode);
        }
        if ((requested == null || requested.equals(runMeta.requestedModel()))
                && (resolvedMode == null || resolvedMode.equals(runMeta.mode()))) {
            return runMeta;
        }
        return new AgentRunMeta(
                runMeta.usage(),
                runMeta.tools(),
                runMeta.skillsApplied(),
                runMeta.searches(),
                runMeta.model(),
                requested != null ? requested : runMeta.requestedModel(),
                resolvedMode != null ? resolvedMode : runMeta.mode(),
                runMeta.citations(),
                runMeta.trace(),
                runMeta.bundle());
    }

    /**
     * 观测数据序列化失败不得让已成功的一轮回滚：记日志后存 NULL。
     * Portal 落库保留 {@code trace} 的结构与时钟、清空节点 I/O（V4 BE-1b）；SSE 白名单与站点消息 DTO 仍不下发 trace，
     * 只在管理端会话页可见。
     */
    private String writeRunMeta(AgentRunMeta runMeta) {
        if (runMeta == null) {
            return null;
        }
        AgentRunMeta portalMeta = runMeta.withPortalTrace();
        if (portalMeta.equals(AgentRunMeta.EMPTY)) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(portalMeta);
        } catch (JsonProcessingException ex) {
            log.warn("Failed to serialize agent run meta, stored as null", ex);
            return null;
        }
    }

    private void insertMessage(
            AgentAiConversationEntity conversation,
            String role,
            String content,
            String agentMeta,
            String attachments) {
        AgentAiMessageEntity message = new AgentAiMessageEntity();
        message.setConversationId(conversation.getId());
        message.setAgentId(conversation.getAgentId());
        message.setRole(role);
        message.setContent(content);
        message.setAgentMeta(agentMeta);
        message.setAttachments(attachments);
        messageMapper.insert(message);
    }

    /** items 只含可回放的图片；hasDocuments 标记该轮带过文档描述符（文档本身不回放）。 */
    private record StoredAttachments(boolean present, List<AgentAttachmentDto> items, boolean hasDocuments) {
        private static StoredAttachments none() {
            return new StoredAttachments(false, List.of(), false);
        }
    }

    private static AgentAiConversationDto toDto(AgentAiConversationEntity conversation) {
        return new AgentAiConversationDto(
                conversation.getId(),
                conversation.getTitle(),
                conversation.getLastMessageAt(),
                conversation.getCreatedAt());
    }

    private static long parseId(String conversationId) {
        try {
            return Long.parseLong(conversationId.trim());
        } catch (NumberFormatException ex) {
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
    }

    private static String truncateTitle(String message) {
        String trimmed = message.trim();
        return trimmed.length() <= TITLE_MAX_LENGTH ? trimmed : trimmed.substring(0, TITLE_MAX_LENGTH);
    }
}
