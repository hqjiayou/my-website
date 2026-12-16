package com.mywebsite.admin.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.dto.AdminAgentDtos.AdminAgentCreateRequest;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.service.impl.AdminAgentMemoryAuditLog;
import com.mywebsite.admin.service.impl.AdminAgentMemoryRetentionJob;
import com.mywebsite.admin.testsupport.AbstractAdminSpringBootTest;
import com.mywebsite.admin.testsupport.AdminTestJwtSigner;
import com.mywebsite.agent.mapper.AgentUserMemoryMapper;
import com.nimbusds.jose.jwk.RSAKey;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** V4 BE-2d：记忆审计 + 可配置保留期（默认不自动删除）。 */
@AutoConfigureMockMvc
@Sql(
        scripts = {"/rbac/rbac-h2-schema.sql", "/rbac/rbac-h2-data.sql"},
        executionPhase = Sql.ExecutionPhase.BEFORE_TEST_METHOD)
class AdminAgentMemoryAuditMvcTest extends AbstractAdminSpringBootTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private AdminAgentMemoryRetentionJob retentionJob;

    @Autowired
    private AdminAgentMemoryAuditLog auditLog;

    @Autowired
    private AgentUserMemoryMapper memoryMapper;

    @Autowired
    private AdminAgentMapper agentMapper;

    private String tokenFor(long userId) throws Exception {
        RSAKey pk = AdminTestJwtSigner.loadRsaFromClasspathPrivatePem("jwt/test-private.pem");
        return AdminTestJwtSigner.signAdminAccess(pk, "test-issuer", "ADMIN", userId);
    }

    @Test
    void summaryViewAndPolicyChangeAreAuditedWithoutContent() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "mem_audit");
        String ai = "/api/admin/agents/" + agentId + "/ai";
        insertMemory(agentId, 21L, "secret preference", OffsetDateTime.now(ZoneOffset.UTC));

        mockMvc.perform(get(ai + "/memories/summary").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());
        mockMvc.perform(put(ai + "/memory-policy")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"memoryMode\":\"OFF\"}"))
                .andExpect(status().isOk());

        String body = mockMvc.perform(get(ai + "/memories/audit").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].action").value("UPDATE_POLICY"))
                .andExpect(jsonPath("$.data[0].detail").value("ON -> OFF"))
                .andExpect(jsonPath("$.data[0].adminUserId").value(500))
                .andExpect(jsonPath("$.data[0].createdAt").isNotEmpty())
                .andExpect(jsonPath("$.data[1].action").value("VIEW_SUMMARY"))
                .andExpect(jsonPath("$.data[1].detail").value("count=1"))
                .andReturn()
                .getResponse()
                .getContentAsString();
        assertThat(body).doesNotContain("secret preference").doesNotContain("userId\":21");

        mockMvc.perform(get(ai + "/memories/audit?limit=1").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(jsonPath("$.data.length()").value(1));
        mockMvc.perform(get("/api/admin/agents/987654/ai/memories/audit")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void retentionDefaultsToNeverDelete() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "mem_keep");
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        insertMemory(agentId, 31L, "very old", now.minusDays(4000));

        assertThat(retentionJob.purgeExpired(now)).isZero();
        assertThat(liveCount(agentId)).isEqualTo(1);
        assertThat(auditLog.recent(agentId, 50)).isEmpty();
    }

    @Test
    void configuredRetentionSoftDeletesOnlyExpiredMemoriesAndAuditsCount() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "mem_purge");
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        insertMemory(agentId, 41L, "old a", now.minusDays(40));
        insertMemory(agentId, 42L, "old b", now.minusDays(31));
        insertMemory(agentId, 41L, "fresh", now.minusDays(5));

        AdminAgentMemoryRetentionJob job = new AdminAgentMemoryRetentionJob(memoryMapper, agentMapper, auditLog, 30);
        assertThat(job.purgeExpired(now)).isGreaterThanOrEqualTo(2);
        assertThat(liveCount(agentId)).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM agent_user_memory WHERE agent_id = ? AND deleted = TRUE",
                        Long.class,
                        agentId))
                .isEqualTo(2L);
        var entries = auditLog.recent(agentId, 50);
        assertThat(entries).hasSize(1);
        assertThat(entries.get(0).action()).isEqualTo("RETENTION_PURGE");
        assertThat(entries.get(0).detail()).isEqualTo("deleted=2, retentionDays=30");
        assertThat(entries.get(0).adminUserId()).isNull();
    }

    private long liveCount(long agentId) {
        return jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM agent_user_memory WHERE agent_id = ? AND deleted = FALSE", Long.class, agentId);
    }

    private void insertMemory(long agentId, long userId, String content, OffsetDateTime createdAt) {
        jdbcTemplate.update(
                "INSERT INTO agent_user_memory (agent_id, user_id, content, created_at) VALUES (?, ?, ?, ?)",
                agentId, userId, content, Timestamp.from(createdAt.toInstant()));
    }

    private long createAgent(String token, String codeSuffix) throws Exception {
        String agentCode = codeSuffix + Long.toHexString(System.nanoTime());
        MvcResult createResult = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentCreateRequest(
                                agentCode, "Memory Audit Agent", "CAR_REPAIR", null, null, null))))
                .andExpect(status().isOk())
                .andReturn();
        return MAPPER.readTree(createResult.getResponse().getContentAsString()).path("data").path("id").asLong();
    }
}
