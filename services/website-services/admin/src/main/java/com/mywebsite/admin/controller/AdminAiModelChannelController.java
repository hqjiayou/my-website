package com.mywebsite.admin.controller;

import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelCatalogDto;
import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelDto;
import com.mywebsite.admin.dto.AdminAiModelChannelDtos.AdminAiModelChannelWriteRequest;
import com.mywebsite.admin.service.AdminAiModelChannelService;
import com.mywebsite.common.api.HttpMessageBody;
import com.mywebsite.common.api.ResponseMessages;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/ai/model-channels")
@Tag(name = "Admin · AI Model Channel")
@SecurityRequirement(name = "adminBearer")
public class AdminAiModelChannelController {

    private final AdminAiModelChannelService adminAiModelChannelService;

    public AdminAiModelChannelController(AdminAiModelChannelService adminAiModelChannelService) {
        this.adminAiModelChannelService = adminAiModelChannelService;
    }

    @GetMapping
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:read')")
    @Operation(summary = "通道目录：已接入类型＋现有通道（不含 key 正文）")
    public ResponseEntity<HttpMessageBody<AdminAiModelChannelCatalogDto>> catalog() {
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, adminAiModelChannelService.catalog()));
    }

    @PostMapping
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:update')")
    @Operation(summary = "新建 API Key 通道")
    public ResponseEntity<HttpMessageBody<AdminAiModelChannelDto>> create(
            @Valid @RequestBody AdminAiModelChannelWriteRequest request) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, adminAiModelChannelService.createChannel(request)));
    }

    @PutMapping("/{id}")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:update')")
    @Operation(summary = "更新 API Key 通道；apiKey 留空则保留原 key")
    public ResponseEntity<HttpMessageBody<AdminAiModelChannelDto>> update(
            @PathVariable long id, @Valid @RequestBody AdminAiModelChannelWriteRequest request) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, adminAiModelChannelService.updateChannel(id, request)));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:update')")
    @Operation(summary = "删除 API Key 通道（须先移除其下模型）")
    public ResponseEntity<HttpMessageBody<Void>> delete(@PathVariable long id) {
        adminAiModelChannelService.deleteChannel(id);
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, null));
    }
}
