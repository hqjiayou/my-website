package com.mywebsite.admin.service.impl;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.mapper.AdminAiMessageMapper;
import com.mywebsite.admin.testsupport.AbstractAdminSpringBootTest;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;

/** V4 Q7：Trace 节点 I/O 摘录保留期——到期只清摘录字段，Trace 保留。 */
@Sql(
        scripts = {"/rbac/rbac-h2-schema.sql", "/rbac/rbac-h2-data.sql"},
        executionPhase = Sql.ExecutionPhase.BEFORE_TEST_METHOD)
class AdminAiTraceIoRetentionJobTest extends AbstractAdminSpringBootTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final String META = """
            {"usage":{"requests":1},"trace":{"traceId":"t-%d","schemaVersion":2,"source":"ADMIN_PREVIEW",
             "status":"completed","rootSpanId":"r","spans":[
              {"spanId":"r","parentSpanId":null,"kind":"AGENT","name":"Agent execution","status":"ok",
               "attributes":{},"input":null,"output":null},
              {"spanId":"t","parentSpanId":"r","kind":"TOOL","name":"kb_search","status":"ok","durationMs":40,
               "attributes":{"toolCallId":"c1","ioTruncated":true},"input":"user question","output":"tool result"}]}}
            """;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private AdminAiTraceIoRetentionJob defaultJob;

    @Autowired
    private AdminAiMessageMapper messageMapper;

    @Test
    void defaultThirtyDaysClearsOnlyExpiredExcerpts() throws Exception {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        insert(930101L, "ASSISTANT", META.formatted(1), now.minusDays(31));
        insert(930102L, "ASSISTANT", META.formatted(2), now.minusDays(29));
        insert(930103L, "USER", null, now.minusDays(60));

        assertThat(defaultJob.expireOlderThanRetention(now)).isEqualTo(1);

        JsonNode old = meta(930101L);
        JsonNode tool = old.path("trace").path("spans").get(1);
        assertThat(tool.get("input").isNull()).isTrue();
        assertThat(tool.get("output").isNull()).isTrue();
        assertThat(tool.path("attributes").path("ioExpired").asBoolean()).isTrue();
        assertThat(tool.path("attributes").has("ioTruncated")).isFalse();
        assertThat(tool.path("durationMs").asLong()).isEqualTo(40);
        assertThat(tool.path("name").asText()).isEqualTo("kb_search");
        assertThat(old.path("trace").path("traceId").asText()).isEqualTo("t-1");
        assertThat(old.path("usage").path("requests").asInt()).isEqualTo(1);

        JsonNode fresh = meta(930102L);
        assertThat(fresh.path("trace").path("spans").get(1).path("input").asText()).isEqualTo("user question");

        // 幂等：再跑一次不会再改
        assertThat(defaultJob.expireOlderThanRetention(now)).isZero();
    }

    @Test
    void zeroDaysDisablesCleanup() throws Exception {
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        insert(930201L, "ASSISTANT", META.formatted(3), now.minusDays(400));
        AdminAiTraceIoRetentionJob disabled = new AdminAiTraceIoRetentionJob(messageMapper, MAPPER, 0);

        assertThat(disabled.expireOlderThanRetention(now)).isZero();
        assertThat(meta(930201L).path("trace").path("spans").get(1).path("output").asText()).isEqualTo("tool result");
    }

    private JsonNode meta(long id) throws Exception {
        return MAPPER.readTree(jdbcTemplate.queryForObject(
                "SELECT agent_meta FROM agent_ai_message WHERE id = ?", String.class, id));
    }

    private void insert(long id, String role, String agentMeta, OffsetDateTime createdAt) {
        jdbcTemplate.update(
                "INSERT INTO agent_ai_message (id, conversation_id, agent_id, role, content, agent_meta, created_at)"
                        + " VALUES (?, 930001, 930000, ?, 'x', ?, ?)",
                id, role, agentMeta, Timestamp.from(createdAt.toInstant()));
    }
}
