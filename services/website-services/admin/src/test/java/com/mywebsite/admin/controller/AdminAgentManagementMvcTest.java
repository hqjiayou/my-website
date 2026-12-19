package com.mywebsite.admin.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.dto.AdminAiPromptTemplateDtos.AdminAgentPromptConfigUpdateRequest;
import com.mywebsite.admin.dto.AdminAiPromptTemplateDtos.AdminAgentPromptLoadTemplateRequest;
import com.mywebsite.admin.dto.AdminAgentDtos.AdminAgentCreateRequest;
import com.mywebsite.admin.dto.AdminAgentDtos.AdminAgentKindUpdateRequest;
import com.mywebsite.admin.dto.AdminAgentDtos.AdminAgentStatusUpdateRequest;
import com.mywebsite.admin.dto.AdminAgentDtos.AdminAgentUpdateRequest;
import com.mywebsite.admin.testsupport.AbstractAdminSpringBootTest;
import com.mywebsite.admin.testsupport.AdminTestJwtSigner;
import com.nimbusds.jose.jwk.RSAKey;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@AutoConfigureMockMvc
@Sql(
        scripts = {"/rbac/rbac-h2-schema.sql", "/rbac/rbac-h2-data.sql"},
        executionPhase = Sql.ExecutionPhase.BEFORE_TEST_METHOD)
class AdminAgentManagementMvcTest extends AbstractAdminSpringBootTest {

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
    void listSitesWithoutBearerIs401() throws Exception {
        mockMvc.perform(get("/api/admin/agents")).andExpect(status().isUnauthorized());
    }

