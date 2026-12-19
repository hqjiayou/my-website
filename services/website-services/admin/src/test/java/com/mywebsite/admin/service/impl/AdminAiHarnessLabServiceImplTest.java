package com.mywebsite.admin.service.impl;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.dto.AdminAiHarnessLabDtos.AdminAiEvalReportListDto;
import com.mywebsite.agent.client.AgentClient;
import com.mywebsite.agent.dto.AgentEvalReports;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * 「实验与评测」服务（Issue #276 UoW-2）：列表只做摘要 DTO 映射（headline
 * 原样透传、含指标为 null 的情形与 truncated 标记）；详情 JsonNode 透传不
 * 裁剪；agent-services 回 null（报告不存在）时转管理面既有 NOT_FOUND 口径；
 * agent-services 异常原样透传不吞。
 */
class AdminAiHarnessLabServiceImplTest {

    private AgentClient agentClient;
    private AdminAiHarnessLabServiceImpl service;

    @BeforeEach
    void setUp() {
        agentClient = mock(AgentClient.class);
        service = new AdminAiHarnessLabServiceImpl(agentClient);
    }

    @Test
    void mapsReportEntriesHeadlineAndTruncatedFlag() {
        Map<String, Object> evalHeadline = new LinkedHashMap<>();
        evalHeadline.put("passed", 0.75);
        evalHeadline.put("refusal_correct", null);
        evalHeadline.put("count", 24);
        when(agentClient.evalReports())
                .thenReturn(new AgentEvalReports(
                        List.of(
                                new AgentEvalReports.Entry(
                                        "answer-eval-20261203T000000Z.json",
                                        "eval",
                                        "2026-12-03T00:00:00Z",
                                        "openai:gpt-5.6-sol",
                                        evalHeadline,
                                        "dataset-fp-1",
                                        "passRule-abc"),
                                new AgentEvalReports.Entry(
                                        "experiment-summary.json",
                                        "experiment",
                                        "2026-12-03T01:00:00Z",
                                        null,
                                        Map.of("arms", Map.of("A", 0.75, "B", 0.8)),
                                        null,
                                        null)),
                        true));

        AdminAiEvalReportListDto dto = service.listReports();

        assertThat(dto.truncated()).isTrue();
        assertThat(dto.reports()).hasSize(2);
        assertThat(dto.reports().get(0).name()).isEqualTo("answer-eval-20261203T000000Z.json");
        assertThat(dto.reports().get(0).kind()).isEqualTo("eval");
        assertThat(dto.reports().get(0).generatedAt()).isEqualTo("2026-12-03T00:00:00Z");
        assertThat(dto.reports().get(0).model()).isEqualTo("openai:gpt-5.6-sol");
        assertThat(dto.reports().get(0).headline()).containsEntry("passed", 0.75);
        assertThat(dto.reports().get(0).headline()).containsEntry("count", 24);
        assertThat(dto.reports().get(0).headline().get("refusal_correct")).isNull();
        assertThat(dto.reports().get(1).kind()).isEqualTo("experiment");
        assertThat(dto.reports().get(0).datasetFingerprint()).isEqualTo("dataset-fp-1");
        assertThat(dto.reports().get(0).ruleVersion()).isEqualTo("passRule-abc");
        assertThat(dto.reports().get(1).headline()).containsKey("arms");
        assertThat(dto.reports().get(1).datasetFingerprint()).isNull();
    }

    @Test
    void returnsReportJsonUnmodified() throws Exception {
        JsonNode report = new ObjectMapper()
                .readTree("{\"model\":\"openai:gpt-5.6-sol\",\"fingerprint\":{\"casesContentSha256\":\"abc\"},\"cases\":[]}");
        when(agentClient.evalReport("answer-eval-20261203T000000Z.json")).thenReturn(report);

        JsonNode result = service.getReport("answer-eval-20261203T000000Z.json");

        assertThat(result).isSameAs(report);
        assertThat(result.path("fingerprint").path("casesContentSha256").asText()).isEqualTo("abc");
    }

    @Test
    void missingReportBecomesNotFoundBusinessException() {
        when(agentClient.evalReport("missing.json")).thenReturn(null);

        assertThatThrownBy(() -> service.getReport("missing.json"))
                .isInstanceOfSatisfying(
                        BusinessException.class,
                        ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.NOT_FOUND.getCode()));
    }

    @Test
    void propagatesAgentServicesFailure() {
        when(agentClient.evalReports())
                .thenThrow(new BusinessException(ErrorCode.EXTERNAL_DEPENDENCY_BLOCKED));

        assertThatThrownBy(() -> service.listReports())
                .isInstanceOfSatisfying(
                        BusinessException.class,
                        ex -> assertThat(ex.getCode())
                                .isEqualTo(ErrorCode.EXTERNAL_DEPENDENCY_BLOCKED.getCode()));
    }
}
