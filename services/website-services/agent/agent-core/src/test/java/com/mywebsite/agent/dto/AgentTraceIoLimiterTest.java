package com.mywebsite.agent.dto;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** V4 BE-1d：Trace 节点 I/O 落库前兜底（单字段截断 + 整树预算）。 */
class AgentTraceIoLimiterTest {

    private static AgentTrace.Span root() {
        return new AgentTrace.Span("root", null, "AGENT", "Agent execution", "ok", null, null, null, Map.of(), null, null);
    }

    private static AgentTrace.Span tool(String id, com.fasterxml.jackson.databind.JsonNode input, com.fasterxml.jackson.databind.JsonNode output) {
        return new AgentTrace.Span(
                id, "root", "TOOL", "ping", "ok", null, null, null, Map.of("toolCallId", "c-" + id), input, output);
    }

    private static AgentTrace trace(List<AgentTrace.Span> spans) {
        return new AgentTrace("t", 1, "ADMIN_PREVIEW", null, null, "completed", null, null, null, "root", spans, null);
    }

    @Test
    void withinLimitsReturnsSameInstance() {
        AgentTrace original = trace(List.of(root(), tool("a", TextNode.valueOf("{}"), TextNode.valueOf("pong"))));
        assertThat(AgentTraceIoLimiter.limit(original, 100, 1000)).isSameAs(original);
    }

    @Test
    void truncatesLongFieldWithMarkerAndFlag() {
        AgentTrace limited = AgentTraceIoLimiter.limit(
                trace(List.of(root(), tool("a", TextNode.valueOf("short"), TextNode.valueOf("x".repeat(50))))), 10, 1000);
        AgentTrace.Span span = limited.spans().get(1);
        assertThat(span.input().asText()).isEqualTo("short");
        assertThat(span.output().asText()).isEqualTo("x".repeat(10) + AgentTraceIoLimiter.TRUNCATION_MARKER);
        assertThat(span.attributes()).containsEntry("ioTruncated", true).containsEntry("toolCallId", "c-a");
        assertThat(limited.schemaVersion()).isEqualTo(1);
    }

    @Test
    void nonTextualIoIsSerializedBeforeTruncation() {
        ObjectNode obj = JsonNodeFactory.instance.objectNode().put("q", "y".repeat(40));
        AgentTrace.Span span = AgentTraceIoLimiter.limit(trace(List.of(root(), tool("a", obj, null))), 12, 1000)
                .spans()
                .get(1);
        assertThat(span.input().isTextual()).isTrue();
        assertThat(span.input().asText()).isEqualTo("{\"q\":\"yyyyyy" + AgentTraceIoLimiter.TRUNCATION_MARKER);
    }

    @Test
    void dropsIoOfSpansBeyondTotalBudget() {
        AgentTrace limited = AgentTraceIoLimiter.limit(
                trace(List.of(
                        root(),
                        tool("a", TextNode.valueOf("aaaa"), TextNode.valueOf("bbbb")),
                        tool("b", TextNode.valueOf("cccc"), TextNode.valueOf("dddd")))),
                100,
                10);
        assertThat(limited.spans().get(1).output().asText()).isEqualTo("bbbb");
        AgentTrace.Span dropped = limited.spans().get(2);
        assertThat(dropped.input()).isNull();
        assertThat(dropped.output()).isNull();
        assertThat(dropped.attributes()).containsEntry("ioDropped", true);
    }

    @Test
    void nonPositiveFieldLimitDropsAllIo() {
        AgentTrace.Span span = AgentTraceIoLimiter.limit(
                        trace(List.of(root(), tool("a", TextNode.valueOf("in"), TextNode.valueOf("out")))), 0, 1000)
                .spans()
                .get(1);
        assertThat(span.input()).isNull();
        assertThat(span.output()).isNull();
        assertThat(span.attributes()).containsEntry("ioDropped", true);
    }

    @Test
    void doesNotSplitSurrogatePair() {
        String emoji = "😀😀😀";
        AgentTrace.Span span = AgentTraceIoLimiter.limit(
                        trace(List.of(root(), tool("a", null, TextNode.valueOf(emoji)))), 3, 1000)
                .spans()
                .get(1);
        assertThat(span.output().asText()).isEqualTo("😀" + AgentTraceIoLimiter.TRUNCATION_MARKER);
    }
}
