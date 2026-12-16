package com.mywebsite.agent.dto;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

class AgentTraceIoExpiryTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Test
    void clearsOnlyExcerptFieldsAndMarksExpired() throws Exception {
        JsonNode meta = MAPPER.readTree("""
                {"usage":{"total":3},"trace":{"traceId":"t1","schemaVersion":2,"status":"completed","durationMs":900,
                 "rootSpanId":"r","future":"keep","spans":[
                  {"spanId":"r","kind":"AGENT","name":"Agent execution","attributes":{},"input":null,"output":null},
                  {"spanId":"t","parentSpanId":"r","kind":"TOOL","name":"kb","durationMs":40,
                   "attributes":{"toolCallId":"c1","ioTruncated":true},"input":"{\\"q\\":\\"x\\"}","output":"secret"},
                  {"spanId":"k","parentSpanId":"r","kind":"TOOL","name":"search_site_knowledge",
                   "attributes":{"outputOmitted":true},"input":"q","output":null},
                  {"spanId":"m","parentSpanId":"r","kind":"MODEL","name":"Model call","attributes":{"inputTokens":5}}
                 ]}}
                """);

        assertThat(AgentTraceIoExpiry.expire(meta)).isTrue();

        JsonNode spans = meta.path("trace").path("spans");
        assertThat(spans.get(1).get("input").isNull()).isTrue();
        assertThat(spans.get(1).get("output").isNull()).isTrue();
        assertThat(spans.get(1).path("attributes").has("ioTruncated")).isFalse();
        assertThat(spans.get(1).path("attributes").path("ioExpired").asBoolean()).isTrue();
        assertThat(spans.get(1).path("attributes").path("toolCallId").asText()).isEqualTo("c1");
        assertThat(spans.get(1).path("durationMs").asLong()).isEqualTo(40);
        assertThat(spans.get(2).path("attributes").path("outputOmitted").asBoolean()).isTrue();
        assertThat(spans.get(2).path("attributes").path("ioExpired").asBoolean()).isTrue();
        assertThat(spans.get(0).path("attributes").has("ioExpired")).isFalse();
        assertThat(spans.get(3).path("attributes").has("ioExpired")).isFalse();
        assertThat(meta.path("trace").path("future").asText()).isEqualTo("keep");
        assertThat(meta.path("usage").path("total").asInt()).isEqualTo(3);
        assertThat(MAPPER.writeValueAsString(meta)).doesNotContain("secret");

        assertThat(AgentTraceIoExpiry.expire(meta)).isFalse();
    }

    @Test
    void ignoresMetaWithoutTraceOrIo() throws Exception {
        assertThat(AgentTraceIoExpiry.expire(null)).isFalse();
        assertThat(AgentTraceIoExpiry.expire(MAPPER.readTree("{\"citations\":[]}"))).isFalse();
        assertThat(AgentTraceIoExpiry.expire(MAPPER.readTree(
                "{\"trace\":{\"spans\":[{\"spanId\":\"r\",\"input\":null}]}}"))).isFalse();
    }
}
