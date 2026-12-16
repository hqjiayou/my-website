package com.mywebsite.admin.controller;

import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryPolicyDto;
import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryPolicyUpdateRequest;
import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemorySummaryDto;
import com.mywebsite.admin.service.AdminAgentMemoryService;
import com.mywebsite.common.api.HttpMessageBody;
import com.mywebsite.common.api.ResponseMessages;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Agent 记忆策略（V4 BE-2a）：工作副本字段，读写权限与 Prompt 同组
 * （{@code admin:ai-prompt:read} / {@code admin:ai-prompt:update}，不新增权限码）。
 */
@RestController
@RequestMapping("/api/admin/agents/{agentId}/ai")
@Tag(name = "Admin · Agent AI Memory")
@SecurityRequirement(name = "adminBearer")
public class AdminAgentMemoryController {

    private final AdminAgentMemoryService memoryService;

    public AdminAgentMemoryController(AdminAgentMemoryService memoryService) {
        this.memoryService = memoryService;
    }

    @GetMapping("/memory-policy")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-prompt:read')")
    @Operation(summary = "查看 agent 记忆策略（OFF / READ_ONLY / ON）")
    public ResponseEntity<HttpMessageBody<AdminAgentMemoryPolicyDto>> getPolicy(@PathVariable long agentId) {
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, memoryService.getPolicy(agentId)));
    }

    @GetMapping("/memories/summary")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-prompt:read')")
    @Operation(summary = "记忆治理摘要：条数 / 用户数 / 最近写入时间（不含正文，V4 BE-2b）")
    public ResponseEntity<HttpMessageBody<AdminAgentMemorySummaryDto>> summary(@PathVariable long agentId) {
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, memoryService.summary(agentId)));
    }

    @GetMapping("/memories/audit")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-prompt:read')")
    @Operation(summary = "记忆审计：最近的查看摘要 / 改策略 / 保留期清理记录（不含正文，V4 BE-2d）")
    public ResponseEntity<HttpMessageBody<java.util.List<com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryAuditEntryDto>>>
            audit(@PathVariable long agentId, @RequestParam(defaultValue = "50") int limit) {
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, memoryService.audit(agentId, limit)));
    }

    @PutMapping("/memory-policy")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-prompt:update')")
    @Operation(summary = "保存 agent 记忆策略到工作副本（发布后对 Portal 生效）")
    public ResponseEntity<HttpMessageBody<AdminAgentMemoryPolicyDto>> updatePolicy(
            @PathVariable long agentId, @Valid @RequestBody AdminAgentMemoryPolicyUpdateRequest request) {
        return ResponseEntity.ok(new HttpMessageBody<>(
                ResponseMessages.SUCCESS, memoryService.updatePolicy(agentId, request.memoryMode())));
    }
}
