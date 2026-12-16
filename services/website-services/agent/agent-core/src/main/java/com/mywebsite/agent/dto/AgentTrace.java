package com.mywebsite.agent.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Map;

/**
 * 单轮 Agent run 的执行观测 Trace（schemaVersion=1），与 Python {@code schemas/trace.py} /
 * {@code docs/contracts/AGENT_TRACE_CONTRACT.md} 对齐。
 *
 * <p>生产节点仅 {@code AGENT} 根 + 真实发生的 {@code TOOL}；禁止合成 PREPARE/MODEL 等半真实 kind。
 * {@code input}/{@code output}：无摘录为 null；ADMIN_PREVIEW 的 TOOL 节点可带脱敏+截断后的文本摘录（V4 BE-1d，落库前经 {@link AgentTraceIoLimiter} 兜底）。持久化嵌在 ASSISTANT {@code agent_meta.trace}。
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record AgentTrace(
        String traceId,
        int schemaVersion,
        String source,
        String conversationId,
        String assistantMessageId,
        String status,
        String startedAt,
        String endedAt,
        Integer durationMs,
        String rootSpanId,
        List<Span> spans,
        Summary summary) {

    public AgentTrace {
        schemaVersion = schemaVersion <= 0 ? 1 : schemaVersion;
        source = blankToNull(source);
        conversationId = blankToNull(conversationId);
        assistantMessageId = blankToNull(assistantMessageId);
        status = blankToNull(status);
        startedAt = blankToNull(startedAt);
        endedAt = blankToNull(endedAt);
        rootSpanId = blankToNull(rootSpanId);
        spans = spans == null ? List.of() : List.copyOf(spans);
    }

    /** 落库后回填会话 / 助手消息 id；不改其它字段。 */
    public AgentTrace withRefs(String conversationId, String assistantMessageId) {
        return new AgentTrace(
                traceId,
                schemaVersion,
                source,
                conversationId,
                assistantMessageId,
                status,
                startedAt,
                endedAt,
                durationMs,
                rootSpanId,
                spans,
                summary);
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Span(
            String spanId,
            String parentSpanId,
            String kind,
            String name,
            String status,
            String startedAt,
            String endedAt,
            Integer durationMs,
            Map<String, Object> attributes,
            @JsonInclude(JsonInclude.Include.ALWAYS) JsonNode input,
            @JsonInclude(JsonInclude.Include.ALWAYS) JsonNode output) {

        public Span {
            spanId = blankToNull(spanId);
            parentSpanId = blankToNull(parentSpanId);
            kind = blankToNull(kind);
            name = blankToNull(name);
            status = blankToNull(status);
            startedAt = blankToNull(startedAt);
            endedAt = blankToNull(endedAt);
            attributes = attributes == null ? Map.of() : Map.copyOf(attributes);
            // Jackson 把 JSON null 解成 NullNode；对外统一成 Java null。
            input = input == null || input.isNull() ? null : input;
            output = output == null || output.isNull() ? null : output;
        }
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Summary(
            AgentRunMeta.Usage usage, List<AgentRunMeta.ToolCall> tools, String model, List<String> skillsApplied) {

        public Summary {
            tools = tools == null ? null : List.copyOf(tools);
            model = blankToNull(model);
            skillsApplied = skillsApplied == null ? null : List.copyOf(skillsApplied);
        }
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
