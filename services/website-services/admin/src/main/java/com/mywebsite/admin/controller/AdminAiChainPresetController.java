package com.mywebsite.admin.controller;

import com.mywebsite.admin.dto.AdminAiChainPresetDtos.AdminAiChainPresetCreateRequest;
import com.mywebsite.admin.dto.AdminAiChainPresetDtos.AdminAiChainPresetDto;
import com.mywebsite.admin.dto.AdminAiChainPresetDtos.AdminAiChainPresetUpdateRequest;
import com.mywebsite.admin.service.AdminAiChainPresetService;
import com.mywebsite.common.api.HttpMessageBody;
import com.mywebsite.common.api.ResponseMessages;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.util.List;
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

/**
 * 对话链模板库 CRUD（Issue #210 UoW-7 引入，#214 UoW-3 降级为模板）。权限码复用
 * 模型入口口径（读 {@code admin:ai-model:read}、写 {@code admin:ai-model:update}），
 * 不新增 RBAC 种子。模板不再被 agent 引用（套用是拷贝），删除无拦截；
 * agent 自有链的读写见 {@code AdminAgentChainController}。
 */
@RestController
@RequestMapping("/api/admin/ai/chain-presets")
@Tag(name = "Admin · AI Chain Presets")
@SecurityRequirement(name = "adminBearer")
public class AdminAiChainPresetController {

    private final AdminAiChainPresetService chainPresetService;

    public AdminAiChainPresetController(AdminAiChainPresetService chainPresetService) {
        this.chainPresetService = chainPresetService;
    }

    @GetMapping
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:read')")
    @Operation(summary = "列出对话链预设")
    public ResponseEntity<HttpMessageBody<List<AdminAiChainPresetDto>>> list() {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, chainPresetService.listPresets()));
    }

    @GetMapping("/{id}")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:read')")
    @Operation(summary = "查看对话链预设")
    public ResponseEntity<HttpMessageBody<AdminAiChainPresetDto>> get(@PathVariable long id) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, chainPresetService.getPreset(id)));
    }

    @PostMapping
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:update')")
    @Operation(summary = "新建对话链预设")
    public ResponseEntity<HttpMessageBody<AdminAiChainPresetDto>> create(
            @Valid @RequestBody AdminAiChainPresetCreateRequest request) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, chainPresetService.createPreset(request)));
    }

    @PutMapping("/{id}")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:update')")
    @Operation(summary = "更新对话链预设（名称与成员及顺序）")
    public ResponseEntity<HttpMessageBody<AdminAiChainPresetDto>> update(
            @PathVariable long id, @Valid @RequestBody AdminAiChainPresetUpdateRequest request) {
        return ResponseEntity.ok(new HttpMessageBody<>(
                ResponseMessages.SUCCESS, chainPresetService.updatePreset(id, request)));
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:update')")
    @Operation(summary = "软删链模板（模板不被引用，无引用拦截）")
    public ResponseEntity<HttpMessageBody<Void>> delete(@PathVariable long id) {
        chainPresetService.deletePreset(id);
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, null));
    }
}
