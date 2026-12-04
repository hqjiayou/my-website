package com.mywebsite.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mywebsite.admin.constant.AdminAiModelChannelConstants.ChannelType;
import com.mywebsite.admin.dto.AdminAiModelEntryDtos.AdminAiCliEntrySyncReportDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesPublishedAccountDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesStatusDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesUsageDto;
import com.mywebsite.admin.entity.AdminAiModelChannelEntity;
import com.mywebsite.admin.entity.AdminAiModelEntryEntity;
import com.mywebsite.admin.mapper.AdminAiModelChannelMapper;
import com.mywebsite.admin.mapper.AdminAiModelEntryMapper;
import com.mywebsite.admin.service.AdminAiCliEntrySyncService;
import com.mywebsite.admin.service.AdminProxyServicesService;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.infra.crypto.ModelEntryCipher;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

/**
 * CLI 派生条目同步实现（Issue #214 UoW-2；安全闸与认领见 Issue #248；通道化见 V75）。
 *
 * <p>派生单位是「OAUTH 通道 × 模型 id」：代理账号按 provider 归到通道（codex→Codex OAuth、
 * claude→Claude OAuth、antigravity→Antigravity、meta→Muse Code OAuth），条目 spec 为
 * {@code openai:<通道前缀>/<模型 id>}。同步同时把通道前缀写进该通道全部账号的 prefix 元数据，
 * 请求带前缀即只命中该通道的账号——同名模型在两个通道是两条条目，各走各的额度。
 * Antigravity 账号放出的 Claude 模型因此是 Antigravity 通道的合法条目，不再过滤。
 *
 * <p>OAUTH 通道行由本类按需新建，凭据（代理客户端 key、代理 /v1 地址）写在通道上，
 * 条目上的 api_key/base_url 是它的物化副本。
 *
 * <p>安全边界：只有拿到可信快照才允许停用行。代理不可达／管理面未配置时
 * 整体不动；账号列表或可用账号模型清单拉取失败时返回
 * {@code SNAPSHOT_UNAVAILABLE}、不做任何变更——禁止把 fail-silent 空结果
 * 当成「远端无模型」批量 disable。消失模型只做停用不硬删：链成员 id
 * 继续可解析（组链时按停用过滤，与人工停用同语义），不产生悬空引用。
 * 派生行不占默认位（人工在页面上另行指定）。
 *
 * <p>存量归属：尚无通道的 CLI 行（V75 前的派生行与人工 CLI 行，spec 为
 * {@code openai:<模型 id>}）按模型 id 原地归到第一个发布该模型的通道（id 不变，
 * 改写 spec 与通道），避免删再建导致链引用漂移；同模型的其余通道新建条目。
 */
@Service
public class AdminAiCliEntrySyncServiceImpl implements AdminAiCliEntrySyncService {

    /** derived_source 取值：CLI 代理派生。人工登记行为 null。 */
    static final String DERIVED_SOURCE_PROXY = "PROXY";

    private final AdminAiModelEntryMapper modelEntryMapper;
    private final AdminAiModelChannelMapper channelMapper;
    private final AdminProxyServicesService proxyServicesService;
    private final ModelEntryCipher cipher;

    public AdminAiCliEntrySyncServiceImpl(
            AdminAiModelEntryMapper modelEntryMapper,
            AdminAiModelChannelMapper channelMapper,
            AdminProxyServicesService proxyServicesService,
            ModelEntryCipher cipher) {
        this.modelEntryMapper = modelEntryMapper;
        this.channelMapper = channelMapper;
        this.proxyServicesService = proxyServicesService;
        this.cipher = cipher;
    }

    private record Desired(ChannelType type, String modelId) {}