    @Test
    void listSitesForbiddenWithoutPermission() throws Exception {
        mockMvc.perform(get("/api/admin/agents").header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(300L)))
                .andExpect(status().isForbidden());
    }

    @Test
    void createListDetailUpdateStatusDeleteFlow() throws Exception {
        String token = tokenFor(500L);
        String agentCode = "s" + Long.toHexString(System.nanoTime());
        String createBody = MAPPER.writeValueAsString(new AdminAgentCreateRequest(
                agentCode, "Demo Agent", "CAR_REPAIR", "demo.example.com", "desc", null));

        MvcResult createResult = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(createBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.agentCode").value(agentCode))
                .andExpect(jsonPath("$.data.status").value("ACTIVE"))
                .andExpect(jsonPath("$.data.version").value(0))
                .andReturn();

        long id = MAPPER.readTree(createResult.getResponse().getContentAsString()).path("data").path("id").asLong();

        mockMvc.perform(get("/api/admin/agents").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .param("pageNum", "1")
                        .param("pageSize", "20")
                        .param("agentType", "CAR_REPAIR"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[?(@.agentCode == '%s')]".formatted(agentCode)).exists())
                .andExpect(jsonPath("$.data.pageNum").value(1))
                .andExpect(jsonPath("$.data.pageSize").value(20));

        mockMvc.perform(get("/api/admin/agents/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.agentName").value("Demo Agent"))
                .andExpect(jsonPath("$.data.description").value("desc"));

        String updateBody = MAPPER.writeValueAsString(
                new AdminAgentUpdateRequest("Demo Agent Renamed", "SALON", null, "updated", 0));
        mockMvc.perform(put("/api/admin/agents/" + id)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(updateBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.agentName").value("Demo Agent Renamed"))
                .andExpect(jsonPath("$.data.agentType").value("SALON"))
                .andExpect(jsonPath("$.data.version").value(1));

        String statusBody = MAPPER.writeValueAsString(new AdminAgentStatusUpdateRequest("DISABLED", 1));
        mockMvc.perform(patch("/api/admin/agents/" + id + "/status")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(statusBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("DISABLED"))
                .andExpect(jsonPath("$.data.version").value(2));

        mockMvc.perform(delete("/api/admin/agents/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/admin/agents/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNotFound());

        mockMvc.perform(get("/api/admin/agents").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[?(@.agentCode == '%s')]".formatted(agentCode)).doesNotExist());
    }

    @Test
    void createDuplicateAgentCodeReturnsConflict() throws Exception {
        String token = tokenFor(500L);
        String agentCode = "dup_site_" + Long.toHexString(System.nanoTime());
        String body = MAPPER.writeValueAsString(
                new AdminAgentCreateRequest(agentCode, "One", "CAKE", null, null, null));

        mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isConflict());
    }

    @Test
    void optimisticConflictOnStaleVersion() throws Exception {
        String token = tokenFor(500L);
        String agentCode = "olv_" + Long.toHexString(System.nanoTime());
        MvcResult createResult = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentCreateRequest(agentCode, "OLV", "CLINIC", null, null, null))))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode data = MAPPER.readTree(createResult.getResponse().getContentAsString()).path("data");
        long id = data.path("id").asLong();

        mockMvc.perform(put("/api/admin/agents/" + id)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentUpdateRequest("First", "CLINIC", null, null, 0))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.version").value(1));

        mockMvc.perform(put("/api/admin/agents/" + id)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentUpdateRequest("Stale", "CLINIC", null, null, 0))))
                .andExpect(status().isConflict());
    }

    @Test
    void validationRejectsInvalidAgentCodeAndType() throws Exception {
        String token = tokenFor(500L);

        mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentCreateRequest("BadCode", "n", "CAR_REPAIR", null, null, null))))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentCreateRequest("ok_code", "n", "bad type!", null, null, null))))
                .andExpect(status().isBadRequest());
    }

    @Test
    void createAcceptsPresetAndCustomTags() throws Exception {
        String token = tokenFor(500L);
        String presetCode = "tag_p_" + Long.toHexString(System.nanoTime());
        String customCode = "tag_c_" + Long.toHexString(System.nanoTime());

        mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentCreateRequest(presetCode, "Preset", "PERSONAL", null, null, null))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.agentType").value("PERSONAL"));

        mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentCreateRequest(customCode, "Custom", "My-Docs_2", null, null, null))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.agentType").value("My-Docs_2"));
    }


    /** 用途口径：新预设可建；筛选新值归组同查旧值存量（GENERAL 含 PERSONAL），传旧值同理。 */
    @Test
    void purposeFilterGroupsLegacyValues() throws Exception {
        String token = tokenFor(500L);
        String suffix = Long.toHexString(System.nanoTime());
        String generalCode = "purpose_g_" + suffix;
        String legacyCode = "purpose_l_" + suffix;
        String customerCode = "purpose_c_" + suffix;

        for (String[] seed : new String[][] {
            {generalCode, "GENERAL"}, {legacyCode, "PERSONAL"}, {customerCode, "CUSTOMER"}
        }) {
            mockMvc.perform(post("/api/admin/agents")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .contentType(APPLICATION_JSON)
                            .content(MAPPER.writeValueAsString(
                                    new AdminAgentCreateRequest(seed[0], "Purpose", seed[1], null, null, null))))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.agentType").value(seed[1]));
        }

        for (String filter : new String[] {"GENERAL", "PERSONAL"}) {
            mockMvc.perform(get("/api/admin/agents").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .param("pageNum", "1")
                            .param("pageSize", "100")
                            .param("agentType", filter))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.records[?(@.agentCode == '%s')]".formatted(generalCode)).exists())
                    .andExpect(jsonPath("$.data.records[?(@.agentCode == '%s')]".formatted(legacyCode)).exists())
                    .andExpect(jsonPath("$.data.records[?(@.agentCode == '%s')]".formatted(customerCode)).doesNotExist());
        }

        mockMvc.perform(get("/api/admin/agents").header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .param("pageNum", "1")
                        .param("pageSize", "100")
                        .param("agentType", "CUSTOMER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[?(@.agentCode == '%s')]".formatted(customerCode)).exists())
                .andExpect(jsonPath("$.data.records[?(@.agentCode == '%s')]".formatted(generalCode)).doesNotExist());
    }

    @Test
    void createForbiddenWithoutCreatePermission() throws Exception {
        // editor 仅有 role/list/detail 等，无 agent:create
        mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(100L))
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentCreateRequest("no_perm_site", "n", "CAKE", null, null))))
                .andExpect(status().isForbidden());
    }

    /** 删站须 agent:delete：仅有 list 的角色对 DELETE 403。 */
    @Test
    void deleteForbiddenWithOnlyListPermission() throws Exception {
        String adminToken = tokenFor(500L);
        long agentId = createAgent(adminToken, "del_list");

        jdbcTemplate.update(
                "INSERT INTO admin_role_permission (admin_role_id, admin_permission_id, deleted, created_at, updated_at, version)"
                        + " VALUES (1, 25, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)");
        String listOnlyToken = tokenFor(100L);

        mockMvc.perform(get("/api/admin/agents/" + agentId).header(HttpHeaders.AUTHORIZATION, "Bearer " + listOnlyToken))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/admin/agents/" + agentId).header(HttpHeaders.AUTHORIZATION, "Bearer " + listOnlyToken))
                .andExpect(status().isForbidden());
    }

    /** 持有 agent:delete 时可软删（与 createForbidden 对称）。 */
    @Test
    void deleteAllowedWithDeletePermission() throws Exception {
        String adminToken = tokenFor(500L);
        long agentId = createAgent(adminToken, "del_ok");

        jdbcTemplate.update(
                "INSERT INTO admin_role_permission (admin_role_id, admin_permission_id, deleted, created_at, updated_at, version)"
                        + " VALUES (1, 25, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0),"
                        + " (1, 29, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)");
        String deleteToken = tokenFor(100L);

        mockMvc.perform(delete("/api/admin/agents/" + agentId).header(HttpHeaders.AUTHORIZATION, "Bearer " + deleteToken))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/admin/agents/" + agentId).header(HttpHeaders.AUTHORIZATION, "Bearer " + deleteToken))
                .andExpect(status().isNotFound());
    }

    @Test
    void detailNotFound() throws Exception {
        mockMvc.perform(get("/api/admin/agents/999999").header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(500L)))
                .andExpect(status().isNotFound());
    }

    @Test
    void listFilterByStatus() throws Exception {
        String token = tokenFor(500L);
        String activeCode = "act_" + Long.toHexString(System.nanoTime());
        String disabledCode = "dis_" + Long.toHexString(System.nanoTime());

        MvcResult created = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentCreateRequest(disabledCode, "Dis", "USED_CAR", null, null, null))))
                .andExpect(status().isOk())
                .andReturn();
        long disabledId =
                MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();

        mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentCreateRequest(activeCode, "Act", "USED_CAR", null, null, null))))
                .andExpect(status().isOk());

        mockMvc.perform(patch("/api/admin/agents/" + disabledId + "/status")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentStatusUpdateRequest("DISABLED", 0))))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .param("status", "DISABLED")
                        .param("agentType", "USED_CAR"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[?(@.agentCode == '%s')]".formatted(disabledCode)).exists())
                .andExpect(jsonPath("$.data.records[?(@.agentCode == '%s')]".formatted(activeCode)).doesNotExist());
    }

    @Test
    void softDeletedAgentCodeCanBeReused() throws Exception {
        String token = tokenFor(500L);
        String agentCode = "reuse_" + Long.toHexString(System.nanoTime());
        MvcResult created = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentCreateRequest(agentCode, "First", "GYOSEISHOSHI", null, null))))
                .andExpect(status().isOk())
                .andReturn();
        long id = MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();

        mockMvc.perform(delete("/api/admin/agents/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentCreateRequest(agentCode, "Second", "GYOSEISHOSHI", null, null))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.agentCode").value(agentCode));
    }

    @Test
    void softDeleteAgentSetsDeletedAt() throws Exception {
        String token = tokenFor(500L);
        String agentCode = "sda_" + Long.toHexString(System.nanoTime());
        MvcResult created = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentCreateRequest(
                                agentCode,
                                "SoftDelAt",
                                "CAR_REPAIR",
                                null,
                                null))))
                .andExpect(status().isOk())
                .andReturn();
        long agentId = MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();

        mockMvc.perform(delete("/api/admin/agents/" + agentId).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());

        Map<String, Object> agent = jdbcTemplate.queryForMap(
                "SELECT deleted, deleted_at FROM agent WHERE id = ?", agentId);
        assertThat(agent.get("deleted")).isEqualTo(true);
        assertThat(agent.get("deleted_at")).isNotNull();
    }

    @Test
    void deleteSiteCascadesToUsersMemoriesAndShares() throws Exception {
        String token = tokenFor(500L);
        long agentId = createAgent(token, "cascade_a");
        long otherAgentId = createAgent(token, "cascade_b");

        // 入口已平台化（#210 UoW-6）：三条入口（含带历史 agent_id 的存量行）删站后都应保留；
        // 级联只动成员/记忆/分享等 agent 自有数据。
        jdbcTemplate.update(
                "INSERT INTO agent_model_entry (id, display_name, model_spec, api_key, agent_id) VALUES (910001, 'scoped', 'openai:x', 'enc:k1', ?)",
                agentId);
        jdbcTemplate.update(
                "INSERT INTO agent_model_entry (id, display_name, model_spec, api_key, agent_id) VALUES (910002, 'global', 'openai:y', 'enc:k2', NULL)");
        jdbcTemplate.update(
                "INSERT INTO agent_model_entry (id, display_name, model_spec, api_key, agent_id) VALUES (910003, 'other', 'openai:z', 'enc:k3', ?)",
                otherAgentId);
        // 成员、长期记忆、会话与分享各一行（本站）；他站成员一行作对照。
        jdbcTemplate.update(
                "INSERT INTO agent_user (id, agent_id, username, status) VALUES (910011, ?, 'member_a', 'ACTIVE')",
                agentId);
        jdbcTemplate.update(
                "INSERT INTO agent_user (id, agent_id, username, status) VALUES (910012, ?, 'member_b', 'ACTIVE')",
                otherAgentId);
        jdbcTemplate.update(
                "INSERT INTO agent_user_memory (id, agent_id, user_id, content) VALUES (910021, ?, 910011, 'likes tea')",
                agentId);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_conversation (id, agent_id, agent_user_id, title) VALUES (910031, ?, 910011, 'chat')",
                agentId);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_conversation_share (id, conversation_id, agent_id, agent_user_id, token, snapshot)"
                        + " VALUES (910041, 910031, ?, 910011, 'tok-cascade', '{}')",
                agentId);

        mockMvc.perform(delete("/api/admin/agents/" + agentId).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());

        assertSoftDeleted("agent_user", 910011L);
        assertSoftDeleted("agent_user_memory", 910021L);
        assertSoftDeleted("agent_ai_conversation_share", 910041L);
        assertStillActive("agent_model_entry", 910001L);
        assertStillActive("agent_model_entry", 910002L);
        assertStillActive("agent_model_entry", 910003L);
        assertStillActive("agent_user", 910012L);
    }

    private long createAgent(String token, String codePrefix) throws Exception {
        String agentCode = codePrefix + "_" + Long.toHexString(System.nanoTime());
        MvcResult created = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentCreateRequest(
                                agentCode, "Cascade", "GYOSEISHOSHI", null, null, null))))
                .andExpect(status().isOk())
                .andReturn();
        return MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();
    }

    private void assertSoftDeleted(String table, long id) {
        Map<String, Object> row = jdbcTemplate.queryForMap(
                "SELECT deleted, deleted_at FROM " + table + " WHERE id = ?", id);
        assertThat(row.get("deleted")).as(table + " id=" + id).isEqualTo(true);
        assertThat(row.get("deleted_at")).as(table + " id=" + id).isNotNull();
    }

    private void assertStillActive(String table, long id) {
        Map<String, Object> row = jdbcTemplate.queryForMap(
                "SELECT deleted FROM " + table + " WHERE id = ?", id);
        assertThat(row.get("deleted")).as(table + " id=" + id).isEqualTo(false);
    }

    @Test
    void kindEndpointDefaultsToSiteAndValidatesEnumAndVersion() throws Exception {
        String token = tokenFor(500L);
        long id = createAgent(token, "kind_ep");

        // 创建缺省 kind=SITE，详情带出 agentKind（#213；详情的 chainPresetId 已随
        // #214 UoW-3 链内置化退役）。
        mockMvc.perform(get("/api/admin/agents/" + id).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.agentKind").value("SITE"));

        mockMvc.perform(put("/api/admin/agents/" + id + "/kind")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentKindUpdateRequest("AI_ONLY", 0))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.agentKind").value("AI_ONLY"))
                .andExpect(jsonPath("$.data.version").value(1));

        // 封闭枚举外的值 → 400。
        mockMvc.perform(put("/api/admin/agents/" + id + "/kind")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentKindUpdateRequest("HYBRID", 1))))
                .andExpect(status().isBadRequest());

        // version 过期 → 409（乐观锁口径同 status 端点）。
        mockMvc.perform(put("/api/admin/agents/" + id + "/kind")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentKindUpdateRequest("SITE", 0))))
                .andExpect(status().isConflict());
    }

    @Test
    void promptConfigEndpointsSaveCopyLoadTemplateAndRejectMissingTemplate() throws Exception {
        String token = tokenFor(500L);
        long id = createAgent(token, "cfg_ep");
        jdbcTemplate.update(
                "INSERT INTO agent_prompt_template (id, name, system_prompt, temperature)"
                        + " VALUES (920001, '模板甲', '模板提示', 0.70)");

        // 整表保存本地副本＋自有技能集。
        mockMvc.perform(put("/api/admin/agents/" + id + "/ai/prompt")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentPromptConfigUpdateRequest(
                                "本地提示", new java.math.BigDecimal("0.50"), java.util.List.of("s1", "s2")))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.systemPrompt").value("本地提示"))
                .andExpect(jsonPath("$.data.defaultSkillIds[0]").value("s1"))
                .andExpect(jsonPath("$.data.defaultSkillIds[1]").value("s2"));

        // 套用模板：prompt 部分被模板内容覆盖并写留痕，自有技能集不动。
        mockMvc.perform(post("/api/admin/agents/" + id + "/ai/prompt/load-template")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentPromptLoadTemplateRequest(920001L))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.systemPrompt").value("模板提示"))
                .andExpect(jsonPath("$.data.promptTemplateId").value(920001))
                .andExpect(jsonPath("$.data.promptTemplateName").value("模板甲"))
                .andExpect(jsonPath("$.data.defaultSkillIds[0]").value("s1"));
        Object traced = jdbcTemplate.queryForObject(
                "SELECT prompt_template_id FROM agent WHERE id = ?", Object.class, id);
        assertThat(((Number) traced).longValue()).isEqualTo(920001L);

        // 模板不存在 → 404（与链模板 requirePreset 同口径）。
        mockMvc.perform(post("/api/admin/agents/" + id + "/ai/prompt/load-template")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentPromptLoadTemplateRequest(920404L))))
                .andExpect(status().isNotFound());

        // 读回与落库一致。
        mockMvc.perform(get("/api/admin/agents/" + id + "/ai/prompt")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.systemPrompt").value("模板提示"));
    }

    @Test
    void listItemsCarryAssociationSummary() throws Exception {
        String token = tokenFor(500L);
        String agentCode = "sum_ep_" + Long.toHexString(System.nanoTime());
        MvcResult created = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(
                                new AdminAgentCreateRequest(agentCode, "Summary", "GYOSEISHOSHI", null, null, null))))
                .andExpect(status().isOk())
                .andReturn();
        long id = MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();

        jdbcTemplate.update("INSERT INTO agent_prompt_template (id, name) VALUES (920012, '模板乙')");
        jdbcTemplate.update(
                "UPDATE agent SET chain_key_entry_ids = '[11, 12]', chain_cli_entry_ids = '[13]',"
                        + " prompt_system_prompt = '本地提示', prompt_template_id = 920012,"
                        + " default_skill_ids = '[\"s1\"]' WHERE id = ?",
                id);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_knowledge_base (id, created_by_agent_id, name) VALUES (920021, ?, '空间一')",
                id);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_knowledge_base (id, created_by_agent_id, name) VALUES (920022, ?, '空间二')",
                id);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_knowledge_base_subscription (base_id, agent_id) VALUES (920021, ?)", id);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_knowledge_base_subscription (base_id, agent_id) VALUES (920022, ?)", id);

        // 关联摘要：kind 缺省 SITE、订阅数＝订阅表行数（2，含创建者行口径）、自有链
        // 两模式成员数（#214 UoW-3）与 Prompt 本地副本摘要（#214 UoW-4：留痕模板名、
        // 已配置标记、自有技能数）解析出。
        mockMvc.perform(get("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .param("agentType", "GYOSEISHOSHI"))
                .andExpect(status().isOk())
                .andExpect(jsonPath(
                                ("$.data.records[?(@.agentCode == '%s' && @.agentKind == 'SITE'"
                                        + " && @.subscriptionCount == 2"
                                        + " && @.chainKeyCount == 2 && @.chainCliCount == 1"
                                        + " && @.promptTemplateId == 920012 && @.promptTemplateName == '模板乙'"
                                        + " && @.promptConfigured == true && @.defaultSkillCount == 1)]")
                                        .formatted(agentCode))
                        .exists());
    }

    @Test
    void emptyListReturnsPageShape() throws Exception {
        mockMvc.perform(get("/api/admin/agents").header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(500L)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records", hasSize(0)))
                .andExpect(jsonPath("$.data.total").value(0));
    }
}
