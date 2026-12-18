package com.mywebsite.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentMcpSnapshotDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentPublishedRevisionDetailDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentPublishedRevisionListItemDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentRestoreResultDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentRuntimeSnapshotDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentWorkingCopySnapshotDto;
import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.exception.AdminLiveRevisionConflictException;
import com.mywebsite.admin.exception.AdminWorkingCopyConflictException;
import com.mywebsite.admin.entity.AdminAiKnowledgeBaseEntity;
import com.mywebsite.admin.entity.AdminAiKnowledgeBaseSubscriptionEntity;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.mapper.AdminAiKnowledgeBaseMapper;
import com.mywebsite.admin.mapper.AdminAiKnowledgeBaseSubscriptionMapper;
import com.mywebsite.admin.security.AdminCurrentUserIdSupplier;
import com.mywebsite.admin.service.AdminAgentPublishedRevisionService;
import com.mywebsite.agent.dto.AgentMcpSelection;
import com.mywebsite.agent.dto.AgentRuntimeBundle;
import com.mywebsite.agent.dto.AgentRuntimeBundleCodec;
import com.mywebsite.agent.entity.AgentAiPublishedRevisionEntity;
import com.mywebsite.agent.mapper.AgentAiPublishedRevisionMapper;
import com.mywebsite.agent.service.AgentMcpSelectionService;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

@Service
public class AdminAgentPublishedRevisionServiceImpl implements AdminAgentPublishedRevisionService {

    private static final Logger log = LoggerFactory.getLogger(AdminAgentPublishedRevisionServiceImpl.class);

    private final AdminAgentMapper agentMapper;
    private final AgentAiPublishedRevisionMapper revisionMapper;
    private final AgentMcpSelectionService mcpSelectionService;
    private final AdminAiKnowledgeBaseSubscriptionMapper subscriptionMapper;
    private final AdminAiKnowledgeBaseMapper baseMapper;
    private final AdminCurrentUserIdSupplier currentUserIdSupplier;
    private final ObjectMapper objectMapper;

    public AdminAgentPublishedRevisionServiceImpl(
            AdminAgentMapper agentMapper,
            AgentAiPublishedRevisionMapper revisionMapper,
            AgentMcpSelectionService mcpSelectionService,
            AdminAiKnowledgeBaseSubscriptionMapper subscriptionMapper,
            AdminAiKnowledgeBaseMapper baseMapper,
            AdminCurrentUserIdSupplier currentUserIdSupplier,
            ObjectMapper objectMapper) {
        this.baseMapper = baseMapper;
        this.agentMapper = agentMapper;
        this.revisionMapper = revisionMapper;
        this.mcpSelectionService = mcpSelectionService;
        this.subscriptionMapper = subscriptionMapper;
        this.currentUserIdSupplier = currentUserIdSupplier;
        this.objectMapper = objectMapper;
    }

    @Override
    @Transactional
    public AdminAgentPublishedRevisionDetailDto publish(long agentId, String note, Integer expectedLiveRevisionNo) {
        // 悲观锁住 agent 行：同一 agent 的 Publish / 设为线上 / Restore 串行，第二个请求等第一个提交后再读到最新 live。
        AdminAgentEntity agent = requireAgentForUpdate(agentId);
        requirePublishExpectedLive(agent, expectedLiveRevisionNo);
        AgentRuntimeBundle bundle = assembleWorkingCopyBundle(agent);
        String contentHash = AgentRuntimeBundleCodec.contentHash(bundle);
        if (agent.getLiveRevisionId() != null) {
            AgentAiPublishedRevisionEntity live = revisionMapper.selectById(agent.getLiveRevisionId());
            if (live != null && contentHash.equals(live.getContentHash())) {
                throw new BusinessException(ErrorCode.CONFLICT);
            }
        }
        int nextNo = nextRevisionNo(agentId);
        AgentAiPublishedRevisionEntity row = new AgentAiPublishedRevisionEntity();
        row.setAgentId(agentId);
        row.setRevisionNo(nextNo);
        row.setSnapshotJson(AgentRuntimeBundleCodec.toCanonicalJson(bundle));
        row.setSnapshotSchemaVersion(AgentRuntimeBundle.SCHEMA_VERSION);
        row.setContentHash(contentHash);
        row.setNote(normalizeNote(note));
        row.setPublishedAt(OffsetDateTime.now(ZoneOffset.UTC));
        row.setPublishedBy(currentUserIdSupplier.currentUserId());
        try {
            revisionMapper.insert(row);
        } catch (DuplicateKeyException ex) {
            // 兜底：锁已串行化同 agent 的发布，正常到不了这里；万一撞 uk_agent_ai_published_revision_agent_no，按冲突返回而不是 500。
            log.warn("publish agent {} revision {} hit unique constraint", agentId, nextNo, ex);
            throw new BusinessException(ErrorCode.CONFLICT);
        }

        agent.setLiveRevisionId(row.getId());
        agent.setLiveRevisionNo(nextNo);
        int updated = agentMapper.updateById(agent);
        if (updated == 0) {
            throw new BusinessException(ErrorCode.CONFLICT);
        }
        log.info("published agent {} revision {} hash={}", agentId, nextNo, contentHash);
        return toDetail(requireAgent(agentId), requireRevision(agentId, nextNo));
    }