    @Override
    @Transactional
    public AdminAiCliEntrySyncReportDto syncFromProxy() {
        AdminProxyServicesStatusDto status = proxyServicesService.status();
        if (!status.reachable() || !status.managementConfigured()) {
            return emptyReport("PROXY_UNAVAILABLE", false);
        }
        AdminProxyServicesUsageDto usage;
        try {
            usage = proxyServicesService.usageSnapshotForSync();
        } catch (BusinessException ex) {
            // 不可信快照：保留全部派生行原状，绝不按空期望集批量停用（Issue #248 UoW-1）。
            return emptyReport("SNAPSHOT_UNAVAILABLE", true);
        }
        List<String> clientKeys = proxyServicesService.listApiKeys().apiKeys();
        String clientKey = clientKeys.isEmpty() ? null : clientKeys.get(0);

        int prefixAssigned = 0;
        int prefixFailed = 0;
        Set<ChannelType> presentTypes = EnumSet.noneOf(ChannelType.class);
        Map<String, Desired> desired = new LinkedHashMap<>();
        for (AdminProxyServicesPublishedAccountDto account : usage.accounts()) {
            ChannelType type = ChannelType.ofCpaProvider(account.provider()).orElse(null);
            if (type == null) {
                continue;
            }
            presentTypes.add(type);
            try {
                proxyServicesService.assignCredentialPrefix(account.name(), type.cpaPrefix());
                prefixAssigned++;
            } catch (BusinessException ex) {
                prefixFailed++;
            }
            if (account.disabled() || account.unavailable()) {
                continue;
            }
            for (String modelId : account.modelIds()) {
                if (!StringUtils.hasText(modelId)) {
                    continue;
                }
                // 账号写上前缀后，代理列出的模型 id 自带「前缀/」；去掉再拼，否则 spec 叠成两层前缀。
                String trimmed = modelId.trim();
                String routed = type.cpaPrefix() + "/";
                String bare = trimmed.startsWith(routed) ? trimmed.substring(routed.length()) : trimmed;
                if (bare.isEmpty()) {
                    continue;
                }
                desired.putIfAbsent(type.oauthSpec(bare), new Desired(type, bare));
            }
        }
        Map<ChannelType, AdminAiModelChannelEntity> channels =
                ensureOauthChannels(presentTypes, clientKey, usage.apiBaseUrl());

        List<AdminAiModelEntryEntity> cliRows = new ArrayList<>(modelEntryMapper.selectList(
                new LambdaQueryWrapper<AdminAiModelEntryEntity>().eq(AdminAiModelEntryEntity::getMode, "CLI")));
        // 存量里同一模型 id 可能既有派生行又有人工行：派生行优先被认领（它是旧同步一直维护的那条），
        // 其余按 id 序留给下一个发布同名模型的通道。
        cliRows.sort(Comparator.comparing((AdminAiModelEntryEntity row) ->
                        !DERIVED_SOURCE_PROXY.equals(row.getDerivedSource()))
                .thenComparing(AdminAiModelEntryEntity::getId));
        Map<String, AdminAiModelEntryEntity> currentBySpec = new LinkedHashMap<>();
        Map<String, ArrayDeque<AdminAiModelEntryEntity>> legacyByModelId = new LinkedHashMap<>();
        for (AdminAiModelEntryEntity row : cliRows) {
            if (row.getChannelId() == null) {
                legacyByModelId
                        .computeIfAbsent(legacyModelId(row.getModelSpec()), key -> new ArrayDeque<>())
                        .add(row);
            } else if (DERIVED_SOURCE_PROXY.equals(row.getDerivedSource())) {
                currentBySpec.put(row.getModelSpec(), row);
            }
        }

        int created = 0;
        int claimed = 0;
        int reactivated = 0;
        int deactivated = 0;
        int unchanged = 0;
        int skippedNoClientKey = 0;

        for (Map.Entry<String, Desired> want : desired.entrySet()) {
            String spec = want.getKey();
            Desired target = want.getValue();
            AdminAiModelChannelEntity channel = channels.get(target.type());
            if (channel == null) {
                // 无客户端 key 时不建通道：已有同 spec 行不纳入本轮停用，存量行留待后续同步认领。
                currentBySpec.remove(spec);
                skippedNoClientKey++;
                continue;
            }
            AdminAiModelEntryEntity row = currentBySpec.remove(spec);
            if (row == null) {
                ArrayDeque<AdminAiModelEntryEntity> candidates = legacyByModelId.get(target.modelId());
                AdminAiModelEntryEntity legacy = candidates == null ? null : candidates.poll();
                if (legacy != null) {
                    claimLegacyRow(legacy, spec, target.modelId(), channel);
                    claimed++;
                    continue;
                }
                if (!StringUtils.hasText(channel.getApiKey())) {
                    skippedNoClientKey++;
                    continue;
                }
                AdminAiModelEntryEntity entry = new AdminAiModelEntryEntity();
                entry.setChannelId(channel.getId());
                entry.setDisplayName(target.modelId());
                entry.setModelSpec(spec);
                entry.setApiKey(channel.getApiKey());
                entry.setBaseUrl(channel.getBaseUrl());
                entry.setAgentId(null);
                entry.setEmbeddingSpec(null);
                entry.setEnabled(true);
                entry.setDefaultEntry(false);
                entry.setMode("CLI");
                entry.setAlias(null);
                entry.setDerivedSource(DERIVED_SOURCE_PROXY);
                modelEntryMapper.insert(entry);
                created++;
                continue;
            }
            boolean dirty = false;
            if (!Boolean.TRUE.equals(row.getEnabled())) {
                row.setEnabled(true);
                reactivated++;
                dirty = true;
            } else {
                unchanged++;
            }
            if (copyCredentials(row, channel)) {
                dirty = true;
            }
            if (dirty) {
                modelEntryMapper.updateById(row);
            }
        }
        // 期望集之外的派生行＝代理侧已消失的模型：只停用，不硬删（见类注释）。
        // 未被认领的存量派生行同理；未被认领的人工行保持原状。仅可信快照可达此处。
        List<AdminAiModelEntryEntity> stale = new ArrayList<>(currentBySpec.values());
        for (ArrayDeque<AdminAiModelEntryEntity> leftovers : legacyByModelId.values()) {
            for (AdminAiModelEntryEntity legacy : leftovers) {
                if (DERIVED_SOURCE_PROXY.equals(legacy.getDerivedSource())) {
                    stale.add(legacy);
                }
            }
        }
        for (AdminAiModelEntryEntity row : stale) {
            if (Boolean.TRUE.equals(row.getEnabled())) {
                row.setEnabled(false);
                modelEntryMapper.updateById(row);
                deactivated++;
            }
        }
        String statusText = skippedNoClientKey > 0 ? "NO_CLIENT_KEY" : prefixFailed > 0 ? "PREFIX_FAILED" : "OK";
        return new AdminAiCliEntrySyncReportDto(
                statusText,
                true,
                created,
                claimed,
                reactivated,
                deactivated,
                unchanged,
                skippedNoClientKey,
                prefixAssigned,
                prefixFailed,
                proxyServicesService.forceModelPrefixEnabled());
    }

