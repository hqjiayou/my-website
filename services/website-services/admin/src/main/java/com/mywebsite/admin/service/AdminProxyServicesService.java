package com.mywebsite.admin.service;

import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesApiKeysDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesLoginDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesLoginStatusDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesStatusDto;
import com.mywebsite.admin.dto.AdminProxyServicesDtos.AdminProxyServicesUsageDto;

public interface AdminProxyServicesService {

    AdminProxyServicesStatusDto status();

    AdminProxyServicesApiKeysDto listApiKeys();

    String createApiKey(String apiKey);

    void deleteApiKey(String apiKey);

    AdminProxyServicesLoginDto startLogin(String provider);

    AdminProxyServicesLoginStatusDto loginStatus(String state);

    AdminProxyServicesUsageDto usage();

    /**
     * CLI 派生同步专用快照（Issue #248）：账号列表或任一可用账号的模型清单
     * 拉取失败时抛 {@code EXTERNAL_DEPENDENCY_BLOCKED}，不把 fail-silent 空结果
     * 当成「远端无模型」。管理面展示仍用 {@link #usage()} 的宽松口径。
     */
    AdminProxyServicesUsageDto usageSnapshotForSync();

    /**
     * 给代理账号写路由前缀（{@code PATCH /v8/management/credentials/fields}）：之后请求模型名
     * 带 {@code prefix/} 只命中带该前缀的账号，即把请求钉在一个通道上。失败抛
     * {@code EXTERNAL_DEPENDENCY_BLOCKED}。
     */
    void assignCredentialPrefix(String credentialName, String prefix);

    /**
     * 代理的 {@code routing.force-model-prefix}：true 时不带前缀的请求不会落到带前缀的账号。
     * 读不到时返回 null（未知，不当成关闭）。
     */
    Boolean forceModelPrefixEnabled();
}
