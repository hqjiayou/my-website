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
            "knowledgeBaseIds",
            "memoryMode",
            "toolPermissionModes");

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
                .andExpect(jsonPath("$.data.snapshot.memoryMode").value("READ_ONLY"))
                .andExpect(jsonPath("$.data.snapshot.toolPermissionModes.skill-a").value("OFF"))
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
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}")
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
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}")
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

    @Test
    void setLiveSwitchesPointerOnlyAndKeepsWorkingCopyAndRevisions() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_setlive");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        updatePrompt(token, agentId, "second prompt", "0.70", "skill-b");
        publishRevision(token, agentId);
        assertThat(liveRevisionNo(agentId)).isEqualTo(2);

        Long r1Id = jdbcTemplate.queryForObject(
                "SELECT id FROM agent_ai_published_revision WHERE agent_id = ? AND revision_no = 1",
                Long.class,
                agentId);
        String r2HashBefore = jdbcTemplate.queryForObject(
                "SELECT content_hash FROM agent_ai_published_revision WHERE agent_id = ? AND revision_no = 2",
                String.class,
                agentId);
        var workingBefore = workingCopyRows(agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/set-live")
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":2}")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revisionNo").value(1))
                .andExpect(jsonPath("$.data.live").value(true))
                .andExpect(jsonPath("$.data.snapshot.systemPrompt").value("published prompt"));

        assertThat(liveRevisionNo(agentId)).isEqualTo(1);
        assertThat(jdbcTemplate.queryForObject("SELECT live_revision_id FROM agent WHERE id = ?", Long.class, agentId))
                .isEqualTo(r1Id);
        // 修订行一条不少、r2 内容不变
        assertThat(jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM agent_ai_published_revision WHERE agent_id = ?", Integer.class, agentId))
                .isEqualTo(2);
        assertThat(jdbcTemplate.queryForObject(
                        "SELECT content_hash FROM agent_ai_published_revision WHERE agent_id = ? AND revision_no = 2",
                        String.class,
                        agentId))
                .isEqualTo(r2HashBefore);
        // 工作副本（agent 行各列 / MCP selection / 知识订阅）逐位保持
        assertThat(workingCopyRows(agentId)).isEqualTo(workingBefore);

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(2)))
                .andExpect(jsonPath("$.data[0].revisionNo").value(2))
                .andExpect(jsonPath("$.data[0].live").value(false))
                .andExpect(jsonPath("$.data[1].revisionNo").value(1))
                .andExpect(jsonPath("$.data[1].live").value(true));
    }

    @Test
    void setLiveOnCurrentLiveConflicts() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_setlive_409");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/set-live")
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isConflict());
        assertThat(liveRevisionNo(agentId)).isEqualTo(1);
    }

    @Test
    void setLiveAndRestoreWithoutExpectedLiveConflictWhenLiveExists() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_omit_expected");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        updatePrompt(token, agentId, "second prompt", "0.70", "skill-b");
        publishRevision(token, agentId);

        // 已有 live（r2）時省略 expectedLiveRevisionNo：與 Publish 同口徑 409，不盲切/盲恢復
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/set-live")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.data.currentLiveRevisionNo").value(2));
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.data.currentLiveRevisionNo").value(2));
        assertThat(liveRevisionNo(agentId)).isEqualTo(2);
    }

    @Test
    void setLiveMissingRevisionIsNotFound() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_setlive_404");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/9/set-live")
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNotFound());
        assertThat(liveRevisionNo(agentId)).isEqualTo(1);
    }

    @Test
    void setLiveForbiddenWithoutUpdatePermission() throws Exception {
        String adminToken = tokenFor(500L);
        long agentId = createAgent(adminToken, "pub_setlive_403");
        seedWorkingCopy(agentId);
        publishRevision(adminToken, agentId);
        updatePrompt(adminToken, agentId, "second prompt", "0.70", "skill-b");
        publishRevision(adminToken, agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/set-live")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(100L)))
                .andExpect(status().isForbidden());
        assertThat(liveRevisionNo(agentId)).isEqualTo(2);
    }

    @Test
    void publishAfterSetLiveCreatesNextRevisionWhenWorkingCopyDiffersFromLive() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_setlive_r3");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        updatePrompt(token, agentId, "second prompt", "0.70", "skill-b");
        publishRevision(token, agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/set-live")
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":2}")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());

        // 工作副本仍是 r2 内容、与新 live（r1）不同 → 带前置条件 Publish 成功并生成 r3（revision_no 不复用）
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revisionNo").value(3))
                .andExpect(jsonPath("$.data.live").value(true));
        assertThat(liveRevisionNo(agentId)).isEqualTo(3);
    }

    @Test
    void publishAfterSetLiveConflictsWhenWorkingCopyEqualsNewLive() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_setlive_same");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        updatePrompt(token, agentId, "second prompt", "0.70", "skill-b");
        publishRevision(token, agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/set-live")
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":2}")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());

        // 工作副本已与新 live（r1）逐位一致 → 同 hash 空转 409，不新增修订
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict());
        assertThat(jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM agent_ai_published_revision WHERE agent_id = ?", Integer.class, agentId))
                .isEqualTo(2);
    }

    @Test
    void publishExpectedLiveMismatchConflictsWithCurrentLive() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_exp_mismatch");
        seedWorkingCopy(agentId);

        // 从未发布：current = 0，调用方却以为是 3。
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":3}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.data.currentLiveRevisionNo").value(0));
        assertThat(liveRevisionNo(agentId)).isNull();
        assertThat(jdbcTemplate.queryForObject(
                        "SELECT COUNT(*) FROM agent_ai_published_revision WHERE agent_id = ?", Integer.class, agentId))
                .isZero();
    }

    @Test
    void publishExpectedLiveMatchesSucceedsAndOmittedAfterLiveConflicts() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_exp_match");
        seedWorkingCopy(agentId);

        // 从未发布 → 期望 0 通过。
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":0}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revisionNo").value(1));

        updatePrompt(token, agentId, "second prompt", "0.50", "skill-b");

        // 期望 1 通过（live 已是 r1）；响应不带 conflict data。
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revisionNo").value(2));

        updatePrompt(token, agentId, "third prompt", "0.60", "skill-c");

        // 已有 live 时缺省前置条件一律拒绝（409 + 当前 live），不盲目覆盖；live 指针不动。
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"note\":\"no precondition\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.data.currentLiveRevisionNo").value(2));
        assertThat(liveRevisionNo(agentId)).isEqualTo(2);

        // 带正确前置条件才发布 r3。
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revisionNo").value(3));
    }

    @Test
    void publishNoChangeConflictHasNoCurrentLiveData() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_exp_nochange");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);

        // 前置条件满足但内容无变更：仍是旧语义的 409，data 为空（调用方据此区分两种 409）。
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.data").doesNotExist());
    }

    @Test
    void publishRejectsNegativeExpectedLive() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "pub_exp_neg");
        seedWorkingCopy(agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":-1}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void setLiveExpectedLiveMismatchConflictsAndKeepsPointer() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "live_exp_mismatch");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        updatePrompt(token, agentId, "second prompt", "0.50", "skill-b");
        publishRevision(token, agentId);
        assertThat(liveRevisionNo(agentId)).isEqualTo(2);

        // 调用方以为 live 还是 r3（过期视图）→ 409 + 当前 live=2，指针不动。
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/set-live")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":3}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.data.currentLiveRevisionNo").value(2));
        assertThat(liveRevisionNo(agentId)).isEqualTo(2);

        // 期望值正确 → 切换成功。
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/set-live")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.revisionNo").value(1))
                .andExpect(jsonPath("$.data.live").value(true));
        assertThat(liveRevisionNo(agentId)).isEqualTo(1);
    }

    @Test
    void restoreStaleWorkingCopyHashConflictsAndKeepsWorkingCopy() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "restore_hash_stale");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        String seenHash = workingCopyHash(token, agentId);

        // 别处保存了改动：调用方手里的 hash 过期
        updatePrompt(token, agentId, "saved elsewhere", "0.50", "skill-b");
        String currentHash = workingCopyHash(token, agentId);
        assertThat(currentHash).isNotEqualTo(seenHash);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1,\"expectedWorkingCopyHash\":\"" + seenHash + "\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.data.currentWorkingCopyHash").value(currentHash));
        assertThat(jdbcTemplate.queryForObject(
                        "SELECT prompt_system_prompt FROM agent WHERE id = ?", String.class, agentId))
                .isEqualTo("saved elsewhere");

        // 用最新 hash 再试 → 成功写回 r1
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1,\"expectedWorkingCopyHash\":\"" + currentHash + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.restoredRevisionNo").value(1));
        assertThat(jdbcTemplate.queryForObject(
                        "SELECT prompt_system_prompt FROM agent WHERE id = ?", String.class, agentId))
                .isEqualTo("published prompt");
    }

    @Test
    void restoreExpectedLiveMismatchConflictsWithCurrentLive() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "restore_live_stale");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":2}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.data.currentLiveRevisionNo").value(1));

        // 缺省前置（旧客户端）已有 live 时按过期拒绝，不盲恢复
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.data.currentLiveRevisionNo").value(1));

        // 带正确前置 → 成功
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":1}"))
                .andExpect(status().isOk());
    }

    private String workingCopyHash(String token, long agentId) throws Exception {
        MvcResult result = mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/working-copy-snapshot")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn();
        return MAPPER.readTree(result.getResponse().getContentAsString())
                .path("data")
                .path("contentHash")
                .asText();
    }

    @Test
    void workingCopySnapshotWithoutLiveIsUnpublished() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "wc_nolive");
        seedWorkingCopy(agentId);

        mockMvc.perform(get(workingCopySnapshotUrl(agentId)).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unpublishedChanges").value(true))
                .andExpect(jsonPath("$.data.liveContentHash").doesNotExist())
                .andExpect(jsonPath("$.data.liveRevisionNo").doesNotExist())
                .andExpect(jsonPath("$.data.contentHash").isNotEmpty())
                .andExpect(jsonPath("$.data.snapshot.systemPrompt").value("published prompt"));
    }

    @Test
    void workingCopySnapshotMatchesLiveRightAfterPublish() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "wc_publish");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        String liveHash = jdbcTemplate.queryForObject(
                "SELECT content_hash FROM agent_ai_published_revision WHERE agent_id = ? AND revision_no = 1",
                String.class,
                agentId);

        JsonNode data = workingCopySnapshot(token, agentId);
        assertThat(data.path("unpublishedChanges").asBoolean()).isFalse();
        assertThat(data.path("contentHash").asText()).isEqualTo(liveHash);
        assertThat(data.path("liveContentHash").asText()).isEqualTo(liveHash);
        assertThat(data.path("liveRevisionNo").asInt()).isEqualTo(1);
        Set<String> keys = new LinkedHashSet<>();
        data.path("snapshot").fieldNames().forEachRemaining(keys::add);
        assertThat(keys).isEqualTo(SNAPSHOT_KEYS);
    }

    @Test
    void workingCopySnapshotReflectsPromptEditAndPublishSucceeds() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "wc_edit");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        updatePrompt(token, agentId, "edited prompt", "0.40", "skill-a");

        JsonNode data = workingCopySnapshot(token, agentId);
        assertThat(data.path("unpublishedChanges").asBoolean()).isTrue();
        assertThat(data.path("snapshot").path("systemPrompt").asText()).isEqualTo("edited prompt");
        assertThat(data.path("contentHash").asText()).isNotEqualTo(data.path("liveContentHash").asText());

        // true ⇒ Publish 必成功
        publishRevision(token, agentId);
        assertThat(workingCopySnapshot(token, agentId).path("unpublishedChanges").asBoolean()).isFalse();
    }

    @Test
    void workingCopySnapshotUnchangedMeansPublishConflicts() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "wc_conflict");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        assertThat(workingCopySnapshot(token, agentId).path("unpublishedChanges").asBoolean()).isFalse();

        // false ⇒ Publish 必 409
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict());
    }

    @Test
    void workingCopySnapshotAfterRestoreEqualsRevisionHash() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "wc_restore");
        seedWorkingCopy(agentId);
        publishRevision(token, agentId);
        updatePrompt(token, agentId, "second prompt", "0.70", "skill-b");
        publishRevision(token, agentId);
        String r1Hash = jdbcTemplate.queryForObject(
                "SELECT content_hash FROM agent_ai_published_revision WHERE agent_id = ? AND revision_no = 1",
                String.class,
                agentId);

        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions/1/restore")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":2}"))
                .andExpect(status().isOk());

        JsonNode data = workingCopySnapshot(token, agentId);
        assertThat(data.path("contentHash").asText()).isEqualTo(r1Hash);
        // live 仍是 r2，工作副本已回到 r1 内容 → 有未发布改动，且 Publish 会成功（r3）
        assertThat(data.path("liveRevisionNo").asInt()).isEqualTo(2);
        assertThat(data.path("unpublishedChanges").asBoolean()).isTrue();
    }

    @Test
    void workingCopySnapshotMissingAgentIsNotFound() throws Exception {
        mockMvc.perform(get(workingCopySnapshotUrl(999999L))
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(500L)))
                .andExpect(status().isNotFound());
    }

    @Test
    void workingCopySnapshotForbiddenWithoutListPermission() throws Exception {
        long agentId = createAgent(tokenFor(500L), "wc_403");

        mockMvc.perform(get(workingCopySnapshotUrl(agentId))
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(100L)))
                .andExpect(status().isForbidden());
    }

    private String workingCopySnapshotUrl(long agentId) {
        return "/api/admin/agents/" + agentId + "/ai/working-copy-snapshot";
    }

    private JsonNode workingCopySnapshot(String token, long agentId) throws Exception {
        MvcResult result = mockMvc.perform(
                        get(workingCopySnapshotUrl(agentId)).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn();
        return MAPPER.readTree(result.getResponse().getContentAsString()).path("data");
    }

    private Integer liveRevisionNo(long agentId) {
        return jdbcTemplate.queryForObject("SELECT live_revision_no FROM agent WHERE id = ?", Integer.class, agentId);
    }

    /** 工作副本的全部落点：agent 行 Prompt/链列 + MCP selection + 知识订阅。 */
    private List<Object> workingCopyRows(long agentId) {
        return List.of(
                jdbcTemplate.queryForMap(
                        "SELECT prompt_system_prompt, prompt_temperature, prompt_template_id, default_skill_ids,"
                                + " chain_key_entry_ids, chain_cli_entry_ids FROM agent WHERE id = ?",
                        agentId),
                jdbcTemplate.queryForList(
                        "SELECT mode, server_names, deleted FROM agent_ai_mcp_selection WHERE agent_id = ?", agentId),
                jdbcTemplate.queryForList(
                        "SELECT base_id FROM agent_ai_knowledge_base_subscription WHERE agent_id = ? ORDER BY base_id",
                        agentId));
    }

    private void updatePrompt(String token, long agentId, String prompt, String temperature, String skillId)
            throws Exception {
        mockMvc.perform(put("/api/admin/agents/" + agentId + "/ai/prompt")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentPromptConfigUpdateRequest(
                                prompt, new BigDecimal(temperature), List.of(skillId)))))
                .andExpect(status().isOk());
    }

    private void publishRevision(String token, long agentId) throws Exception {
        Integer live = liveRevisionNo(agentId);
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content("{\"expectedLiveRevisionNo\":" + (live == null ? 0 : live) + "}"))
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
                        + " chain_key_entry_ids = ?, chain_cli_entry_ids = ?, memory_mode = 'READ_ONLY',"
                        + " tool_permission_modes = '{\"skill-a\":\"OFF\"}' WHERE id = ?",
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
