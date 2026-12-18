package com.mywebsite.admin.controller;

import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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

/**
 * #299 批三 C（§9-7）：聚合按讀碼過濾、處置/審計寫入需 admin:agent:update，
 * 只讀用戶（agent:list + ai-conversation:list）寫入被拒且不落庫。
 */
@AutoConfigureMockMvc
@Sql(
        scripts = {"/rbac/rbac-h2-schema.sql", "/rbac/rbac-h2-data.sql"},
        executionPhase = Sql.ExecutionPhase.BEFORE_TEST_METHOD)
class AdminInboxControllerMvcTest extends AbstractAdminSpringBootTest {

    private static final long READONLY_USER_ID = 610L;
    private static final long NO_PERM_USER_ID = 611L;
    private static final long WRITER_USER_ID = 612L;

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @BeforeEach
    void seedUsers() {
        seedUser(READONLY_USER_ID, 91, "inbox_readonly", 25, 61);
        seedUser(NO_PERM_USER_ID, 92, "inbox_noperm");
        // agent:list(25) + agent:update(28)
        seedUser(WRITER_USER_ID, 93, "inbox_writer", 25, 28);
    }

    private void seedUser(long userId, long roleId, String code, long... permissionIds) {
        jdbcTemplate.update("DELETE FROM admin_user_role WHERE admin_user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM admin_role_permission WHERE admin_role_id = ?", roleId);
        jdbcTemplate.update("DELETE FROM admin_role WHERE id = ?", roleId);
        jdbcTemplate.update("DELETE FROM admin_user WHERE id = ?", userId);
        jdbcTemplate.update(
                "INSERT INTO admin_user (id, username, display_name, status, deleted, created_at, updated_at, version)"
                        + " VALUES (?, ?, ?, 'ACTIVE', FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)",
                userId, code, code);
        jdbcTemplate.update(
                "INSERT INTO admin_role (id, role_code, role_name, status, deleted, created_at, updated_at, version)"
                        + " VALUES (?, ?, ?, 'ACTIVE', FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)",
                roleId, code, code);
        jdbcTemplate.update(
                "INSERT INTO admin_user_role (admin_user_id, admin_role_id, deleted, created_at, updated_at, version)"
                        + " VALUES (?, ?, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)",
                userId, roleId);
        for (long permissionId : permissionIds) {
            jdbcTemplate.update(
                    "INSERT INTO admin_role_permission (admin_role_id, admin_permission_id, deleted,"
                            + " created_at, updated_at, version)"
                            + " VALUES (?, ?, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)",
                    roleId, permissionId);
        }
    }

    private String tokenFor(long userId) throws Exception {
        RSAKey pk = AdminTestJwtSigner.loadRsaFromClasspathPrivatePem("jwt/test-private.pem");
        return AdminTestJwtSigner.signAdminAccess(pk, "test-issuer", "ADMIN", userId);
    }

    @Test
    void readonlyUserCannotWriteDispositionOrAudit() throws Exception {
        String readonly = tokenFor(READONLY_USER_ID);

        mockMvc.perform(get("/api/admin/inbox/attention")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + readonly))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.facts").isArray())
                .andExpect(jsonPath("$.data.failedRuns").isArray());

        mockMvc.perform(post("/api/admin/inbox/dispositions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + readonly)
                        .contentType(APPLICATION_JSON)
                        .content("{\"itemKey\":\"failed-run:201:9001\",\"dismissedUntil\":null}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/admin/inbox/dispositions?itemKey=failed-run:201:9001")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + readonly))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/admin/inbox/audit")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + readonly)
                        .contentType(APPLICATION_JSON)
                        .content("{\"action\":\"publish\",\"detail\":\"forged\"}"))
                .andExpect(status().isForbidden());

        // 被拒寫入沒有落庫：處置列表仍空（讀處置需 agent:list，只讀用戶有）。
        mockMvc.perform(get("/api/admin/inbox/dispositions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + readonly))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data").isEmpty());
    }

    @Test
    void auditActorComesFromLoginNotForgedClientFields() throws Exception {
        String writer = tokenFor(WRITER_USER_ID);
        jdbcTemplate.update("DELETE FROM intent_audit");

        mockMvc.perform(post("/api/admin/inbox/audit")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + writer)
                        .contentType(APPLICATION_JSON)
                        .content("{\"action\":\"publish\",\"detail\":\"client summary\","
                                + "\"actorUserId\":999,\"actorUsername\":\"forged\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.actorUserId").value(WRITER_USER_ID))
                .andExpect(jsonPath("$.data.actorUsername").value("inbox_writer"))
                .andExpect(jsonPath("$.data.contentSource").value("CLIENT_REPORTED"));

        Long actorId = jdbcTemplate.queryForObject(
                "SELECT actor_user_id FROM intent_audit ORDER BY id DESC LIMIT 1", Long.class);
        String actorName = jdbcTemplate.queryForObject(
                "SELECT actor_username FROM intent_audit ORDER BY id DESC LIMIT 1", String.class);
        org.junit.jupiter.api.Assertions.assertEquals(WRITER_USER_ID, actorId);
        org.junit.jupiter.api.Assertions.assertEquals("inbox_writer", actorName);
    }

    @Test
    void userWithoutAnyInboxReadPermissionCannotAggregate() throws Exception {
        String noPerm = tokenFor(NO_PERM_USER_ID);
        mockMvc.perform(get("/api/admin/inbox/attention")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + noPerm))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/inbox/dispositions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + noPerm))
                .andExpect(status().isForbidden());
    }
}
