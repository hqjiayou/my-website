package com.mywebsite.agent.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * agent-services 评测报告清单（Issue #276 UoW-2）：后台「实验与评测」页（Harness
 * 只读查看页 v1）列表面的数据契约，与 Python {@code report_store.list_reports}
 * 同形。条目只含列表渲染所需的摘要：{@code headline} 是 Python 侧按 kind 预先
 * 算好的指标摘要（eval 为六键指标、experiment 为各臂通过率、其余为空映射），
 * 形状随 kind 而变、数值可为 null，故以自由映射承载，不做逐 kind 的强类型
 * DTO；单份报告全量走 {@code AgentClient.evalReport} 的 JsonNode 透传
 * （设计稿 R3：报告形状仍在演进，全字段映射脆且贵）。
 */
public record AgentEvalReports(List<Entry> reports, boolean truncated) {

    public AgentEvalReports {
        reports = reports == null ? List.of() : List.copyOf(reports);
    }

    /** 清单条目；{@code generatedAt} 对应 Python 的 {@code generated_at}（ISO 字符串）。 */
    public record Entry(
            String name,
            String kind,
            @JsonProperty("generated_at") String generatedAt,
            String model,
            Map<String, Object> headline,
            @JsonProperty("dataset_fingerprint") String datasetFingerprint,
            @JsonProperty("rule_version") String ruleVersion) {

        public Entry {
            // headline 数值可为 null（指标未算出时），不能用 Map.copyOf（遇 null 值抛 NPE）
            headline =
                    headline == null
                            ? Map.of()
                            : Collections.unmodifiableMap(new LinkedHashMap<>(headline));
        }
    }
}
