package com.mywebsite.admin.service.impl;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.mywebsite.admin.constant.AdminAiModelChannelConstants.ChannelType;
import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelWriteRequest;
import com.mywebsite.admin.entity.AdminAiModelChannelEntity;
import com.mywebsite.admin.entity.AdminAiModelEntryEntity;
import com.mywebsite.admin.mapper.AdminAiModelChannelMapper;
import com.mywebsite.admin.mapper.AdminAiModelEntryMapper;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.infra.crypto.ModelEntryCipher;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/** 通道是凭据真相：换 key / 改地址要改写全部条目；OAUTH 通道不可人工写。 */
@ExtendWith(MockitoExtension.class)
class AdminAiModelChannelServiceImplTest {

    @Mock
    private AdminAiModelChannelMapper channelMapper;

    @Mock
    private AdminAiModelEntryMapper entryMapper;

    @Mock
    private ModelEntryCipher cipher;

    private AdminAiModelChannelServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new AdminAiModelChannelServiceImpl(channelMapper, entryMapper, cipher);
        lenient().when(cipher.encrypt(anyString())).thenAnswer(invocation -> "enc:" + invocation.getArgument(0));
        lenient().when(cipher.decrypt(any())).thenAnswer(invocation -> {
            String raw = invocation.getArgument(0);
            return raw != null && raw.startsWith("enc:") ? raw.substring(4) : raw;
        });
    }

    @Test
    void updateKeyRewritesEveryEntryOfChannel() {
        AdminAiModelChannelEntity channel = channel(7L, ChannelType.OPENAI_API, "enc:old", null);
        when(channelMapper.selectById(7L)).thenReturn(channel);
        when(channelMapper.updateById(any(AdminAiModelChannelEntity.class))).thenReturn(1);
        when(entryMapper.updateById(any(AdminAiModelEntryEntity.class))).thenReturn(1);
        AdminAiModelEntryEntity a = entry(1L, 7L);
        AdminAiModelEntryEntity b = entry(2L, 7L);
        when(entryMapper.selectList(any())).thenReturn(List.of(a, b));

        service.updateChannel(7L, new AdminAiModelChannelWriteRequest(
                "OPENAI_API", "OpenAI", "sk-new", "https://api.example.com/v1/", 3));

        assertThat(a.getApiKey()).isEqualTo("enc:sk-new");
        assertThat(b.getApiKey()).isEqualTo("enc:sk-new");
        assertThat(a.getBaseUrl()).isEqualTo(channel.getBaseUrl());
        verify(entryMapper).updateById(a);
        verify(entryMapper).updateById(b);
    }

    @Test
    void updateKeyFailsWhenEntryOptimisticLockMisses() {
        AdminAiModelChannelEntity channel = channel(7L, ChannelType.OPENAI_API, "enc:old", null);
        when(channelMapper.selectById(7L)).thenReturn(channel);
        when(channelMapper.updateById(any(AdminAiModelChannelEntity.class))).thenReturn(1);
        when(entryMapper.selectList(any())).thenReturn(List.of(entry(1L, 7L)));
        when(entryMapper.updateById(any(AdminAiModelEntryEntity.class))).thenReturn(0);

        assertThatThrownBy(() -> service.updateChannel(7L, new AdminAiModelChannelWriteRequest(
                        "OPENAI_API", "OpenAI", "sk-new", null, 3)))
                .isInstanceOf(BusinessException.class)
                .extracting(ex -> ((BusinessException) ex).getCode())
                .isEqualTo(ErrorCode.CONFLICT.getCode());
    }

    @Test
    void renameOnlyDoesNotTouchEntries() {
        AdminAiModelChannelEntity channel = channel(7L, ChannelType.OPENAI_API, "enc:old", null);
        when(channelMapper.selectById(7L)).thenReturn(channel);
        when(channelMapper.updateById(any(AdminAiModelChannelEntity.class))).thenReturn(1);
        when(entryMapper.selectList(any())).thenReturn(List.of(entry(1L, 7L)));

        service.updateChannel(7L, new AdminAiModelChannelWriteRequest("OPENAI_API", "Renamed", null, null, 3));

        assertThat(channel.getApiKey()).isEqualTo("enc:old");
        verify(entryMapper, never()).updateById(any(AdminAiModelEntryEntity.class));
    }

    @Test
    void oauthChannelCannotBeWritten() {
        when(channelMapper.selectById(3L)).thenReturn(channel(3L, ChannelType.CODEX_OAUTH, "enc:cli", null));

        assertThatThrownBy(() -> service.updateChannel(3L, new AdminAiModelChannelWriteRequest(
                        "CODEX_OAUTH", "x", "k", null, 0)))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> service.createChannel(new AdminAiModelChannelWriteRequest(
                        "CODEX_OAUTH", "x", "k", null, null)))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void reservedTypeCannotBeCreated() {
        assertThatThrownBy(() -> service.createChannel(new AdminAiModelChannelWriteRequest(
                        ChannelType.VERTEX_AI.name(), "x", "k", null, null)))
                .isInstanceOf(BusinessException.class);
        verify(channelMapper, never()).insert(any(AdminAiModelChannelEntity.class));
    }

    @Test
    void deleteRejectsChannelWithEntries() {
        when(channelMapper.selectById(7L)).thenReturn(channel(7L, ChannelType.OPENAI_API, "enc:k", null));
        when(entryMapper.selectList(any())).thenReturn(List.of(entry(1L, 7L)));

        assertThatThrownBy(() -> service.deleteChannel(7L)).isInstanceOf(BusinessException.class);
        verify(channelMapper, never()).deleteById(any(Long.class));
    }

    private static AdminAiModelChannelEntity channel(long id, ChannelType type, String apiKey, String baseUrl) {
        AdminAiModelChannelEntity channel = new AdminAiModelChannelEntity();
        channel.setId(id);
        channel.setChannelType(type.name());
        channel.setDisplayName(type.label());
        channel.setApiKey(apiKey);
        channel.setBaseUrl(baseUrl);
        channel.setVersion(3);
        return channel;
    }

    private static AdminAiModelEntryEntity entry(long id, long channelId) {
        AdminAiModelEntryEntity entry = new AdminAiModelEntryEntity();
        entry.setId(id);
        entry.setChannelId(channelId);
        entry.setApiKey("enc:old");
        entry.setEnabled(true);
        return entry;
    }
}
