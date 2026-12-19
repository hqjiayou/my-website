package com.mywebsite.admin.controller;

import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.dto.AdminAgentDtos.AdminAgentCreateRequest;
import com.mywebsite.admin.testsupport.AbstractAdminSpringBootTest;
import com.mywebsite.admin.testsupport.AdminTestJwtSigner;
import com.nimbusds.jose.jwk.RSAKey;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** V4 BE-2a：Agent 记忆策略（工作副本字段）。 */
@AutoConfigureMockMvc
@Sql(
        scripts = {"/rbac/rbac-h2-schema.sql", "/rbac/rbac-h2-data.sql"},
        executionPhase = Sql.ExecutionPhase.BEFORE_TEST_METHOD)
class AdminAgentMemoryMvcTest extends AbstractAdminSpringBootTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private String tokenFor(long userId) throws Exception {
        RSAKey pk = AdminTestJwtSigner.loadRsaFromClasspathPrivatePem("jwt/test-private.pem");
        return AdminTestJwtSigner.signAdminAccess(pk, "test-issuer", "ADMIN", userId);
    }

    @Test
    void memoryPolicyDefaultsToOnAndRoundTrips() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "mem_policy");
        String base = "/api/admin/agents/" + agentId + "/ai/memory-policy";

        mockMvc.perform(get(base).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.memoryMode").value("ON"));

        mockMvc.perform(put(base)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"memoryMode\":\"READ_ONLY\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.memoryMode").value("READ_ONLY"));

        mockMvc.perform(get(base).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(jsonPath("$.data.memoryMode").value("READ_ONLY"));
        org.assertj.core.api.Assertions.assertThat(jdbcTemplate.queryForObject(
                        "SELECT memory_mode FROM agent WHERE id = ?", String.class, agentId))
                .isEqualTo("READ_ONLY");
    }

    @Test
    void memoryPolicyRejectsUnknownModeAndMissingAgent() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "mem_policy_bad");

        mockMvc.perform(put("/api/admin/agents/" + agentId + "/ai/memory-policy")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"memoryMode\":\"SOMETIMES\"}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(get("/api/admin/agents/987654/ai/memory-policy")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void memorySummaryReturnsCountsOnlyNeverContent() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "mem_summary");
        long otherAgentId = createAgent(token, "mem_summary_other");
        String url = "/api/admin/agents/" + agentId + "/ai/memories/summary";

        mockMvc.perform(get(url).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.memoryMode").value("ON"))
                .andExpect(jsonPath("$.data.memoryCount").value(0))
                .andExpect(jsonPath("$.data.userCount").value(0))
                .andExpect(jsonPath("$.data.lastCreatedAt").doesNotExist());

        insertMemory(agentId, 11L, "likes tea", false);
        insertMemory(agentId, 11L, "lives in Tokyo", false);
        insertMemory(agentId, 12L, "vegetarian", false);
        insertMemory(agentId, 13L, "deleted one", true);
        insertMemory(otherAgentId, 14L, "other agent", false);

        String body = mockMvc.perform(get(url).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.memoryCount").value(3))
                .andExpect(jsonPath("$.data.userCount").value(2))
                .andExpect(jsonPath("$.data.lastCreatedAt").isNotEmpty())
                .andReturn()
                .getResponse()
                .getContentAsString();
        // Q8 默认：响应里不得出现记忆正文或用户 id 列表
        org.assertj.core.api.Assertions.assertThat(body)
                .doesNotContain("likes tea")
                .doesNotContain("vegetarian")
                .doesNotContain("userId");
    }

    @Test
    void memoryModeIsPartOfPublishedSnapshotAndRestore() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "mem_snapshot");
        String ai = "/api/admin/agents/" + agentId + "/ai";

        // 默认 ON 发布 r1：快照 memoryMode=ON，工作副本与 live 同 hash
        mockMvc.perform(post(ai + "/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.snapshot.memoryMode").value("ON"));
        mockMvc.perform(get(ai + "/working-copy-snapshot").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(jsonPath("$.data.unpublishedChanges").value(false));

        // 改成 OFF：工作副本出现未发布改动；发布 r2 冻结 OFF
        setMode(token, ai, "OFF");
        mockMvc.perform(get(ai + "/working-copy-snapshot").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(jsonPath("$.data.unpublishedChanges").value(true))
                .andExpect(jsonPath("$.data.snapshot.memoryMode").value("OFF"));
        mockMvc.perform(post(ai + "/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.snapshot.memoryMode").value("OFF"));
        String snapshotJson = jdbcTemplate.queryForObject(
                "SELECT snapshot_json FROM agent_ai_published_revision WHERE agent_id = ? AND revision_no = 2",
                String.class, agentId);
        org.assertj.core.api.Assertions.assertThat(snapshotJson).contains("\"memoryMode\":\"OFF\"");
        String r1Json = jdbcTemplate.queryForObject(
                "SELECT snapshot_json FROM agent_ai_published_revision WHERE agent_id = ? AND revision_no = 1",
                String.class, agentId);
        org.assertj.core.api.Assertions.assertThat(r1Json).doesNotContain("memoryMode");

        // Restore r1 把 ON 写回工作副本
        mockMvc.perform(post(ai + "/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.workingCopy.memoryMode").value("ON"));
        mockMvc.perform(get(ai + "/memory-policy").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(jsonPath("$.data.memoryMode").value("ON"));
    }

    private void setMode(String token, String ai, String mode) throws Exception {
        mockMvc.perform(put(ai + "/memory-policy")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"memoryMode\":\"" + mode + "\"}"))
                .andExpect(status().isOk());
    }

    private void insertMemory(long agentId, long userId, String content, boolean deleted) {
        jdbcTemplate.update(
                "INSERT INTO agent_user_memory (agent_id, user_id, content, deleted) VALUES (?, ?, ?, ?)",
                agentId, userId, content, deleted);
    }

    private long createAgent(String token, String codeSuffix) throws Exception {
        String agentCode = codeSuffix + Long.toHexString(System.nanoTime());
        MvcResult createResult = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentCreateRequest(
                                agentCode, "Memory Agent", "CAR_REPAIR", null, null, null))))
                .andExpect(status().isOk())
                .andReturn();
        return MAPPER.readTree(createResult.getResponse().getContentAsString()).path("data").path("id").asLong();
    }
}
