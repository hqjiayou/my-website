package com.mywebsite.admin.service;

import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelCatalogDto;
import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelDto;
import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelWriteRequest;

public interface AdminAiModelChannelService {

    /** 已接入的类型目录＋现有通道（含条目计数）＋未归属条目数。 */
    AdminAiModelChannelCatalogDto catalog();

    /** 新建 API_KEY 类通道；OAUTH 与预留类型拒绝。 */
    AdminAiModelChannelDto createChannel(AdminAiModelChannelWriteRequest request);

    /** 改 API_KEY 类通道；key/地址变更同步改写该通道全部条目的物化凭据。 */
    AdminAiModelChannelDto updateChannel(long id, AdminAiModelChannelWriteRequest request);

    /** 删 API_KEY 类通道；仍有未删条目时拒绝。 */
    void deleteChannel(long id);
}
