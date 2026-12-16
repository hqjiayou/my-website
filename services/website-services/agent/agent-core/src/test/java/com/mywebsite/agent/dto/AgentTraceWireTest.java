package com.mywebsite.agent.dto;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** DONE.trace / agent_meta.trace 与 Python schemaVersion=1 形状对齐。 */
class AgentTraceWireTest {

    private final ObjectMapper mapper =
            new ObjectMapper().configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    @Test
    void roundTripKeepsToolCallIdAndNullIo() throws Exception {
        String json =
                """
                {
                  "traceId": "019a0000-0000-7000-8000-000000000001",
                  "schemaVersion": 1,
                  "source": "ADMIN_PREVIEW",
                  "status": "completed",
                  "startedAt": "2026-12-10T12:00:00.000Z",
                  "endedAt": "2026-12-10T12:00:01.200Z",
                  "durationMs": 1200,
                  "rootSpanId": "root-1",
                  "spans": [
                    {
                      "spanId": "root-1",
                      "parentSpanId": null,
                      "kind": "AGENT",
                      "name": "Agent execution",
                      "status": "ok",
                      "startedAt": "2026-12-10T12:00:00.000Z",
                      "endedAt": "2026-12-10T12:00:01.200Z",
                      "durationMs": 1200,
                      "attributes": {},
                      "input": null,
                      "output": null
                    },
                    {
                      "spanId": "tool-1",
                      "parentSpanId": "root-1",
                      "kind": "TOOL",
                      "name": "search_site_knowledge",
                      "status": "ok",
                      "startedAt": "2026-12-10T12:00:00.100Z",
                      "endedAt": "2026-12-10T12:00:00.180Z",
                      "durationMs": 80,
                      "attributes": {"toolCallId": "c1", "ok": true},
                      "input": null,
                      "output": null
                    }
                  ],
                  "summary": {
                    "usage": {"requests": 2, "toolCalls": 1, "inputTokens": 0, "outputTokens": 0},
                    "tools": [{"name": "search_site_knowledge", "ok": true}]
                  }
                }
                """;

        AgentTrace trace = mapper.readValue(json, AgentTrace.class);
        assertThat(trace.schemaVersion()).isEqualTo(1);
        assertThat(trace.source()).isEqualTo("ADMIN_PREVIEW");
        assertThat(trace.spans()).hasSize(2);
        assertThat(trace.spans().get(1).kind()).isEqualTo("TOOL");
        assertThat(trace.spans().get(1).attributes()).containsEntry("toolCallId", "c1");
        assertThat(trace.spans().get(1).input()).isNull();
        assertThat(trace.spans().get(1).output()).isNull();

        String written = mapper.writeValueAsString(trace);
        assertThat(written).contains("\"toolCallId\":\"c1\"");
        assertThat(written).contains("\"input\":null");
        assertThat(written).contains("\"output\":null");
        assertThat(written).doesNotContain("\"conversationId\"");
    }

    @Test
    void schemaVersion2WithModelSpansRoundTripsUnchanged() throws Exception {
        String json =
                """
                {
                  "traceId": "t2",
                  "schemaVersion": 2,
                  "source": "PORTAL",
                  "status": "completed",
                  "startedAt": "2026-12-16T00:00:00.000Z",
                  "rootSpanId": "root-2",
                  "spans": [
                    {"spanId": "root-2", "parentSpanId": null, "kind": "AGENT", "name": "Agent execution",
                     "status": "ok", "attributes": {}, "input": null, "output": null},
                    {"spanId": "m-1", "parentSpanId": "root-2", "kind": "MODEL", "name": "Model call",
                     "status": "ok", "startedAt": "2026-12-16T00:00:00.010Z", "endedAt": "2026-12-16T00:00:00.910Z",
                     "durationMs": 900,
                     "attributes": {"requestIndex": 1, "model": "gpt-x", "inputTokens": 120, "outputTokens": 30},
                     "input": null, "output": null}
                  ]
                }
                """;

        AgentTrace trace = mapper.readValue(json, AgentTrace.class);
        assertThat(trace.schemaVersion()).isEqualTo(2);
        AgentTrace.Span model = trace.spans().get(1);
        assertThat(model.kind()).isEqualTo("MODEL");
        assertThat(model.durationMs()).isEqualTo(900);
        assertThat(model.attributes()).containsEntry("model", "gpt-x").containsEntry("inputTokens", 120);
        assertThat(mapper.readValue(mapper.writeValueAsString(trace), AgentTrace.class)).isEqualTo(trace);
        // Portal 落库清 I/O 时 MODEL 节点结构与时钟保留。
        assertThat(trace.withoutIo()).isSameAs(trace);
    }

    @Test
    void runMetaDeserializesTraceFromDonePayload() throws Exception {
        String done =
                """
                {
                  "reply": "hi",
                  "providerStatus": "LIVE",
                  "usage": {"requests": 1, "toolCalls": 0, "inputTokens": 0, "outputTokens": 0},
                  "tools": [],
                  "skillsApplied": [],
                  "trace": {
                    "traceId": "t1",
                    "schemaVersion": 1,
                    "source": "ADMIN_PREVIEW",
                    "status": "completed",
                    "startedAt": "2026-12-10T12:00:00.000Z",
                    "rootSpanId": "root-1",
                    "spans": [
                      {
                        "spanId": "root-1",
                        "parentSpanId": null,
                        "kind": "AGENT",
                        "name": "Agent execution",
                        "status": "ok",
                        "startedAt": "2026-12-10T12:00:00.000Z",
                        "attributes": {},
                        "input": null,
                        "output": null
                      }
                    ]
                  }
                }
                """;
        AgentRunMeta meta = mapper.readValue(done, AgentRunMeta.class);
        assertThat(meta.trace()).isNotNull();
        assertThat(meta.trace().spans()).extracting(AgentTrace.Span::kind).containsExactly("AGENT");
        assertThat(meta.trace().spans()).noneMatch(span -> "TOOL".equals(span.kind()));
    }

    @Test
    void legacyRunMetaWithoutTraceStaysNull() throws Exception {
        AgentRunMeta meta = mapper.readValue(
                "{\"usage\":{\"requests\":1,\"toolCalls\":0,\"inputTokens\":0,\"outputTokens\":0},"
                        + "\"tools\":[],\"skillsApplied\":[]}",
                AgentRunMeta.class);
        assertThat(meta.trace()).isNull();
    }

    @Test
    void withoutTraceDropsOnlyTrace() {
        AgentTrace trace = new AgentTrace(
                "t1",
                1,
                "ADMIN_PREVIEW",
                null,
                null,
                "completed",
                "2026-12-10T12:00:00.000Z",
                null,
                null,
                "root-1",
                List.of(new AgentTrace.Span(
                        "root-1", null, "AGENT", "Agent execution", "ok", null, null, null, Map.of(), null, null)),
                null);
        AgentRunMeta withTrace = new AgentRunMeta(
                new AgentRunMeta.Usage(1, 0, 0, 0),
                List.of(),
                List.of(),
                List.of(),
                null,
                null,
                null,
                null,
                trace);
        assertThat(withTrace.withoutTrace().trace()).isNull();
        assertThat(withTrace.withoutTrace().usage().requests()).isEqualTo(1);
    }
}
