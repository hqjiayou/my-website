package com.mywebsite.agent.dto;

import java.math.BigDecimal;
import java.util.List;

/**
 * Studio Runtime Bundle 闭集快照（Publish 冻结内容，schema v1）。
 *
 * <p>仅含正式对话生效配置：Prompt／技能／双链／MCP／知识订阅。不含 appearance、CMS、
 * status/kind、平台 MCP 注册表或模型入口本体。
 */
public record AgentRuntimeBundle(
        String systemPrompt,
        BigDecimal temperature,
        Long promptTemplateId,
        List<String> defaultSkillIds,
        List<Long> chainKeyEntryIds,
        List<Long> chainCliEntryIds,
        AgentMcpSelection mcp,
        List<Long> knowledgeBaseIds) {

    public static final int SCHEMA_VERSION = 1;

    public AgentRuntimeBundle {
        temperature = normalizeTemperature(temperature);
        defaultSkillIds = defaultSkillIds == null ? List.of() : List.copyOf(defaultSkillIds);
        chainKeyEntryIds = chainKeyEntryIds == null ? List.of() : List.copyOf(chainKeyEntryIds);
        chainCliEntryIds = chainCliEntryIds == null ? List.of() : List.copyOf(chainCliEntryIds);
        mcp = mcp == null ? AgentMcpSelection.inherit() : mcp;
        knowledgeBaseIds = knowledgeBaseIds == null ? List.of() : List.copyOf(knowledgeBaseIds);
    }

    /** 去掉尾随 0，避免 0.70／0.7 导致 content_hash 抖动。 */
    private static BigDecimal normalizeTemperature(BigDecimal value) {
        if (value == null) {
            return null;
        }
        BigDecimal normalized = value.stripTrailingZeros();
        return normalized.scale() < 0 ? normalized.setScale(0) : normalized;
    }
}