    @Override
    @Transactional
    public AdminAgentPublishedRevisionDetailDto setLive(long agentId, int revisionNo, Integer expectedLiveRevisionNo) {
        AdminAgentEntity agent = requireAgentForUpdate(agentId);
        requireExpectedLive(agent, expectedLiveRevisionNo);
        AgentAiPublishedRevisionEntity target = requireRevision(agentId, revisionNo);
        // 目标已是 live：与 Publish 的「无变更」同语义，409。
        if (target.getId().equals(agent.getLiveRevisionId())) {
            throw new BusinessException(ErrorCode.CONFLICT);
        }
        Integer previousNo = agent.getLiveRevisionNo();
        // 只动指针；updateById 带回的工作副本列是刚读出的同值（与 Publish 同口径），修订行、MCP、订阅都不碰。
        agent.setLiveRevisionId(target.getId());
        agent.setLiveRevisionNo(target.getRevisionNo());
        if (agentMapper.updateById(agent) == 0) {
            throw new BusinessException(ErrorCode.CONFLICT);
        }
        log.info("agent {} live revision switched from {} to {}", agentId, previousNo, revisionNo);
        return toDetail(requireAgent(agentId), target);
    }

    @Override
    @Transactional(readOnly = true)
    public List<AdminAgentPublishedRevisionListItemDto> list(long agentId) {
        AdminAgentEntity agent = requireAgent(agentId);
        Integer liveNo = agent.getLiveRevisionNo();
        return revisionMapper
                .selectList(new LambdaQueryWrapper<AgentAiPublishedRevisionEntity>()
                        .eq(AgentAiPublishedRevisionEntity::getAgentId, agentId)
                        .orderByDesc(AgentAiPublishedRevisionEntity::getRevisionNo))
                .stream()
                .map(row -> new AdminAgentPublishedRevisionListItemDto(
                        row.getRevisionNo(),
                        row.getContentHash(),
                        row.getNote(),
                        row.getPublishedAt(),
                        row.getPublishedBy(),
                        liveNo != null && liveNo.equals(row.getRevisionNo())))
                .toList();
    }

    @Override
    @Transactional(readOnly = true)
    public AdminAgentPublishedRevisionDetailDto get(long agentId, int revisionNo) {
        AdminAgentEntity agent = requireAgent(agentId);
        return toDetail(agent, requireRevision(agentId, revisionNo));
    }

