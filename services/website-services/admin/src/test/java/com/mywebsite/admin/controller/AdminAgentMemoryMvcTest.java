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
