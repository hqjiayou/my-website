package com.mywebsite.admin.service.impl;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.mywebsite.admin.dto.AdminAiModelEntryDtos.AdminAiCliEntrySyncReportDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesApiKeysDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesPublishedAccountDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesStatusDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesUsageDto;
import com.mywebsite.admin.entity.AdminAiModelEntryEntity;
import com.mywebsite.admin.mapper.AdminAiModelEntryMapper;
import com.mywebsite.admin.service.AdminProxyServicesService;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.infra.crypto.ModelEntryCipher;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/**
 * CLI 派生同步安全闸与人工行认领（Issue #248）。
 *
 * <ul>
 *   <li>不可信快照不得批量停用派生行；
 *   <li>可信空期望集才允许停用；
 *   <li>同 spec 人工行原地认领，id 不变。
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
class AdminAiCliEntrySyncServiceImplTest {

    @Mock
    private AdminAiModelEntryMapper modelEntryMapper;

    @Mock
    private AdminProxyServicesService proxyServicesService;

    @Mock
    private ModelEntryCipher cipher;

    private AdminAiCliEntrySyncServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new AdminAiCliEntrySyncServiceImpl(modelEntryMapper, proxyServicesService, cipher);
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
    }

    @Test
    void trustedEmptyDesiredDeactivatesStaleDerivedRows() {
        when(proxyServicesService.status()).thenReturn(status(true, true));
        when(proxyServicesService.usageSnapshotForSync())
                .thenReturn(new AdminProxyServicesUsageDto("http://proxy/v1", false, List.of()));
        when(proxyServicesService.listApiKeys()).thenReturn(new AdminProxyServicesApiKeysDto(List.of("cli-key")));
        AdminAiModelEntryEntity stale = derived(11L, "openai:gone", true);
        when(modelEntryMapper.selectList(any())).thenReturn(List.of(stale));

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.status()).isEqualTo("OK");
        assertThat(report.deactivated()).isEqualTo(1);
        assertThat(stale.getEnabled()).isFalse();
        verify(modelEntryMapper).updateById(stale);
        verify(modelEntryMapper, never()).insert(any(AdminAiModelEntryEntity.class));
    }

    @Test
    void syncReactivatesAndCreatesFromTrustedSnapshot() {
        when(proxyServicesService.status()).thenReturn(status(true, true));
        when(proxyServicesService.usageSnapshotForSync())
                .thenReturn(usage(account("codex", "codex", List.of("gpt-x", "kept"))));
        when(proxyServicesService.listApiKeys()).thenReturn(new AdminProxyServicesApiKeysDto(List.of("cli-key")));
        when(cipher.encrypt("cli-key")).thenReturn("enc:cli-key");
        when(cipher.decrypt("enc:old")).thenReturn("old");

        AdminAiModelEntryEntity disabledKept = derived(21L, "openai:kept", false);
        disabledKept.setApiKey("enc:old");
        AtomicInteger selects = new AtomicInteger();
        when(modelEntryMapper.selectList(any())).thenAnswer(invocation -> {
            if (selects.getAndIncrement() == 0) {
                return List.of(disabledKept);
            }
            return List.of();
        });

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.status()).isEqualTo("OK");
        assertThat(report.reactivated()).isEqualTo(1);
        assertThat(report.created()).isEqualTo(1);
        assertThat(report.deactivated()).isZero();
        assertThat(disabledKept.getEnabled()).isTrue();
        ArgumentCaptor<AdminAiModelEntryEntity> inserted = ArgumentCaptor.forClass(AdminAiModelEntryEntity.class);
        verify(modelEntryMapper).insert(inserted.capture());
        assertThat(inserted.getValue().getModelSpec()).isEqualTo("openai:gpt-x");
        assertThat(inserted.getValue().getDerivedSource()).isEqualTo("PROXY");
    }

    @Test
    void claimsManualRowInPlaceWithoutChangingId() {
        when(proxyServicesService.status()).thenReturn(status(true, true));
        when(proxyServicesService.usageSnapshotForSync())
                .thenReturn(usage(account("codex", "codex", List.of("manual-model"))));
        when(proxyServicesService.listApiKeys()).thenReturn(new AdminProxyServicesApiKeysDto(List.of("cli-key")));
        when(cipher.encrypt("cli-key")).thenReturn("enc:cli-key");

        AdminAiModelEntryEntity manual = manual(77L, "openai:manual-model", true);
        AtomicInteger selects = new AtomicInteger();
        when(modelEntryMapper.selectList(any())).thenAnswer(invocation -> {
            if (selects.getAndIncrement() == 0) {
                return List.of();
            }
            return List.of(manual);
        });

        AdminAiCliEntrySyncReportDto report = service.syncFromProxy();

        assertThat(report.status()).isEqualTo("OK");
        assertThat(report.claimed()).isEqualTo(1);
        assertThat(report.created()).isZero();
        assertThat(manual.getId()).isEqualTo(77L);
        assertThat(manual.getDerivedSource()).isEqualTo("PROXY");
        assertThat(manual.getEnabled()).isTrue();
        assertThat(manual.getApiKey()).isEqualTo("enc:cli-key");
        verify(modelEntryMapper).updateById(manual);
        verify(modelEntryMapper, never()).insert(any(AdminAiModelEntryEntity.class));
    }

    private static AdminProxyServicesStatusDto status(boolean reachable, boolean managementConfigured) {
        return new AdminProxyServicesStatusDto(
                "proxy-services", "http://proxy", reachable, managementConfigured, List.of(), null);
    }

    private static AdminProxyServicesUsageDto usage(AdminProxyServicesPublishedAccountDto... accounts) {
        return new AdminProxyServicesUsageDto("http://proxy/v1", true, List.of(accounts));
    }

    private static AdminProxyServicesPublishedAccountDto account(
            String name, String provider, List<String> modelIds) {
        return new AdminProxyServicesPublishedAccountDto(name, provider, false, false, modelIds);
    }

    private static AdminAiModelEntryEntity derived(long id, String spec, boolean enabled) {
        AdminAiModelEntryEntity row = new AdminAiModelEntryEntity();
        row.setId(id);
        row.setMode("CLI");
        row.setModelSpec(spec);
        row.setDisplayName(spec);
        row.setEnabled(enabled);
        row.setDefaultEntry(false);
        row.setDerivedSource(AdminAiCliEntrySyncServiceImpl.DERIVED_SOURCE_PROXY);
        row.setApiKey("enc:old");
        row.setBaseUrl("http://proxy/v1");
        return row;
    }

    private static AdminAiModelEntryEntity manual(long id, String spec, boolean enabled) {
        AdminAiModelEntryEntity row = derived(id, spec, enabled);
        row.setDerivedSource(null);
        return row;
    }
}
