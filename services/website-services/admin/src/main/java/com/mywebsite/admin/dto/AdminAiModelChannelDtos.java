package com.mywebsite.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;
import java.util.List;

public final class AdminAiModelChannelDtos {

    private AdminAiModelChannelDtos() {}

    /**
     * 已接入的通道类型（预留类型不返回）。{@code cpaProvider}/{@code cpaPrefix} 只有 OAUTH 类有值：
     * 前者用于把代理账号归到通道，后者是写进账号的路由前缀。
     */
    public record AdminAiModelChannelTypeDto(
            String type,
            String brand,
            String authType,
            String entryMode,
            String protocolPrefix,
            String cpaProvider,
            String cpaPrefix) {}

    /**
     * 通道行：不含 apiKey 正文。OAUTH 通道的 key 是代理客户端 key（同步维护），
     * 同样只给末尾提示。{@code entryCount}/{@code enabledEntryCount} 只计未删条目。
     */
    public record AdminAiModelChannelDto(
            Long id,
            String channelType,
            String brand,
            String authType,
            String displayName,
            boolean apiKeyConfigured,
            String apiKeyHint,
            String baseUrl,
            int entryCount,
            int enabledEntryCount,
            Integer version,
            OffsetDateTime updatedAt) {}

    /** 通道目录：类型目录＋现有通道＋尚未归属通道的存量条目数（CLI 行待同步归属、未知前缀 KEY 行）。 */
    public record AdminAiModelChannelCatalogDto(
            List<AdminAiModelChannelTypeDto> types,
            List<AdminAiModelChannelDto> channels,
            int unassignedEntryCount) {}

    /** 只用于 API_KEY 类通道；OAUTH 通道由 CLI 同步维护。apiKey 更新时留空即保留原值。 */
    public record AdminAiModelChannelWriteRequest(
            @NotBlank @Size(max = 32) String channelType,
            @NotBlank @Size(max = 128) String displayName,
            @Size(max = 4096) String apiKey,
            @Size(max = 512) String baseUrl,
            Integer version) {}
}
