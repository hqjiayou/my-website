package com.mywebsite.admin.controller;

import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentPublishRequest;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentPublishedRevisionDetailDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentPublishedRevisionListItemDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentRestoreRequest;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentRestoreResultDto;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentSetLiveRequest;
import com.mywebsite.admin.dto.AdminAgentPublishedRevisionDtos.AdminAgentWorkingCopySnapshotDto;
import com.mywebsite.admin.service.AdminAgentPublishedRevisionService;
import com.mywebsite.common.api.HttpMessageBody;
import com.mywebsite.common.api.ResponseMessages;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Agent Studio Publish：从当前工作副本冻结 Runtime Bundle，推进 live 指针。
 * Save（各 PUT）与 Publish 分离；无 PUT/PATCH（修订 append-only）。
 */
@RestController
@RequestMapping("/api/admin/agents/{agentId}/ai")
@Tag(name = "Admin · Agent AI Published Revisions")
@SecurityRequirement(name = "adminBearer")
public class AdminAgentPublishedRevisionController {

    private static final String PUBLISHED_REVISIONS = "/published-revisions";

    private final AdminAgentPublishedRevisionService publishedRevisionService;

    public AdminAgentPublishedRevisionController(AdminAgentPublishedRevisionService publishedRevisionService) {
        this.publishedRevisionService = publishedRevisionService;
    }

    @PostMapping(PUBLISHED_REVISIONS)
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:update')")
    @Operation(summary = "Publish：冻结当前工作副本为不可变修订并切 live（同 hash 空转 409；expectedLiveRevisionNo 前置条件已有 live 时不可省略，仅首发可 null）")
    public ResponseEntity<HttpMessageBody<AdminAgentPublishedRevisionDetailDto>> publish(
            @PathVariable long agentId, @Valid @RequestBody(required = false) AdminAgentPublishRequest request) {
        String note = request == null ? null : request.note();
        Integer expectedLive = request == null ? null : request.expectedLiveRevisionNo();
        return ResponseEntity.ok(new HttpMessageBody<>(
                ResponseMessages.SUCCESS, publishedRevisionService.publish(agentId, note, expectedLive)));
    }

    @GetMapping(PUBLISHED_REVISIONS)
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:list')")
    @Operation(summary = "已发布修订列表（不含大正文）")
    public ResponseEntity<HttpMessageBody<List<AdminAgentPublishedRevisionListItemDto>>> list(
            @PathVariable long agentId) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, publishedRevisionService.list(agentId)));
    }

    @GetMapping(PUBLISHED_REVISIONS + "/{revisionNo}")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:list')")
    @Operation(summary = "已发布修订详情（只读完整 snapshot）")
    public ResponseEntity<HttpMessageBody<AdminAgentPublishedRevisionDetailDto>> get(
            @PathVariable long agentId, @PathVariable int revisionNo) {
        return ResponseEntity.ok(new HttpMessageBody<>(
                ResponseMessages.SUCCESS, publishedRevisionService.get(agentId, revisionNo)));
    }

    @PostMapping(PUBLISHED_REVISIONS + "/{revisionNo}/set-live")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:update')")
    @Operation(summary = "设为线上：只把 live 指针切到已有修订（不新增修订、不改工作副本；已是 live 返回 409；可选 expectedLiveRevisionNo 前置条件）")
    public ResponseEntity<HttpMessageBody<AdminAgentPublishedRevisionDetailDto>> setLive(
            @PathVariable long agentId,
            @PathVariable int revisionNo,
            @Valid @RequestBody(required = false) AdminAgentSetLiveRequest request) {
        Integer expectedLive = request == null ? null : request.expectedLiveRevisionNo();
        return ResponseEntity.ok(new HttpMessageBody<>(
                ResponseMessages.SUCCESS, publishedRevisionService.setLive(agentId, revisionNo, expectedLive)));
    }

    @PostMapping(PUBLISHED_REVISIONS + "/{revisionNo}/restore")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:update')")
    @Operation(summary = "Restore：把已发布修订快照写回工作副本（不切 live、不删修订；可选 expectedLiveRevisionNo / expectedWorkingCopyHash 前置条件）")
    public ResponseEntity<HttpMessageBody<AdminAgentRestoreResultDto>> restore(
            @PathVariable long agentId,
            @PathVariable int revisionNo,
            @Valid @RequestBody(required = false) AdminAgentRestoreRequest request) {
        Integer expectedLive = request == null ? null : request.expectedLiveRevisionNo();
        String expectedHash = request == null ? null : request.expectedWorkingCopyHash();
        return ResponseEntity.ok(new HttpMessageBody<>(
                ResponseMessages.SUCCESS,
                publishedRevisionService.restore(agentId, revisionNo, expectedLive, expectedHash)));
    }

    @GetMapping("/working-copy-snapshot")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:list')")
    @Operation(summary = "工作副本运行时快照（只读）：contentHash 与 Publish 同算法，unpublishedChanges 与 Publish 409 同口径")
    public ResponseEntity<HttpMessageBody<AdminAgentWorkingCopySnapshotDto>> workingCopySnapshot(
            @PathVariable long agentId) {
        return ResponseEntity.ok(new HttpMessageBody<>(
                ResponseMessages.SUCCESS, publishedRevisionService.getWorkingCopySnapshot(agentId)));
    }
}
