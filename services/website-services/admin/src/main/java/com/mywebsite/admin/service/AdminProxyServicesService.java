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
}
