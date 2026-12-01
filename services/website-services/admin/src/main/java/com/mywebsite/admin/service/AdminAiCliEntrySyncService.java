package com.mywebsite.admin.service;

import com.mywebsite.admin.dto.AdminAiModelEntryDtos.AdminAiCliEntrySyncReportDto;

/**
 * CLI 派生条目同步（Issue #214 UoW-2；Issue #248 安全闸／认领）：把 CLI 代理
 * 当前账号放出的模型物化为 {@code agent_model_entry} 的派生行（mode=CLI、
 * derived_source=PROXY），使组链引用目标与人工登记条目同表同口径。同步维护
 * 派生行；同 spec 的存量人工 CLI 行原地认领为派生（id 不变）。
 */
public interface AdminAiCliEntrySyncService {

    /**
     * 按代理当前状态同步一次。代理不可达或管理面未配置 → status=PROXY_UNAVAILABLE；
     * 快照不可信（账号／模型清单拉取失败）→ status=SNAPSHOT_UNAVAILABLE，均不做变更。
     * 代理侧已消失的模型只停用派生行不硬删。
     */
    AdminAiCliEntrySyncReportDto syncFromProxy();
}