    @Override
    @Transactional
    public AdminAgentRestoreResultDto restore(
            long agentId, int revisionNo, Integer expectedLiveRevisionNo, String expectedWorkingCopyHash) {
        AdminAgentEntity agent = requireAgentForUpdate(agentId);
        requireExpectedLive(agent, expectedLiveRevisionNo);
        // 持锁后比对工作副本 hash（与 working-copy-snapshot 同算法）：别处刚保存的改动不会被 Restore 悄悄覆盖。
        if (StringUtils.hasText(expectedWorkingCopyHash)) {
            String currentHash = AgentRuntimeBundleCodec.contentHash(assembleWorkingCopyBundle(agent));
            if (!expectedWorkingCopyHash.equals(currentHash)) {
                throw new AdminWorkingCopyConflictException(currentHash);
            }
        }
        AgentRuntimeBundle snapshot = AgentRuntimeBundleCodec.parse(requireRevision(agentId, revisionNo).getSnapshotJson());

        // 只写工作副本列；live_revision_* 保持原值（updateById 带回的是刚读出的同值），修订行不动。
        // 空集合落 NULL，与各 PUT 保存口径一致（组装工作副本时 NULL 与 [] 等价，hash 不抖动）。
        agent.setPromptSystemPrompt(snapshot.systemPrompt());
        agent.setPromptTemperature(snapshot.temperature());
        agent.setPromptTemplateId(snapshot.promptTemplateId());
        agent.setDefaultSkillIds(writeJsonOrNull(snapshot.defaultSkillIds()));
        agent.setChainKeyEntryIds(writeJsonOrNull(snapshot.chainKeyEntryIds()));
        agent.setChainCliEntryIds(writeJsonOrNull(snapshot.chainCliEntryIds()));
        agent.setMemoryMode(snapshot.memoryMode());
        agent.setToolPermissionModes(
                snapshot.toolPermissionModes().isEmpty()
                        ? null
                        : writeJsonMapOrNull(snapshot.toolPermissionModes()));
        if (agentMapper.updateById(agent) == 0) {
            throw new BusinessException(ErrorCode.CONFLICT);
        }
        mcpSelectionService.saveSelection(agentId, snapshot.mcp().mode(), snapshot.mcp().serverNames());
        List<Long> skippedBaseIds = alignSubscriptions(agentId, snapshot.knowledgeBaseIds());

        AdminAgentEntity restored = requireAgent(agentId);
        log.info("restored agent {} working copy from revision {}", agentId, revisionNo);
        return new AdminAgentRestoreResultDto(
                revisionNo,
                restored.getLiveRevisionNo(),
                toSnapshotDto(assembleWorkingCopyBundle(restored)),
                skippedBaseIds);
    }

    @Override
    @Transactional(readOnly = true)
    public AdminAgentWorkingCopySnapshotDto getWorkingCopySnapshot(long agentId) {
        AdminAgentEntity agent = requireAgent(agentId);
        AgentRuntimeBundle bundle = assembleWorkingCopyBundle(agent);
        String contentHash = AgentRuntimeBundleCodec.contentHash(bundle);
        AgentAiPublishedRevisionEntity live =
                agent.getLiveRevisionId() == null ? null : revisionMapper.selectById(agent.getLiveRevisionId());
        // 与 publish 的 409 判定同口径：仅「live 行存在且 hash 相同」才算无未发布改动。
        boolean unchanged = live != null && contentHash.equals(live.getContentHash());
        return new AdminAgentWorkingCopySnapshotDto(
                contentHash,
                live == null ? null : live.getContentHash(),
                live == null ? null : live.getRevisionNo(),
                !unchanged,
                toSnapshotDto(bundle));
    }

    /**
     * 订阅对齐快照：补齐缺的、删多的。快照里已不存在的空间跳过并返回；
     * 本 agent 自建空间的创建者行是归属锚点（见 unlinkBase 守卫），即使快照没有也保留。
     */
    private List<Long> alignSubscriptions(long agentId, List<Long> targetBaseIds) {
        LinkedHashSet<Long> target = new LinkedHashSet<>(targetBaseIds);
        List<AdminAiKnowledgeBaseSubscriptionEntity> current = subscriptionMapper.selectList(
                new LambdaQueryWrapper<AdminAiKnowledgeBaseSubscriptionEntity>()
                        .eq(AdminAiKnowledgeBaseSubscriptionEntity::getAgentId, agentId));
        LinkedHashSet<Long> subscribed = new LinkedHashSet<>();
        for (AdminAiKnowledgeBaseSubscriptionEntity row : current) {
            subscribed.add(row.getBaseId());
            if (target.contains(row.getBaseId())) {
                continue;
            }
            AdminAiKnowledgeBaseEntity base = baseMapper.selectById(row.getBaseId());
            if (base == null || !Long.valueOf(agentId).equals(base.getCreatedByAgentId())) {
                subscriptionMapper.deleteById(row.getId());
            }
        }
        List<Long> skipped = new ArrayList<>();
        for (Long baseId : target) {
            if (subscribed.contains(baseId)) {
                continue;
            }
            if (baseMapper.selectById(baseId) == null) {
                skipped.add(baseId);
                continue;
            }
            AdminAiKnowledgeBaseSubscriptionEntity row = new AdminAiKnowledgeBaseSubscriptionEntity();
            row.setBaseId(baseId);
            row.setAgentId(agentId);
            subscriptionMapper.insert(row);
        }
        return skipped;
    }