    /**
     * 代理上出现过账号的 OAUTH 类型各保证一行通道，并把代理客户端 key 与 /v1 地址写上去
     * （客户端 key 没变时不重写密文，免得每次同步都改版本号）。
     */
    private Map<ChannelType, AdminAiModelChannelEntity> ensureOauthChannels(
            Set<ChannelType> types, String clientKey, String apiBaseUrl) {
        Map<ChannelType, AdminAiModelChannelEntity> byType = new EnumMap<>(ChannelType.class);
        for (AdminAiModelChannelEntity channel : channelMapper.selectList(new LambdaQueryWrapper<>())) {
            ChannelType.supportedOf(channel.getChannelType())
                    .filter(ChannelType::oauth)
                    .ifPresent(type -> byType.putIfAbsent(type, channel));
        }
        for (ChannelType type : types) {
            AdminAiModelChannelEntity channel = byType.get(type);
            String encryptedKey = clientKey == null ? null : cipher.encrypt(clientKey);
            if (channel == null) {
                if (!StringUtils.hasText(clientKey)) {
                    continue;
                }
                channel = new AdminAiModelChannelEntity();
                channel.setChannelType(type.name());
                channel.setDisplayName(type.label());
                channel.setApiKey(encryptedKey);
                channel.setBaseUrl(apiBaseUrl);
                channelMapper.insert(channel);
                byType.put(type, channel);
                continue;
            }
            boolean dirty = false;
            if (clientKey != null && !clientKey.equals(cipher.decrypt(channel.getApiKey()))) {
                channel.setApiKey(encryptedKey);
                dirty = true;
            }
            if (!Objects.equals(channel.getBaseUrl(), apiBaseUrl)) {
                channel.setBaseUrl(apiBaseUrl);
                dirty = true;
            }
            if (dirty) {
                channelMapper.updateById(channel);
            }
        }
        return byType;
    }

    /** 条目凭据对齐通道（物化副本）；有改动返回 true。 */
    private static boolean copyCredentials(AdminAiModelEntryEntity row, AdminAiModelChannelEntity channel) {
        boolean dirty = false;
        if (!Objects.equals(row.getChannelId(), channel.getId())) {
            row.setChannelId(channel.getId());
            dirty = true;
        }
        if (StringUtils.hasText(channel.getApiKey()) && !channel.getApiKey().equals(row.getApiKey())) {
            row.setApiKey(channel.getApiKey());
            dirty = true;
        }
        if (!Objects.equals(row.getBaseUrl(), channel.getBaseUrl())) {
            row.setBaseUrl(channel.getBaseUrl());
            dirty = true;
        }
        return dirty;
    }

    /** 存量无通道 CLI 行原地归属（id 不变）：改写 spec、归通道、转派生、启用。 */
    private void claimLegacyRow(
            AdminAiModelEntryEntity legacy, String spec, String modelId, AdminAiModelChannelEntity channel) {
        legacy.setModelSpec(spec);
        if (DERIVED_SOURCE_PROXY.equals(legacy.getDerivedSource()) || !StringUtils.hasText(legacy.getDisplayName())) {
            legacy.setDisplayName(modelId);
        }
        legacy.setDerivedSource(DERIVED_SOURCE_PROXY);
        legacy.setEnabled(true);
        copyCredentials(legacy, channel);
        modelEntryMapper.updateById(legacy);
    }

    /** V75 前的 CLI spec 是 {@code openai:<模型 id>}（或裸模型 id）。 */
    private static String legacyModelId(String spec) {
        String value = spec == null ? "" : spec.trim();
        return value.startsWith("openai:") ? value.substring("openai:".length()) : value;
    }

    private static AdminAiCliEntrySyncReportDto emptyReport(String status, boolean proxyReady) {
        return new AdminAiCliEntrySyncReportDto(status, proxyReady, 0, 0, 0, 0, 0, 0, 0, 0, null);
    }
}
