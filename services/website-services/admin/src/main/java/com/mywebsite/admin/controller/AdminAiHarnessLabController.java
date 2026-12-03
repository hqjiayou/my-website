package com.mywebsite.admin.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.mywebsite.admin.dto.AdminAiHarnessLabDtos.AdminAiEvalReportListDto;
import com.mywebsite.admin.service.AdminAiHarnessLabService;
import com.mywebsite.common.api.HttpMessageBody;
import com.mywebsite.common.api.ResponseMessages;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 「实验与评测」（Issue #276 UoW-2）：工具组只读页的数据面，展示 agent-services
 * 离线评测管线落在本地 evals/reports 的报告（评测/运行/实验/rescore）。权限沿
 * {@code admin:ai-model:read} 既有口径（与 Skills 货架页同），不新增权限码。
 * 报告本体是文件产物，本端点只读透传：列表回摘要 DTO，详情回全量 JSON
 * （设计稿 R3），无写操作。
 */
@RestController
@RequestMapping("/api/admin/ai/harness-lab")
@Tag(name = "Admin · AI Harness Lab")
@SecurityRequirement(name = "adminBearer")
public class AdminAiHarnessLabController {

    private final AdminAiHarnessLabService harnessLabService;

    public AdminAiHarnessLabController(AdminAiHarnessLabService harnessLabService) {
        this.harnessLabService = harnessLabService;
    }

    @GetMapping("/reports")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:read')")
    @Operation(summary = "评测报告清单（只读摘要，含 kind 与 headline 指标）")
    public ResponseEntity<HttpMessageBody<AdminAiEvalReportListDto>> listReports() {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, harnessLabService.listReports()));
    }

    @GetMapping("/reports/{name}")
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-model:read')")
    @Operation(summary = "单份评测报告全量（JSON 透传）；不存在时 NOT_FOUND")
    public ResponseEntity<HttpMessageBody<JsonNode>> getReport(@PathVariable String name) {
        return ResponseEntity.ok(
                new HttpMessageBody<>(ResponseMessages.SUCCESS, harnessLabService.getReport(name)));
    }
}
