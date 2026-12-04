package com.mywebsite.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.OffsetDateTime;

public final class AdminAiModelEntryDtos {

    private AdminAiModelEntryDtos() {}

    /**
     * 不含 apiKey。短密钥只显示占位，避免末尾提示把整把 key 露出去。
     * {@code sourceAgentId} 是来源标注（平台化前所属 agent，Issue #210 UoW-6），
     * 平台原生入口为 null；原 {@code agentId} 作用域字段已随入口平台化退役。
     */
    public record AdminAiModelEntryDto(
            Long id,
            String displayName,
            String modelSpec,
            boolean apiKeyConfigured,
            String apiKeyHint,
            String baseUrl,
            Long sourceAgentId,
            String embeddingSpec,
            boolean enabled,
            boolean defaultEntry,
            Integer version,
            OffsetDateTime updatedAt,
            String mode,
            String alias,
            boolean derived,
            String derivedSource,
            Long channelId) {}

    /**
     * 写入请求不再带 agent 作用域：入口一律平台注册（Issue #210 UoW-6）。
     * 条目挂在 API_KEY 类通道下（V75）：key、地址、模式都取自通道；{@code modelSpec}
     * 可只写模型 id，服务端补通道协议前缀。OAUTH 通道的条目只由 CLI 同步生成。
     * {@code channelId} 可空仅用于更新本身无通道的存量条目；新建仍必须挂通道。
     */
    public record AdminAiModelEntryWriteRequest(
            Long channelId,
            @NotBlank @Size(max = 128) String displayName,
            @NotBlank @Size(max = 256) String modelSpec,
            @Size(max = 256) String embeddingSpec,
            @NotNull Boolean enabled,
            @NotNull Boolean defaultEntry,
            Integer version,
            @Size(max = 64) String alias) {}

    /**
     * CLI 派生条目同步报告（Issue #214 UoW-2；Issue #248）。{@code status} 为 OK /
     * PROXY_UNAVAILABLE（代理不可达或管理面未配置，未做任何变更）/
     * SNAPSHOT_UNAVAILABLE（可达但账号／模型快照不可信，未做任何变更）/
     * NO_CLIENT_KEY（代理就绪但无客户端 key，新模型只能跳过）/
     * PREFIX_FAILED（有账号的通道路由前缀没写成功，该通道请求会找不到账号）。
     * {@code claimed} 是存量无通道 CLI 行按模型 id 原地归到通道的行数（id 不变）；
     * {@code deactivated} 是代理侧已消失模型被停用的派生行数（不硬删）；
     * {@code prefixEnforced} 为代理 force-model-prefix，读不到时为 null。
     */
    public record AdminAiCliEntrySyncReportDto(
            String status,
            boolean proxyReady,
            int created,
            int claimed,
            int reactivated,
            int deactivated,
            int unchanged,
            int skippedNoClientKey,
            int prefixAssigned,
            int prefixFailed,
            Boolean prefixEnforced) {}
}
