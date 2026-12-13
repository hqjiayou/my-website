package com.mywebsite.admin.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.dto.AdminAgentDtos.AdminAgentCreateRequest;
import com.mywebsite.admin.dto.AdminAiPromptTemplateDtos.AdminAgentPromptConfigUpdateRequest;
import com.mywebsite.admin.testsupport.AbstractAdminSpringBootTest;
import com.mywebsite.admin.testsupport.AdminTestJwtSigner;
import com.nimbusds.jose.jwk.RSAKey;
import java.math.BigDecimal;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@AutoConfigureMockMvc
@Sql(
        scripts = {"/rbac/rbac-h2-schema.sql", "/rbac/rbac-h2-data.sql"},
        executionPhase = Sql.ExecutionPhase.BEFORE_TEST_METHOD)
class AdminAgentPublishedRevisionMvcTest extends AbstractAdminSpringBootTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Set<String> SNAPSHOT_KEYS = Set.of(
            "systemPrompt",
            "temperature",
            "promptTemplateId",
            "defaultSkillIds",
            "chainKeyEntryIds",
            "chainCliEntryIds",
            "mcp",
            "knowledgeBaseIds");

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private String tokenFor(long userId) throws Exception {
        RSAKey pk = AdminTestJwtSigner.loadRsaFromClasspathPrivatePem("jwt/test-private.pem");
        return AdminTestJwtSigner.signAdminAccess(pk, "test-issuer", "ADMIN", userId);
    }

    @Test
    void publishFreezesClosedSnapshotAndAdvancesLive() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_closed");
        seedWorkingCopy(agentId);

        MvcResult publishResult = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"note\":\"first ship\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revisionNo").value(1))
                .andExpect(jsonPath("$.data.live").value(true))
                .andExpect(jsonPath("$.data.note").value("first ship"))
                .andExpect(jsonPath("$.data.snapshot.systemPrompt").value("published prompt"))
                .andExpect(jsonPath("$.data.snapshot.defaultSkillIds[0]").value("skill-a"))
                .andExpect(jsonPath("$.data.snapshot.chainKeyEntryIds").isArray())
                .andExpect(jsonPath("$.data.snapshot.chainCliEntryIds").isArray())
                .andExpect(jsonPath("$.data.snapshot.mcp.mode").value("OFF"))
                .andExpect(jsonPath("$.data.snapshot.knowledgeBaseIds", hasSize(1)))
                .andReturn();

        JsonNode snapshot = MAPPER.readTree(publishResult.getResponse().getContentAsString())
                .path("data")
                .path("snapshot");
        Set<String> keys = new LinkedHashSet<>();
        Iterator<String> names = snapshot.fieldNames();
        while (names.hasNext()) {
            keys.add(names.next());
        }
        assertThat(keys).isEqualTo(SNAPSHOT_KEYS);
        assertThat(snapshot.path("mcp").fieldNames())
                .toIterable()
                .containsExactlyInAnyOrder("mode", "serverNames");

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)))
                .andExpect(jsonPath("$.data[0].revisionNo").value(1))
                .andExpect(jsonPath("$.data[0].live").value(true));

        Integer liveNo = jdbcTemplate.queryForObject(
                "SELECT live_revision_no FROM agent WHERE id = ?", Integer.class, agentId);
        assertThat(liveNo).isEqualTo(1);
    }

    @Test
    void saveWithoutPublishDoesNotCreateRevision() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_save_only");

        mockMvc.perform(put("/api/admin/agents/" + agentId + "/ai/prompt")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentPromptConfigUpdateRequest(
                                "draft only", BigDecimal.valueOf(0.2), List.of("s1")))))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(0)));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/prompt")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.systemPrompt").value("draft only"));
    }

    @Test
    void republishSameHashConflicts() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_noop");
        seedWorkingCopy(agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revisionNo").value(1));

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict());

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)));
    }

    @Test
    void publishForbiddenWithoutUpdatePermission() throws Exception {
        String adminToken = tokenFor(500L);
        long agentId = createAgent(adminToken, "pub_forbid");

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(100L))
                        .contentType(APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void revisionHasNoUpdateApi() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_immutable");
        seedWorkingCopy(agentId);
        MvcResult published = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andReturn();
        String hash = MAPPER.readTree(published.getResponse().getContentAsString())
                .path("data")
                .path("contentHash")
                .asText();

        // 无 PUT/PATCH 映射；不要求特定 405（框架可能包装成其它非 2xx）。
        mockMvc.perform(put("/api/admin/agents/" + agentId + "/ai/published-revisions/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"note\":\"mutate\"}"))
                .andExpect(result -> assertThat(result.getResponse().getStatus()).isGreaterThanOrEqualTo(400));
        mockMvc.perform(patch("/api/admin/agents/" + agentId + "/ai/published-revisions/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"note\":\"mutate\"}"))
                .andExpect(result -> assertThat(result.getResponse().getStatus()).isGreaterThanOrEqualTo(400));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/published-revisions/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.contentHash").value(hash))
                .andExpect(jsonPath("$.data.revisionNo").value(1));
    }

    @Test
    void restoreWritesSnapshotBackWithoutTouchingLive() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_restore");
        seedWorkingCopy(agentId);
        long snapshotBaseId = jdbcTemplate.queryForObject(
                "SELECT base_id FROM agent_ai_knowledge_base_subscription WHERE agent_id = ?", Long.class, agentId);
        publishRevision(token, agentId);
        Long liveRevisionId = jdbcTemplate.queryForObject(
                "SELECT live_revision_id FROM agent WHERE id = ?", Long.class, agentId);

        // 工作副本漂移：Prompt/技能、MCP、额外订阅一个别人建的空间。
        mockMvc.perform(put("/api/admin/agents/" + agentId + "/ai/prompt")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentPromptConfigUpdateRequest(
                                "later draft", BigDecimal.valueOf(0.9), List.of("skill-b")))))
                .andExpect(status().isOk());
        jdbcTemplate.update(
                "UPDATE agent_ai_mcp_selection SET mode = 'CUSTOM', server_names = ? WHERE agent_id = ?",
                "[\"srv\"]",
                agentId);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_knowledge_base (created_by_agent_id, name, is_default, deleted, version)"
                        + " VALUES (?, 'foreign KB', FALSE, FALSE, 0)",
                agentId + 100000);
        long foreignBaseId = jdbcTemplate.queryForObject(
                "SELECT id FROM agent_ai_knowledge_base WHERE name = 'foreign KB'", Long.class);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_knowledge_base_subscription (base_id, agent_id) VALUES (?, ?)",
                foreignBaseId,
                agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.restoredRevisionNo").value(1))
                .andExpect(jsonPath("$.data.liveRevisionNo").value(1))
                .andExpect(jsonPath("$.data.workingCopy.systemPrompt").value("published prompt"))
                .andExpect(jsonPath("$.data.workingCopy.defaultSkillIds[0]").value("skill-a"))
                .andExpect(jsonPath("$.data.workingCopy.mcp.mode").value("OFF"))
                .andExpect(jsonPath("$.data.workingCopy.knowledgeBaseIds", hasSize(1)))
                .andExpect(jsonPath("$.data.workingCopy.knowledgeBaseIds[0]").value(snapshotBaseId))
                .andExpect(jsonPath("$.data.skippedKnowledgeBaseIds", hasSize(0)));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/prompt")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.systemPrompt").value("published prompt"));

        // live 指针与修订行都不动
        assertThat(jdbcTemplate.queryForObject("SELECT live_revision_id FROM agent WHERE id = ?", Long.class, agentId))
                .isEqualTo(liveRevisionId);
        assertThat(jdbcTemplate.queryForObject(
                        "SELECT live_revision_no FROM agent WHERE id = ?", Integer.class, agentId))
                .isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM agent_ai_published_revision WHERE agent_id = ?", Integer.class, agentId))
                .isEqualTo(1);

        // 工作副本与快照逐位一致：再 Publish 应命中同 hash 空转 409
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict());
    }

    @Test
    void restoreSkipsMissingKnowledgeBase() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_restore_kb");
        seedWorkingCopy(agentId);
        long baseId = jdbcTemplate.queryForObject(
                "SELECT base_id FROM agent_ai_knowledge_base_subscription WHERE agent_id = ?", Long.class, agentId);
        publishRevision(token, agentId);

        jdbcTemplate.update("DELETE FROM agent_ai_knowledge_base_subscription WHERE agent_id = ?", agentId);
        jdbcTemplate.update("UPDATE agent_ai_knowledge_base SET deleted = TRUE WHERE id = ?", baseId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.skippedKnowledgeBaseIds[0]").value(baseId))
                .andExpect(jsonPath("$.data.workingCopy.knowledgeBaseIds", hasSize(0)));
    }

    @Test
    void restoreMissingRevisionIsNotFound() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_restore_404");

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/9/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void restoreForbiddenWithoutUpdatePermission() throws Exception {
        String adminToken = tokenFor(500L);
        long agentId = createAgent(adminToken, "pub_restore_403");
        seedWorkingCopy(agentId);
        publishRevision(adminToken, agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(100L)))
                .andExpect(status().isForbidden());
    }

    private void publishRevision(String token, long agentId) throws Exception {
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk());
    }

    private long createAgent(String token, String codeSuffix) throws Exception {
        String agentCode = codeSuffix + Long.toHexString(System.nanoTime());
        MvcResult createResult = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentCreateRequest(
                                agentCode, "Publish Agent", "CAR_REPAIR", null, null, null))))
                .andExpect(status().isOk())
                .andReturn();
        return MAPPER.readTree(createResult.getResponse().getContentAsString()).path("data").path("id").asLong();
    }

    private void seedWorkingCopy(long agentId) {
        jdbcTemplate.update(
                "UPDATE agent SET prompt_system_prompt = ?, prompt_temperature = ?, default_skill_ids = ?,"
                        + " chain_key_entry_ids = ?, chain_cli_entry_ids = ? WHERE id = ?",
                "published prompt",
                new BigDecimal("0.40"),
                "[\"skill-a\"]",
                "[]",
                "[]",
                agentId);
        jdbcTemplate.update("DELETE FROM agent_ai_mcp_selection WHERE agent_id = ?", agentId);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_mcp_selection (agent_id, mode, server_names, deleted, version)"
                        + " VALUES (?, 'OFF', NULL, FALSE, 0)",
                agentId);
        org.springframework.jdbc.support.GeneratedKeyHolder keyHolder =
                new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbcTemplate.update(
                connection -> {
                    java.sql.PreparedStatement ps = connection.prepareStatement(
                            "INSERT INTO agent_ai_knowledge_base"
                                    + " (created_by_agent_id, name, is_default, deleted, version)"
                                    + " VALUES (?, 'KB for publish', TRUE, FALSE, 0)",
                            new String[] {"id"});
                    ps.setLong(1, agentId);
                    return ps;
                },
                keyHolder);
        long baseId = keyHolder.getKey().longValue();
        jdbcTemplate.update("DELETE FROM agent_ai_knowledge_base_subscription WHERE agent_id = ?", agentId);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_knowledge_base_subscription (base_id, agent_id) VALUES (?, ?)",
                baseId,
                agentId);
    }
}
