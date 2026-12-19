package com.mywebsite.admin.dto;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class AdminAiHarnessLabDtos {

    private AdminAiHarnessLabDtos() {}

    /**
     * 「实验与评测」页列表面（Issue #276 UoW-2）：agent-services 本地报告清单
     * ＋截断标记（目录内报告超过 Python 侧上限时为 true）。单份报告详情不走
     * DTO，由 Controller 以 JsonNode 透传（设计稿 R3）。
     */
    public record AdminAiEvalReportListDto(List<AdminAiEvalReportItemDto> reports, boolean truncated) {

        public AdminAiEvalReportListDto {
            reports = reports == null ? List.of() : List.copyOf(reports);
        }
    }

    /**
     * 清单条目：{@code kind} 为 eval/run/experiment/rescore/other；{@code headline}
     * 是 Python 侧按 kind 预先算好的指标摘要（数值可为 null），管理面原样透传。
     */
    public record AdminAiEvalReportItemDto(
            String name,
            String kind,
            String generatedAt,
            String model,
            Map<String, Object> headline,
            String datasetFingerprint,
            String ruleVersion) {

        public AdminAiEvalReportItemDto {
            // headline 数值可为 null（指标未算出时），不能用 Map.copyOf（遇 null 值抛 NPE）
            headline =
                    headline == null
                            ? Map.of()
                            : Collections.unmodifiableMap(new LinkedHashMap<>(headline));
        }
    }
}
