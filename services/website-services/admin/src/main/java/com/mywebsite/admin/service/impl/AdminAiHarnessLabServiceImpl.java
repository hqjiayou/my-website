package com.mywebsite.admin.service.impl;

import com.fasterxml.jackson.databind.JsonNode;
import com.mywebsite.admin.constant.AdminAiHarnessLabMessageKeys;
import com.mywebsite.admin.dto.AdminAiHarnessLabDtos.AdminAiEvalReportItemDto;
import com.mywebsite.admin.dto.AdminAiHarnessLabDtos.AdminAiEvalReportListDto;
import com.mywebsite.admin.service.AdminAiHarnessLabService;
import com.mywebsite.agent.client.AgentClient;
import com.mywebsite.agent.dto.AgentEvalReports;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import org.springframework.stereotype.Service;

/**
 * 「实验与评测」页数据源（Issue #276 UoW-2）：报告是 agent-services 本地
 * evals/reports 目录的文件产物，Java 侧只做代理与 DTO 映射，不落库、不
 * 缓存。列表映射摘要字段；详情按设计稿 R3 以 JsonNode 透传，报告不存在
 * 时沿管理面既有 not-found 口径抛 {@code ErrorCode.NOT_FOUND} 业务码
 * （与 AdminProxyServicesServiceImpl 等一致），由 GlobalExceptionHandler
 * 映射 HTTP 状态。agent-services 不可达/未配置令牌时由 {@link AgentClient}
 * 抛 BusinessException 透传。
 */
@Service
public class AdminAiHarnessLabServiceImpl implements AdminAiHarnessLabService {

    private final AgentClient agentClient;

    public AdminAiHarnessLabServiceImpl(AgentClient agentClient) {
        this.agentClient = agentClient;
    }

    @Override
    public AdminAiEvalReportListDto listReports() {
        AgentEvalReports reports = agentClient.evalReports();
        return new AdminAiEvalReportListDto(
                reports.reports().stream()
                        .map(entry -> new AdminAiEvalReportItemDto(
                                entry.name(),
                                entry.kind(),
                                entry.generatedAt(),
                                entry.model(),
                                entry.headline(),
                                entry.datasetFingerprint(),
                                entry.ruleVersion()))
                        .toList(),
                reports.truncated());
    }

    @Override
    public JsonNode getReport(String name) {
        JsonNode report = agentClient.evalReport(name);
        if (report == null) {
            throw new BusinessException(
                    ErrorCode.NOT_FOUND.getCode(), AdminAiHarnessLabMessageKeys.REPORT_NOT_FOUND);
        }
        return report;
    }
}
