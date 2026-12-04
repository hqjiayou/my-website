package com.mywebsite.admin.service.impl;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.mywebsite.admin.constant.AdminAiModelChannelConstants.ChannelType;
import com.mywebsite.admin.dto.AdminAiModelEntryDtos.AdminAiCliEntrySyncReportDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesApiKeysDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesPublishedAccountDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesStatusDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesUsageDto;
import com.mywebsite.admin.entity.AdminAiModelChannelEntity;
import com.mywebsite.admin.entity.AdminAiModelEntryEntity;
import com.mywebsite.admin.mapper.AdminAiModelChannelMapper;
import com.mywebsite.admin.mapper.AdminAiModelEntryMapper;
import com.mywebsite.admin.service.AdminProxyServicesService;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.infra.crypto.ModelEntryCipher;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/**
 * CLI 派生同步：安全闸（Issue #248）与通道化（V75）。
 *
 * <ul>
 *   <li>不可信快照不得批量停用派生行；可信空期望集才允许停用；
 *   <li>派生单位是「OAUTH 通道 × 模型」：同名模型在两个通道生成两条，spec 带通道前缀；
 *   <li>存量无通道 CLI 行按模型 id 原地归属，id 不变；
 *   <li>同步给账号写通道前缀，写失败如实上报。
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
class AdminAiCliEntrySyncServiceImplTest {

    @Mock
    private AdminAiModelEntryMapper modelEntryMapper;

    @Mock
    private AdminAiModelChannelMapper channelMapper;

    @Mock
    private AdminProxyServicesService proxyServicesService;

    @Mock
    private ModelEntryCipher cipher;

    private AdminAiCliEntrySyncServiceImpl service;

    private final List<AdminAiModelChannelEntity> channels = new ArrayList<>();

    @BeforeEach
    void setUp() {
        service = new AdminAiCliEntrySyncServiceImpl(modelEntryMapper, channelMapper, proxyServicesService, cipher);
        AtomicLong ids = new AtomicLong(100);
        lenient().when(channelMapper.selectList(any())).thenAnswer(invocation -> List.copyOf(channels));
        lenient().when(channelMapper.insert(any(AdminAiModelChannelEntity.class))).thenAnswer(invocation -> {
            AdminAiModelChannelEntity channel = invocation.getArgument(0);
            channel.setId(ids.incrementAndGet());
            channels.add(channel);
            return 1;
        });
        lenient().when(cipher.encrypt(anyString())).thenAnswer(invocation -> "enc:" + invocation.getArgument(0));
        lenient().when(cipher.decrypt(any())).thenAnswer(invocation -> {
            String raw = invocation.getArgument(0);
            return raw != null && raw.startsWith("enc:") ? raw.substring(4) : raw;
        });
    }

    @Test
    void proxyUnavailableLeavesDerivedRowsUntouched() {
        when(proxyServicesService.status()).thenReturn(status(false, true));

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.status()).isEqualTo("PROXY_UNAVAILABLE");
        assertThat(report.proxyReady()).isFalse();
        assertThat(report.deactivated()).isZero();
        verify(modelEntryMapper, never()).selectList(any());
        verify(modelEntryMapper, never()).updateById(any(AdminAiModelEntryEntity.class));
        verify(proxyServicesService, never()).usageSnapshotForSync();
    }

    @Test
    void untrustedSnapshotDoesNotDeactivateDerivedRows() {
        when(proxyServicesService.status()).thenReturn(status(true, true));
        when(proxyServicesService.usageSnapshotForSync())
                .thenThrow(new BusinessException(
                        ErrorCode.EXTERNAL_DEPENDENCY_BLOCKED.getCode(), "proxy.unavailable"));

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.status()).isEqualTo("SNAPSHOT_UNAVAILABLE");
        assertThat(report.proxyReady()).isTrue();
        assertThat(report.created()).isZero();
        assertThat(report.claimed()).isZero();
        assertThat(report.deactivated()).isZero();
        verify(modelEntryMapper, never()).selectList(any());
        verify(modelEntryMapper, never()).updateById(any(AdminAiModelEntryEntity.class));
        verify(modelEntryMapper, never()).insert(any(AdminAiModelEntryEntity.class));
        verify(proxyServicesService, never()).assignCredentialPrefix(anyString(), anyString());
    }

    @Test
    void trustedEmptyDesiredDeactivatesStaleDerivedRows() {
        givenProxy(new AdminProxyServicesUsageDto("http://proxy/v1", false, List.of()));
        AdminAiModelEntryEntity stale = derived(11L, 100L, "openai:codex-oauth/gone", true);
        when(modelEntryMapper.selectList(any())).thenReturn(List.of(stale));

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.status()).isEqualTo("OK");
        assertThat(report.deactivated()).isEqualTo(1);
        assertThat(stale.getEnabled()).isFalse();
        verify(modelEntryMapper).updateById(stale);
        verify(modelEntryMapper, never()).insert(any(AdminAiModelEntryEntity.class));
    }

    @Test
    void sameModelInTwoChannelsBecomesTwoPrefixedEntries() {
        givenProxy(usage(
                account("codex-a.json", "codex", List.of("gpt-5.5")),
                account("antigravity-b.json", "antigravity", List.of("gpt-5.5", "claude-opus-5-5"))));
        when(modelEntryMapper.selectList(any())).thenReturn(List.of());
        ArgumentCaptor<AdminAiModelEntryEntity> inserted = ArgumentCaptor.forClass(AdminAiModelEntryEntity.class);

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.status()).isEqualTo("OK");
        assertThat(report.created()).isEqualTo(3);
        verify(modelEntryMapper, org.mockito.Mockito.times(3)).insert(inserted.capture());
        assertThat(inserted.getAllValues())
                .extracting(AdminAiModelEntryEntity::getModelSpec)
                .containsExactly(
                        "openai:codex-oauth/gpt-5.5",
                        "openai:antigravity/gpt-5.5",
                        "openai:antigravity/claude-opus-5-5");
        assertThat(channels).extracting(AdminAiModelChannelEntity::getChannelType)
                .containsExactly(ChannelType.CODEX_OAUTH.name(), ChannelType.ANTIGRAVITY.name());
        AdminAiModelEntryEntity first = inserted.getAllValues().get(0);
        assertThat(first.getChannelId()).isEqualTo(channels.get(0).getId());
        assertThat(first.getApiKey()).isEqualTo("enc:cli-key");
        assertThat(first.getBaseUrl()).isEqualTo("http://proxy/v1");
        assertThat(first.getMode()).isEqualTo("CLI");
        assertThat(first.getDerivedSource()).isEqualTo("PROXY");
        verify(proxyServicesService).assignCredentialPrefix("codex-a.json", "codex-oauth");
        verify(proxyServicesService).assignCredentialPrefix("antigravity-b.json", "antigravity");
        assertThat(report.prefixAssigned()).isEqualTo(2);
    }

    @Test
    void reactivatesExistingChannelEntry() {
        givenProxy(usage(account("codex-a.json", "codex", List.of("kept"))));
        AdminAiModelChannelEntity codex = oauthChannel(100L, ChannelType.CODEX_OAUTH);
        channels.add(codex);
        AdminAiModelEntryEntity kept = derived(21L, 100L, "openai:codex-oauth/kept", false);
        when(modelEntryMapper.selectList(any())).thenReturn(List.of(kept));

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.reactivated()).isEqualTo(1);
        assertThat(report.created()).isZero();
        assertThat(kept.getEnabled()).isTrue();
        verify(modelEntryMapper).updateById(kept);
    }

    @Test
    void claimsLegacyRowInPlaceWithoutChangingId() {
        // V75 前的 CLI 行（无通道、spec 不带前缀）：第一个发布该模型的通道原地认领，
        // 第二个通道另建一条；链成员 id 不漂移。
        givenProxy(usage(
                account("codex-a.json", "codex", List.of("gpt-5.5")),
                account("antigravity-b.json", "antigravity", List.of("gpt-5.5"))));
        AdminAiModelEntryEntity legacy = derived(77L, null, "openai:gpt-5.5", true);
        when(modelEntryMapper.selectList(any())).thenReturn(List.of(legacy));

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.claimed()).isEqualTo(1);
        assertThat(report.created()).isEqualTo(1);
        assertThat(legacy.getId()).isEqualTo(77L);
        assertThat(legacy.getModelSpec()).isEqualTo("openai:codex-oauth/gpt-5.5");
        assertThat(legacy.getDisplayName()).isEqualTo("gpt-5.5");
        assertThat(legacy.getChannelId()).isEqualTo(channels.get(0).getId());
        assertThat(legacy.getDerivedSource()).isEqualTo("PROXY");
        verify(modelEntryMapper).updateById(legacy);
    }

    @Test
    void duplicateLegacyRowsPreferDerivedAndNoneIsLost() {
        // 存量同一模型 id 有人工行（id 小）与派生行：派生行被认领；人工行留给下一个通道，
        // 没有下一个通道时保持原状——两行都不会掉出认领与停用的视野。
        givenProxy(usage(account("codex-a.json", "codex", List.of("gpt-6-sol"))));
        AdminAiModelEntryEntity manualRow = manual(2L, "openai:gpt-6-sol");
        AdminAiModelEntryEntity derivedRow = derived(11L, null, "openai:gpt-6-sol", true);
        AdminAiModelEntryEntity derivedOrphan = derived(12L, null, "openai:gone-model", true);
        when(modelEntryMapper.selectList(any())).thenReturn(List.of(manualRow, derivedRow, derivedOrphan));

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.claimed()).isEqualTo(1);
        assertThat(report.deactivated()).isEqualTo(1);
        assertThat(derivedRow.getModelSpec()).isEqualTo("openai:codex-oauth/gpt-6-sol");
        assertThat(manualRow.getModelSpec()).isEqualTo("openai:gpt-6-sol");
        assertThat(manualRow.getChannelId()).isNull();
        assertThat(derivedOrphan.getEnabled()).isFalse();
        verify(modelEntryMapper, never()).updateById(manualRow);
    }

    @Test
    void claimsManualLegacyRowButLeavesUnpublishedManualRowAlone() {
        givenProxy(usage(account("codex-a.json", "codex", List.of("manual-model"))));
        AdminAiModelEntryEntity manual = manual(78L, "openai:manual-model");
        AdminAiModelEntryEntity untouched = manual(79L, "openai:not-published");
        when(modelEntryMapper.selectList(any())).thenReturn(List.of(manual, untouched));

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.claimed()).isEqualTo(1);
        assertThat(report.deactivated()).isZero();
        assertThat(manual.getDisplayName()).isEqualTo("openai:manual-model");
        assertThat(manual.getDerivedSource()).isEqualTo("PROXY");
        assertThat(untouched.getEnabled()).isTrue();
        verify(modelEntryMapper, never()).updateById(untouched);
    }

    @Test
    void modelIdsAlreadyCarryingChannelPrefixAreNotPrefixedTwice() {
        // 账号写上 prefix 后，代理列出的模型 id 形如 codex-oauth/gpt-5.5。
        givenProxy(usage(account("codex-a.json", "codex", List.of("codex-oauth/gpt-5.5", "gpt-5.5"))));
        when(modelEntryMapper.selectList(any())).thenReturn(List.of());
        ArgumentCaptor<AdminAiModelEntryEntity> inserted = ArgumentCaptor.forClass(AdminAiModelEntryEntity.class);

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.created()).isEqualTo(1);
        verify(modelEntryMapper).insert(inserted.capture());
        assertThat(inserted.getValue().getModelSpec()).isEqualTo("openai:codex-oauth/gpt-5.5");
        assertThat(inserted.getValue().getDisplayName()).isEqualTo("gpt-5.5");
    }

    @Test
    void reportsPrefixFailure() {
        givenProxy(usage(account("codex-a.json", "codex", List.of("gpt-5.5"))));
        when(modelEntryMapper.selectList(any())).thenReturn(List.of());
        doThrow(new BusinessException(ErrorCode.EXTERNAL_DEPENDENCY_BLOCKED.getCode(), "proxy.unavailable"))
                .when(proxyServicesService)
                .assignCredentialPrefix("codex-a.json", "codex-oauth");

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.status()).isEqualTo("PREFIX_FAILED");
        assertThat(report.prefixFailed()).isEqualTo(1);
    }

    @Test
    void noClientKeyDoesNotCreateOauthChannel() {
        when(proxyServicesService.status()).thenReturn(status(true, true));
        when(proxyServicesService.usageSnapshotForSync())
                .thenReturn(usage(account("codex-a.json", "codex", List.of("gpt-5.5"))));
        when(proxyServicesService.listApiKeys()).thenReturn(new AdminProxyServicesApiKeysDto(List.of()));
        when(modelEntryMapper.selectList(any())).thenReturn(List.of());

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.status()).isEqualTo("NO_CLIENT_KEY");
        assertThat(report.skippedNoClientKey()).isEqualTo(1);
        assertThat(report.created()).isZero();
        assertThat(channels).isEmpty();
        verify(channelMapper, never()).insert(any(AdminAiModelChannelEntity.class));
    }

    @Test
    void unknownProviderAccountsAreIgnored() {
        givenProxy(usage(account("kimi-a.json", "kimi", List.of("kimi-k3"))));
        when(modelEntryMapper.selectList(any())).thenReturn(List.of());

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.created()).isZero();
        assertThat(channels).isEmpty();
        verify(proxyServicesService, never()).assignCredentialPrefix(anyString(), anyString());
    }

    private void givenProxy(AdminProxyServicesUsageDto usage) {
        when(proxyServicesService.status()).thenReturn(status(true, true));
        when(proxyServicesService.usageSnapshotForSync()).thenReturn(usage);
        when(proxyServicesService.listApiKeys()).thenReturn(new AdminProxyServicesApiKeysDto(List.of("cli-key")));
    }

    private static AdminProxyServicesStatusDto status(boolean reachable, boolean managementConfigured) {
        return new AdminProxyServicesStatusDto(
                "proxy-services", "http://proxy", reachable, managementConfigured, List.of(), null, null);
    }

    private static AdminProxyServicesUsageDto usage(AdminProxyServicesPublishedAccountDto... accounts) {
        return new AdminProxyServicesUsageDto("http://proxy/v1", true, List.of(accounts));
    }

    private static AdminProxyServicesPublishedAccountDto account(
            String name, String provider, List<String> modelIds) {
        return new AdminProxyServicesPublishedAccountDto(name, provider, false, false, modelIds);
    }

    private static AdminAiModelChannelEntity oauthChannel(long id, ChannelType type) {
        AdminAiModelChannelEntity channel = new AdminAiModelChannelEntity();
        channel.setId(id);
        channel.setChannelType(type.name());
        channel.setDisplayName(type.label());
        channel.setApiKey("enc:cli-key");
        channel.setBaseUrl("http://proxy/v1");
        return channel;
    }

    private static AdminAiModelEntryEntity derived(long id, Long channelId, String spec, boolean enabled) {
        AdminAiModelEntryEntity row = new AdminAiModelEntryEntity();
        row.setId(id);
        row.setChannelId(channelId);
        row.setMode("CLI");
        row.setModelSpec(spec);
        row.setDisplayName(spec);
        row.setEnabled(enabled);
        row.setDefaultEntry(false);
        row.setDerivedSource(AdminAiCliEntrySyncServiceImpl.DERIVED_SOURCE_PROXY);
        row.setApiKey("enc:cli-key");
        row.setBaseUrl("http://proxy/v1");
        return row;
    }

    private static AdminAiModelEntryEntity manual(long id, String spec) {
        AdminAiModelEntryEntity row = derived(id, null, spec, true);
        row.setDerivedSource(null);
        return row;
    }
}
