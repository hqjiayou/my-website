package com.mywebsite.admin.controller;

import static org.hamcrest.Matchers.hasSize;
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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/**
 * #298 UoW-1（§9-4）：探针端点写权限改 admin:agent:update、空集可传播、
 * 整表替换 baseSyncToken 前置校验（过期 409 不覆盖）。
 */
@AutoConfigureMockMvc
@Sql(
        scripts = {"/rbac/rbac-h2-schema.sql", "/rbac/rbac-h2-data.sql"},
        executionPhase = Sql.ExecutionPhase.BEFORE_TEST_METHOD)
class AdminAgentProbeMvcTest extends AbstractAdminSpringBootTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    /** 只读用户：仅 admin:ai-conversation:list（权限 id 61），无 admin:agent:update（28）。 */
    private static final long READONLY_USER_ID = 600L;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @BeforeEach
    void seedReadonlyUser() {
        // @Sql 每方法重建 RBAC/agent 表，agent id 可能被重用；清探針行防跨測試串擾。
        jdbcTemplate.update("DELETE FROM agent_probe");
        jdbcTemplate.update("DELETE FROM admin_user_role WHERE admin_user_id = ?", READONLY_USER_ID);
        jdbcTemplate.update("DELETE FROM admin_role_permission WHERE admin_role_id = 90");
        jdbcTemplate.update("DELETE FROM admin_role WHERE id = 90");
        jdbcTemplate.update("DELETE FROM admin_user WHERE id = ?", READONLY_USER_ID);
        jdbcTemplate.update(
                "INSERT INTO admin_user (id, username, display_name, status, deleted, created_at, updated_at, version)"
                        + " VALUES (?, 'probe_readonly', 'Probe Readonly', 'ACTIVE', FALSE,"
                        + " CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)",
                READONLY_USER_ID);
        jdbcTemplate.update(
                "INSERT INTO admin_role (id, role_code, role_name, status, deleted, created_at, updated_at, version)"
                        + " VALUES (90, 'probe_readonly', 'Probe Readonly', 'ACTIVE', FALSE,"
                        + " CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)");
        jdbcTemplate.update(
                "INSERT INTO admin_user_role (admin_user_id, admin_role_id, deleted, created_at, updated_at, version)"
                        + " VALUES (?, 90, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)",
                READONLY_USER_ID);
        jdbcTemplate.update(
                "INSERT INTO admin_role_permission (admin_role_id, admin_permission_id, deleted,"
                        + " created_at, updated_at, version)"
                        + " VALUES (90, 61, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)");
    }

    private String tokenFor(long userId) throws Exception {
        RSAKey pk = AdminTestJwtSigner.loadRsaFromClasspathPrivatePem("jwt/test-private.pem");
        return AdminTestJwtSigner.signAdminAccess(pk, "test-issuer", "ADMIN", userId);
    }

    private long createAgent(String token) throws Exception {
        String agentCode = "probe" + Long.toHexString(System.nanoTime());
        MvcResult result = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(new AdminAgentCreateRequest(
                                agentCode, "Probe Agent", "CAR_REPAIR", null, null, null))))
                .andExpect(status().isOk())
                .andReturn();
        return MAPPER.readTree(result.getResponse().getContentAsString()).path("data").path("id").asLong();
    }

    private String probesBody(long baseSyncToken, String... questions) {
        StringBuilder sb = new StringBuilder("{\"baseSyncToken\":").append(baseSyncToken).append(",\"probes\":[");
        for (int i = 0; i < questions.length; i++) {
            if (i > 0) {
                sb.append(',');
            }
            sb.append("{\"question\":\"").append(questions[i]).append("\",\"kind\":\"functional\"}");
        }
        return sb.append("]}").toString();
    }

    private long syncTokenOf(String responseBody) throws Exception {
        return MAPPER.readTree(responseBody).path("data").path("syncToken").asLong();
    }

    @Test
    void readonlyUserCanReadButCannotReplaceProbes() throws Exception {
        String admin = tokenFor(500L);
        String readonly = tokenFor(READONLY_USER_ID);
        long agentId = createAgent(admin);

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + readonly))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.initialized").value(false))
                .andExpect(jsonPath("$.data.probes", hasSize(0)));

        mockMvc.perform(put("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + readonly)
                        .contentType(APPLICATION_JSON)
                        .content(probesBody(0, "q1")))
                .andExpect(status().isForbidden());

        // 被拒写入没有落库。
        mockMvc.perform(get("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.initialized").value(false));
    }

    @Test
    void emptySetRoundTripsAsInitializedEmpty() throws Exception {
        String admin = tokenFor(500L);
        long agentId = createAgent(admin);

        MvcResult replaced = mockMvc.perform(put("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin)
                        .contentType(APPLICATION_JSON)
                        .content(probesBody(0, "q1", "q2")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.initialized").value(true))
                .andExpect(jsonPath("$.data.probes", hasSize(2)))
                .andReturn();
        long token = syncTokenOf(replaced.getResponse().getContentAsString());

        MvcResult cleared = mockMvc.perform(put("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin)
                        .contentType(APPLICATION_JSON)
                        .content(probesBody(token)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.initialized").value(true))
                .andExpect(jsonPath("$.data.probes", hasSize(0)))
                .andReturn();
        long clearedToken = syncTokenOf(cleared.getResponse().getContentAsString());
        org.assertj.core.api.Assertions.assertThat(clearedToken).isGreaterThan(token);

        // 刷新（重新 GET）仍为空且 initialized，不复活默认集。
        mockMvc.perform(get("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.initialized").value(true))
                .andExpect(jsonPath("$.data.probes", hasSize(0)))
                .andExpect(jsonPath("$.data.syncToken").value(clearedToken));
    }

    @Test
    void staleBaseSyncTokenConflictsWithoutOverwriting() throws Exception {
        String admin = tokenFor(500L);
        long agentId = createAgent(admin);

        MvcResult first = mockMvc.perform(put("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin)
                        .contentType(APPLICATION_JSON)
                        .content(probesBody(0, "first")))
                .andExpect(status().isOk())
                .andReturn();
        long token = syncTokenOf(first.getResponse().getContentAsString());

        // 另一端已写入（token 前进）后，旧 token 的整表替换被 409 拒绝。
        mockMvc.perform(put("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin)
                        .contentType(APPLICATION_JSON)
                        .content(probesBody(token, "second")))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin)
                        .contentType(APPLICATION_JSON)
                        .content(probesBody(token, "stale-overwrite")))
                .andExpect(status().isConflict());

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.probes", hasSize(1)))
                .andExpect(jsonPath("$.data.probes[0].question").value("second"));
    }

    @Test
    void fingerprintRoundTripsAndLegacyNullStaysNull() throws Exception {
        String admin = tokenFor(500L);
        long agentId = createAgent(admin);

        // 帶指紋寫入 → GET 原樣返回（跨端 stale 判定依據，V87）。
        String withFingerprint = "{\"baseSyncToken\":0,\"probes\":[{\"question\":\"q1\","
                + "\"kind\":\"functional\",\"lastStatus\":\"pass\",\"lastAnswer\":\"a\","
                + "\"fingerprint\":\"fp-canonical-v2\"}]}";
        MvcResult replaced = mockMvc.perform(put("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin)
                        .contentType(APPLICATION_JSON)
                        .content(withFingerprint))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.probes[0].fingerprint").value("fp-canonical-v2"))
                .andReturn();
        long token = syncTokenOf(replaced.getResponse().getContentAsString());

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.probes[0].fingerprint").value("fp-canonical-v2"));

        // 舊數據形態（無指紋欄）寫入 → fingerprint 為 null，前端判未知不保留 pass。
        mockMvc.perform(put("/api/admin/agents/" + agentId + "/probes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + admin)
                        .contentType(APPLICATION_JSON)
                        .content(probesBody(token, "legacy")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.probes[0].fingerprint").value(org.hamcrest.Matchers.nullValue()));
    }
}