    private String writeJsonOrNull(List<?> values) {
        if (values.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(values);
        } catch (JsonProcessingException ex) {
            throw new BusinessException(ErrorCode.SYSTEM_ERROR);
        }
    }

    private AgentRuntimeBundle assembleWorkingCopyBundle(AdminAgentEntity agent) {
        AgentMcpSelection mcp = mcpSelectionService.getSelection(agent.getId());
        return new AgentRuntimeBundle(
                agent.getPromptSystemPrompt(),
                agent.getPromptTemperature(),
                agent.getPromptTemplateId(),
                parseSkillIds(agent.getDefaultSkillIds()),
                parseEntryIds(agent.getChainKeyEntryIds()),
                parseEntryIds(agent.getChainCliEntryIds()),
                mcp,
                subscribedBaseIds(agent.getId()),
                agent.getMemoryMode(),
                parseToolPermissionModes(agent.getToolPermissionModes()));
    }

    private List<Long> subscribedBaseIds(long agentId) {
        LinkedHashSet<Long> baseIds = new LinkedHashSet<>();
        subscriptionMapper
                .selectList(new LambdaQueryWrapper<AdminAiKnowledgeBaseSubscriptionEntity>()
                        .eq(AdminAiKnowledgeBaseSubscriptionEntity::getAgentId, agentId)
                        .orderByAsc(AdminAiKnowledgeBaseSubscriptionEntity::getId))
                .forEach(subscription -> baseIds.add(subscription.getBaseId()));
        return List.copyOf(baseIds);
    }

    private List<String> parseSkillIds(String raw) {
        if (!StringUtils.hasText(raw)) {
            return List.of();
        }
        try {
            List<String> parsed = objectMapper.readValue(raw, new TypeReference<List<String>>() {});
            if (parsed == null) {
                return List.of();
            }
            LinkedHashSet<String> unique = new LinkedHashSet<>();
            for (String skillId : parsed) {
                if (skillId != null) {
                    unique.add(skillId);
                }
            }
            return List.copyOf(unique);
        } catch (JsonProcessingException ex) {
            log.warn("malformed default_skill_ids when publishing; treating as empty", ex);
            return List.of();
        }
    }

