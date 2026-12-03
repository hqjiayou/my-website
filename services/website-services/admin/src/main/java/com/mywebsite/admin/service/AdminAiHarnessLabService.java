package com.mywebsite.admin.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.mywebsite.admin.dto.AdminAiHarnessLabDtos.AdminAiEvalReportListDto;

public interface AdminAiHarnessLabService {

    /** 评测报告清单（只读摘要）；agent-services 不可用时抛 EXTERNAL_DEPENDENCY_BLOCKED / SYSTEM_ERROR。 */
    AdminAiEvalReportListDto listReports();

    /**
     * 单份评测报告全量 JSON 透传（设计稿 R3，不做全字段 DTO）；报告不存在时
     * 抛 NOT_FOUND（ErrorCode 1004），与管理面既有 not-found 口径一致。
     */
    JsonNode getReport(String name);
}
