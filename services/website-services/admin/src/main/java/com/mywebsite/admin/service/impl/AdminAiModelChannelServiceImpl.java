package com.mywebsite.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mywebsite.admin.constant.AdminAiModelChannelConstants.ChannelType;
import com.mywebsite.admin.constant.AdminAiModelChannelMessageKeys;
import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelCatalogDto;
import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelDto;
import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelTypeDto;
import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelWriteRequest;
import com.mywebsite.admin.entity.AdminAiModelChannelEntity;
import com.mywebsite.admin.entity.AdminAiModelEntryEntity;
import com.mywebsite.admin.mapper.AdminAiModelChannelMapper;
import com.mywebsite.admin.mapper.AdminAiModelEntryMapper;
import com.mywebsite.admin.service.AdminAiModelChannelService;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.infra.crypto.ModelEntryCipher;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

/**
 * 通道是凭据真相（V75）：条目上的 api_key/base_url 是物化副本，组链与网关只读条目。
 * 所以 API_KEY 通道换 key 或改地址时，必须在同一事务里改写该通道全部条目。
 * OAUTH 通道只由 CLI 同步（{@code AdminAiCliEntrySyncServiceImpl}）创建与维护。
 */
@Service
public class AdminAiModelChannelServiceImpl implements AdminAiModelChannelService {

    private final AdminAiModelChannelMapper channelMapper;
    private final AdminAiModelEntryMapper entryMapper;
    private final ModelEntryCipher cipher;

    public AdminAiModelChannelServiceImpl(
            AdminAiModelChannelMapper channelMapper, AdminAiModelEntryMapper entryMapper, ModelEntryCipher cipher) {
        this.channelMapper = channelMapper;
        this.entryMapper = entryMapper;
        this.cipher = cipher;
    }

    @Override
    @Transactional
    public AdminAiModelChannelCatalogDto catalog() {
        List<AdminAiModelEntryEntity> entries = entryMapper.selectList(new LambdaQueryWrapper<>());
        Map<Long, int[]> counts = new HashMap<>();
        int unassigned = 0;
        for (AdminAiModelEntryEntity entry : entries) {
            if (entry.getChannelId() == null) {
                unassigned++;
                continue;
            }
            int[] count = counts.computeIfAbsent(entry.getChannelId(), id -> new int[2]);
            count[0]++;
            if (Boolean.TRUE.equals(entry.getEnabled())) {
                count[1]++;
            }
        }
        List<AdminAiModelChannelTypeDto> types = Arrays.stream(ChannelType.values())
                .filter(ChannelType::supported)
                .map(type -> new AdminAiModelChannelTypeDto(
                        type.name(),
                        type.brand(),
                        type.authType(),
                        type.entryMode(),
                        type.protocolPrefix(),
                        type.cpaProvider(),
                        type.cpaPrefix()))
                .toList();
        List<AdminAiModelChannelDto> channels = channelMapper
                .selectList(new LambdaQueryWrapper<AdminAiModelChannelEntity>()
                        .orderByAsc(AdminAiModelChannelEntity::getId))
                .stream()
                .filter(channel -> ChannelType.supportedOf(channel.getChannelType()).isPresent())
                .map(channel -> toDto(channel, counts.getOrDefault(channel.getId(), new int[2])))
                .toList();
        return new AdminAiModelChannelCatalogDto(types, channels, unassigned);
    }

