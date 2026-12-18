package com.mywebsite.admin.controller;

import com.mywebsite.admin.dto.AdminInboxDtos.AuditDto;
import com.mywebsite.admin.dto.AdminInboxDtos.AuditRequest;
import com.mywebsite.admin.dto.AdminInboxDtos.DispositionDto;
import com.mywebsite.admin.dto.AdminInboxDtos.DispositionRequest;
import com.mywebsite.admin.dto.AdminInboxDtos.DurationStatsDto;
import com.mywebsite.admin.dto.AdminInboxDtos.InboxAttentionDto;
import com.mywebsite.admin.service.AdminInboxService;
import com.mywebsite.common.api.HttpMessageBody;
import com.mywebsite.common.api.ResponseMessages;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * V6 值班台收件箱后端（G1 聚合 / G3 处置 / G5 审计）。
 * 權限（#299 批三 C，不新造碼）：聚合按調用者既有讀碼過濾（agent:list /
 * ai-conversation:list / ai-model:read 任一可進、各自只見有權部分）；
 * 處置/審計寫入用 admin:agent:update（與探針寫入同口徑，處置是全局狀態變更）。
 */
@RestController
@RequestMapping("/api/admin/inbox")
@Tag(name = "Admin · Inbox")
@SecurityRequirement(name = "adminBearer")
public class AdminInboxController {

    private final AdminInboxService inboxService;

    public AdminInboxController(AdminInboxService inboxService) {
        this.inboxService = inboxService;
    }

    @GetMapping("/attention")
    @PreAuthorize("@adminPermissionChecker.hasAnyPermission({'admin:agent:list',"
            + " 'admin:ai-conversation:list', 'admin:ai-model:read'})")
    @Operation(summary = "值班台聚合：Agent 事实 + 24h 失败运行")
    public ResponseEntity<HttpMessageBody<InboxAttentionDto>> attention() {
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, inboxService.attention()));
    }

    @GetMapping("/duration-stats")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-conversation:list')")
    @Operation(summary = "運行時長分布（活 Trace 介入門檻 P90）")
    public ResponseEntity<HttpMessageBody<DurationStatsDto>> durationStats(
            @RequestParam(defaultValue = "7") int days) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, inboxService.durationStats(days)));
    }

    @GetMapping("/dispositions")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:list')")
    @Operation(summary = "收件箱处置列表（忽略/静音）")
    public ResponseEntity<HttpMessageBody<List<DispositionDto>>> dispositions() {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, inboxService.listDispositions()));
    }

    @PostMapping("/dispositions")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:update')")
    @Operation(summary = "写入收件箱处置（upsert）")
    public ResponseEntity<HttpMessageBody<DispositionDto>> upsertDisposition(
            @RequestBody DispositionRequest request) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, inboxService.upsertDisposition(request)));
    }

    @DeleteMapping("/dispositions")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:update')")
    @Operation(summary = "撤销收件箱处置（undo）")
    public ResponseEntity<HttpMessageBody<Void>> deleteDisposition(@RequestParam String itemKey) {
        inboxService.deleteDisposition(itemKey);
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, null));
    }

    @PostMapping("/audit")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:update')")
    @Operation(summary = "意图命令层审计落库")
    public ResponseEntity<HttpMessageBody<AuditDto>> recordAudit(@RequestBody AuditRequest request) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, inboxService.recordAudit(request)));
    }

    @GetMapping("/audit")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:list')")
    @Operation(summary = "意图审计最近记录")
    public ResponseEntity<HttpMessageBody<List<AuditDto>>> listAudit(
            @RequestParam(defaultValue = "50") int limit) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, inboxService.listAudit(limit)));
    }
}
