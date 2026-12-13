package com.mywebsite.agent.dto;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** Run 归属（刀 12）：bundle 缺省 null、序列化形状、Portal withoutTrace 不丢 bundle。 */
class AgentRunMetaBundleTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void legacyJsonWithoutBundleDeserializesToNull() throws Exception {
        AgentRunMeta meta = mapper.readValue(
                "{\"usage\":{\"requests\":1,\"toolCalls\":0,\"inputTokens\":0,\"outputTokens\":0},"
                        + "\"tools\":[],\"skillsApplied\":[],\"model\":\"m\"}",
                AgentRunMeta.class);

        assertThat(meta.bundle()).isNull();
        assertThat(mapper.writeValueAsString(meta)).doesNotContain("bundle");
    }

    @Test
    void liveBundleRoundTripsAndWorkingCopyOmitsRevisionAndHash() throws Exception {
        AgentRunMeta live = AgentRunMeta.EMPTY.withBundle(AgentRunMeta.Bundle.live(3, "abc123"));
        JsonNode liveJson = mapper.readTree(mapper.writeValueAsString(live));
        assertThat(liveJson.path("bundle").path("source").asText()).isEqualTo("LIVE");
        assertThat(liveJson.path("bundle").path("revisionNo").asInt()).isEqualTo(3);
        assertThat(liveJson.path("bundle").path("contentHash").asText()).isEqualTo("abc123");
        assertThat(mapper.readValue(mapper.writeValueAsString(live), AgentRunMeta.class)).isEqualTo(live);

        AgentRunMeta working = AgentRunMeta.EMPTY.withBundle(AgentRunMeta.Bundle.workingCopy());
        JsonNode bundle = mapper.readTree(mapper.writeValueAsString(working)).path("bundle");
        assertThat(bundle.path("source").asText()).isEqualTo("WORKING_COPY");
        assertThat(bundle.has("revisionNo")).isFalse();
        assertThat(bundle.has("contentHash")).isFalse();
    }

    @Test
    void withoutTraceKeepsBundle() {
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
        AgentRunMeta.Bundle bundle = AgentRunMeta.Bundle.live(3, "abc123");
        AgentRunMeta meta = new AgentRunMeta(
                new AgentRunMeta.Usage(1, 0, 0, 0),
                List.of(),
                List.of(),
                List.of(),
                null,
                null,
                null,
                null,
                trace,
                bundle);

        AgentRunMeta portal = meta.withoutTrace();

        assertThat(portal.trace()).isNull();
        assertThat(portal.bundle()).isEqualTo(bundle);
    }
}
