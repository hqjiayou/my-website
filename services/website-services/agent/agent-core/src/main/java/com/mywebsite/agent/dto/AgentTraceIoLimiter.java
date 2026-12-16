package com.mywebsite.agent.dto;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.TextNode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Trace 节点 I/O 落库前的体积兜底（V4 BE-1d / Q7）。
 *
 * <p>agent-services 已在 ADMIN_PREVIEW 先脱敏、再按 {@code AGENT_TRACE_IO_MAX_CHARS} 截断；Java 不信任上游，
 * 落库前再按单字段上限截断（追加 {@value #TRUNCATION_MARKER}、标 {@code attributes.ioTruncated=true}），
 * 并按整棵树的 I/O 总字符预算从前往后保留，超出预算的节点 I/O 置 null、标 {@code attributes.ioDropped=true}。
 * 单字段上限 {@code <= 0} 视为不保留任何 I/O。不改 schemaVersion、不改其它字段。
 */
public final class AgentTraceIoLimiter {

    public static final String TRUNCATION_MARKER = "…[truncated]";
    public static final int DEFAULT_FIELD_MAX_CHARS = 4000;
    public static final int DEFAULT_TOTAL_MAX_CHARS = 64000;

    private AgentTraceIoLimiter() {}

    public static AgentTrace limit(AgentTrace trace, int fieldMaxChars, int totalMaxChars) {
        if (trace == null || trace.spans().isEmpty()) {
            return trace;
        }
        boolean changed = false;
        int budget = Math.max(0, totalMaxChars);
        List<AgentTrace.Span> spans = new ArrayList<>(trace.spans().size());
        for (AgentTrace.Span span : trace.spans()) {
            if (span == null || (span.input() == null && span.output() == null)) {
                spans.add(span);
                continue;
            }
            JsonNode input = clip(span.input(), fieldMaxChars);
            JsonNode output = clip(span.output(), fieldMaxChars);
            boolean truncated = input != span.input() || output != span.output();
            int size = length(input) + length(output);
            boolean dropped = fieldMaxChars <= 0 || size > budget;
            if (dropped) {
                input = null;
                output = null;
            } else {
                budget -= size;
            }
            if (!truncated && !dropped) {
                spans.add(span);
                continue;
            }
            Map<String, Object> attributes = new LinkedHashMap<>(span.attributes());
            attributes.put(dropped ? "ioDropped" : "ioTruncated", Boolean.TRUE);
            spans.add(new AgentTrace.Span(
                    span.spanId(),
                    span.parentSpanId(),
                    span.kind(),
                    span.name(),
                    span.status(),
                    span.startedAt(),
                    span.endedAt(),
                    span.durationMs(),
                    attributes,
                    input,
                    output));
            changed = true;
        }
        if (!changed) {
            return trace;
        }
        return new AgentTrace(
                trace.traceId(),
                trace.schemaVersion(),
                trace.source(),
                trace.conversationId(),
                trace.assistantMessageId(),
                trace.status(),
                trace.startedAt(),
                trace.endedAt(),
                trace.durationMs(),
                trace.rootSpanId(),
                spans,
                trace.summary());
    }

    private static JsonNode clip(JsonNode node, int maxChars) {
        if (node == null || maxChars <= 0) {
            return node;
        }
        String text = node.isTextual() ? node.asText() : node.toString();
        if (text.length() <= maxChars) {
            return node;
        }
        int end = maxChars;
        if (Character.isHighSurrogate(text.charAt(end - 1))) {
            end--;
        }
        return TextNode.valueOf(text.substring(0, end) + TRUNCATION_MARKER);
    }

    private static int length(JsonNode node) {
        if (node == null) {
            return 0;
        }
        return node.isTextual() ? node.asText().length() : node.toString().length();
    }
}
