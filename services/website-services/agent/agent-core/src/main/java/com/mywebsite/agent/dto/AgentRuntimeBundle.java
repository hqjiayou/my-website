package com.mywebsite.agent.dto;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/**
 * Studio Runtime Bundle 闭集快照（Publish 冻结内容，schema v1）。
 *
 * <p>仅含正式对话生效配置：Prompt／技能／双链／MCP／知识订阅／记忆策略（V4 BE-2c）。不含 appearance、CMS、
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
        List<Long> knowledgeBaseIds,
        String memoryMode,
        Map<String, String> toolPermissionModes) {

    /**
     * 仍为 1：{@code memoryMode} 是向后兼容的可选键——默认 ON 不写入规范 JSON，存量快照与 hash 逐字不变，
     * 旧快照读出即 ON（V4 BE-2c）。
     */
    public static final int SCHEMA_VERSION = 1;

    /** V81 之前的 8 字段形态：记忆策略取默认 ON。 */
    public AgentRuntimeBundle(
            String systemPrompt,
            BigDecimal temperature,
            Long promptTemplateId,
            List<String> defaultSkillIds,
            List<Long> chainKeyEntryIds,
            List<Long> chainCliEntryIds,
            AgentMcpSelection mcp,
            List<Long> knowledgeBaseIds) {
        this(systemPrompt, temperature, promptTemplateId, defaultSkillIds, chainKeyEntryIds, chainCliEntryIds,
                mcp, knowledgeBaseIds, AgentMemoryModes.ON, Map.of());
    }

    /** V83 之前的 9 字段形态：工具三态取默认全 RUN。 */
    public AgentRuntimeBundle(
            String systemPrompt,
            BigDecimal temperature,
            Long promptTemplateId,
            List<String> defaultSkillIds,
            List<Long> chainKeyEntryIds,
            List<Long> chainCliEntryIds,
            AgentMcpSelection mcp,
            List<Long> knowledgeBaseIds,
            String memoryMode) {
        this(systemPrompt, temperature, promptTemplateId, defaultSkillIds, chainKeyEntryIds, chainCliEntryIds,
                mcp, knowledgeBaseIds, memoryMode, Map.of());
    }

    public AgentRuntimeBundle {
        memoryMode = AgentMemoryModes.normalize(memoryMode);
        toolPermissionModes = AgentToolPermissionModes.normalize(toolPermissionModes);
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