    @Override
    @Transactional
    public AdminAiModelChannelDto createChannel(AdminAiModelChannelWriteRequest request) {
        ChannelType type = requireApiKeyType(request.channelType());
        if (!StringUtils.hasText(request.apiKey())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST.getCode(), AdminAiModelChannelMessageKeys.API_KEY_REQUIRED);
        }
        AdminAiModelChannelEntity channel = new AdminAiModelChannelEntity();
        channel.setChannelType(type.name());
        channel.setDisplayName(request.displayName().trim());
        channel.setApiKey(cipher.encrypt(request.apiKey().trim()));
        channel.setBaseUrl(AdminAiModelEntryServiceImpl.normalizeBaseUrl(request.baseUrl()));
        channelMapper.insert(channel);
        return toDto(requireChannel(channel.getId()), new int[2]);
    }

    @Override
    @Transactional
    public AdminAiModelChannelDto updateChannel(long id, AdminAiModelChannelWriteRequest request) {
        if (request.version() == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
        AdminAiModelChannelEntity channel = requireChannel(id);
        ChannelType type = requireApiKeyType(channel.getChannelType());
        if (!type.name().equals(request.channelType().trim())) {
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
        String baseUrl = AdminAiModelEntryServiceImpl.normalizeBaseUrl(request.baseUrl());
        boolean keyChanged = StringUtils.hasText(request.apiKey());
        boolean baseUrlChanged = !Objects.equals(channel.getBaseUrl(), baseUrl);
        channel.setDisplayName(request.displayName().trim());
        if (keyChanged) {
            channel.setApiKey(cipher.encrypt(request.apiKey().trim()));
        }
        channel.setBaseUrl(baseUrl);
        channel.setVersion(request.version());
        if (channelMapper.updateById(channel) == 0) {
            throw new BusinessException(ErrorCode.CONFLICT);
        }
        if (keyChanged || baseUrlChanged) {
            for (AdminAiModelEntryEntity entry : entriesOf(id)) {
                entry.setApiKey(channel.getApiKey());
                entry.setBaseUrl(baseUrl);
                // 与通道本体同口径：乐观锁冲突时整单失败，避免通道已换 key、条目仍留旧凭据。
                if (entryMapper.updateById(entry) == 0) {
                    throw new BusinessException(ErrorCode.CONFLICT);
                }
            }
        }
        AdminAiModelChannelEntity saved = requireChannel(id);
        return toDto(saved, countOf(entriesOf(id)));
    }

    @Override
    @Transactional
    public void deleteChannel(long id) {
        AdminAiModelChannelEntity channel = requireChannel(id);
        requireApiKeyType(channel.getChannelType());
        if (!entriesOf(id).isEmpty()) {
            throw new BusinessException(ErrorCode.CONFLICT.getCode(), AdminAiModelChannelMessageKeys.HAS_ENTRIES);
        }
        channel.setDeletedAt(OffsetDateTime.now(ZoneOffset.UTC));
        channelMapper.updateById(channel);
        channelMapper.deleteById(id);
    }

    private List<AdminAiModelEntryEntity> entriesOf(long channelId) {
        return entryMapper.selectList(new LambdaQueryWrapper<AdminAiModelEntryEntity>()
                .eq(AdminAiModelEntryEntity::getChannelId, channelId));
    }

    private static int[] countOf(List<AdminAiModelEntryEntity> entries) {
        int enabled = (int) entries.stream().filter(entry -> Boolean.TRUE.equals(entry.getEnabled())).count();
        return new int[] {entries.size(), enabled};
    }

    private AdminAiModelChannelEntity requireChannel(long id) {
        AdminAiModelChannelEntity channel = channelMapper.selectById(id);
        if (channel == null) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        return channel;
    }

    /** 管理面只能写 API_KEY 类通道：OAUTH 通道归 CLI 同步，预留类型尚未接入。 */
    private static ChannelType requireApiKeyType(String raw) {
        ChannelType type = ChannelType.supportedOf(raw)
                .orElseThrow(() -> new BusinessException(
                        ErrorCode.BAD_REQUEST.getCode(), AdminAiModelChannelMessageKeys.TYPE_UNSUPPORTED));
        if (type.oauth()) {
            throw new BusinessException(ErrorCode.CONFLICT.getCode(), AdminAiModelChannelMessageKeys.OAUTH_MANAGED);
        }
        return type;
    }

    private AdminAiModelChannelDto toDto(AdminAiModelChannelEntity channel, int[] count) {
        ChannelType type = ChannelType.supportedOf(channel.getChannelType()).orElseThrow();
        String plain = cipher.decrypt(channel.getApiKey());
        return new AdminAiModelChannelDto(
                channel.getId(),
                type.name(),
                type.brand(),
                type.authType(),
                channel.getDisplayName(),
                StringUtils.hasText(plain),
                AdminAiModelEntryServiceImpl.apiKeyHint(plain),
                channel.getBaseUrl(),
                count[0],
                count[1],
                channel.getVersion(),
                channel.getUpdatedAt());
    }
}