    private java.util.Map<String, String> parseToolPermissionModes(String raw) {
        if (!StringUtils.hasText(raw)) {
            return java.util.Map.of();
        }
        try {
            java.util.Map<String, String> parsed =
                    objectMapper.readValue(raw, new TypeReference<java.util.Map<String, String>>() {});
            return com.mywebsite.agent.dto.AgentToolPermissionModes.normalize(parsed);
        } catch (JsonProcessingException ex) {
            log.warn("tool_permission_modes JSON 损坏，拒绝发布/恢复（fail-closed）: {}", ex.getMessage());
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
    }

    private String writeJsonMapOrNull(java.util.Map<String, String> values) {
        if (values.isEmpty()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(values);
        } catch (JsonProcessingException ex) {
            throw new BusinessException(ErrorCode.SYSTEM_ERROR);
        }
    }

    private List<Long> parseEntryIds(String raw) {
        if (!StringUtils.hasText(raw)) {
            return List.of();
        }
        try {
            List<Long> parsed = objectMapper.readValue(raw, new TypeReference<List<Long>>() {});
            if (parsed == null) {
                return List.of();
            }
            LinkedHashSet<Long> unique = new LinkedHashSet<>();
            for (Long entryId : parsed) {
                if (entryId != null) {
                    unique.add(entryId);
                }
            }
            return new ArrayList<>(unique);
        } catch (JsonProcessingException ex) {
            log.warn("malformed chain entry_ids when publishing; treating as empty", ex);
            return List.of();
        }
    }

    private int nextRevisionNo(long agentId) {
        AgentAiPublishedRevisionEntity latest = revisionMapper.selectOne(
                new LambdaQueryWrapper<AgentAiPublishedRevisionEntity>()
                        .eq(AgentAiPublishedRevisionEntity::getAgentId, agentId)
                        .orderByDesc(AgentAiPublishedRevisionEntity::getRevisionNo)
                        .last("LIMIT 1"));
        return latest == null || latest.getRevisionNo() == null ? 1 : latest.getRevisionNo() + 1;
    }

    /**
     * 读 agent 行并加行锁（SELECT … FOR UPDATE，随事务提交释放）。仅用于写 live 指针 / 工作副本的三个入口。
     * MyBatis-Plus 的 {@code @TableLogic} 条件仍会拼进 WHERE，已删除的 agent 照常 NOT_FOUND。
     */
    private AdminAgentEntity requireAgentForUpdate(long agentId) {
        AdminAgentEntity agent = agentMapper.selectOne(new LambdaQueryWrapper<AdminAgentEntity>()
                .eq(AdminAgentEntity::getId, agentId)
                .last("FOR UPDATE"));
        if (agent == null) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        return agent;
    }

    /**
     * Publish 前置条件不可省略（持锁后比较，避免 TOCTOU）：已有 live 时 null 一律按前置过期拒绝
     * （409 + data.currentLiveRevisionNo），防止未读到 live 的调用方盲目覆盖别处刚发布的版本；
     * 仅首发（从未发布、current=0）允许 null。非 null 须等于当前 live 修订号。
     */
    private static void requirePublishExpectedLive(AdminAgentEntity agent, Integer expectedLiveRevisionNo) {
        int current = agent.getLiveRevisionNo() == null ? 0 : agent.getLiveRevisionNo();
        if (expectedLiveRevisionNo == null) {
            if (current != 0) {
                throw new AdminLiveRevisionConflictException(current);
            }
            return;
        }
        if (expectedLiveRevisionNo != current) {
            throw new AdminLiveRevisionConflictException(current);
        }
    }

    /**
     * Set-live / Restore 的可选前置条件（持锁后比较，避免 TOCTOU）：调用方声明的 live 修订号须等于当前值，
     * 从未发布按 0；null＝不校验。优先于「无变更 / 已是 live」的 409 判定，调用方据 data.currentLiveRevisionNo 区分。
     */
    private static void requireExpectedLive(AdminAgentEntity agent, Integer expectedLiveRevisionNo) {
        if (expectedLiveRevisionNo == null) {
            return;
        }
        int current = agent.getLiveRevisionNo() == null ? 0 : agent.getLiveRevisionNo();
        if (expectedLiveRevisionNo != current) {
            throw new AdminLiveRevisionConflictException(current);
        }
    }

    private AdminAgentEntity requireAgent(long agentId) {
        AdminAgentEntity agent = agentMapper.selectById(agentId);
        if (agent == null) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        return agent;
    }

    private AgentAiPublishedRevisionEntity requireRevision(long agentId, int revisionNo) {
        AgentAiPublishedRevisionEntity row = revisionMapper.selectOne(
                new LambdaQueryWrapper<AgentAiPublishedRevisionEntity>()
                        .eq(AgentAiPublishedRevisionEntity::getAgentId, agentId)
                        .eq(AgentAiPublishedRevisionEntity::getRevisionNo, revisionNo));
        if (row == null) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        return row;
    }

    private AdminAgentPublishedRevisionDetailDto toDetail(
            AdminAgentEntity agent, AgentAiPublishedRevisionEntity row) {
        AgentRuntimeBundle bundle = AgentRuntimeBundleCodec.parse(row.getSnapshotJson());
        boolean live =
                agent.getLiveRevisionNo() != null && agent.getLiveRevisionNo().equals(row.getRevisionNo());
        return new AdminAgentPublishedRevisionDetailDto(
                row.getRevisionNo(),
                row.getSnapshotSchemaVersion(),
                row.getContentHash(),
                row.getNote(),
                row.getPublishedAt(),
                row.getPublishedBy(),
                live,
                toSnapshotDto(bundle));
    }

    private static AdminAgentRuntimeSnapshotDto toSnapshotDto(AgentRuntimeBundle bundle) {
        return new AdminAgentRuntimeSnapshotDto(
                bundle.systemPrompt(),
                bundle.temperature(),
                bundle.promptTemplateId(),
                bundle.defaultSkillIds(),
                bundle.chainKeyEntryIds(),
                bundle.chainCliEntryIds(),
                new AdminAgentMcpSnapshotDto(bundle.mcp().mode(), bundle.mcp().serverNames()),
                bundle.knowledgeBaseIds(),
                bundle.memoryMode(),
                bundle.toolPermissionModes());
    }

    private static String normalizeNote(String note) {
        if (!StringUtils.hasText(note)) {
            return null;
        }
        String trimmed = note.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
