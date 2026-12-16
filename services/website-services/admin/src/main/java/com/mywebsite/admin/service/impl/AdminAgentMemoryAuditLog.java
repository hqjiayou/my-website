package com.mywebsite.admin.service.impl;

import com.mywebsite.admin.dto.AdminAgentMemoryDtos.AdminAgentMemoryAuditEntryDto;
import com.mywebsite.infra.context.CurrentUserIdSupplier;
import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 管理端记忆审计（V4 BE-2d）：append-only 写 {@code agent_memory_audit_log}。
 * 只记动作、Agent、操作人与简短说明，不记记忆正文与终端用户标识。
 */
@Component
public class AdminAgentMemoryAuditLog {

    public static final String VIEW_SUMMARY = "VIEW_SUMMARY";
    public static final String UPDATE_POLICY = "UPDATE_POLICY";
    public static final String RETENTION_PURGE = "RETENTION_PURGE";

    static final int MAX_LIMIT = 200;

    private final JdbcTemplate jdbcTemplate;
    private final ObjectProvider<CurrentUserIdSupplier> currentUser;

    public AdminAgentMemoryAuditLog(JdbcTemplate jdbcTemplate, ObjectProvider<CurrentUserIdSupplier> currentUser) {
        this.jdbcTemplate = jdbcTemplate;
        this.currentUser = currentUser;
    }

    /** 当前请求的管理员操作；取不到操作人时记 NULL，不阻断业务。 */
    public void recordByCurrentAdmin(long agentId, String action, String detail) {
        CurrentUserIdSupplier supplier = currentUser.getIfAvailable();
        Long adminUserId = null;
        if (supplier != null) {
            try {
                adminUserId = supplier.currentUserId();
            } catch (RuntimeException ignored) {
                adminUserId = null;
            }
        }
        record(agentId, action, detail, adminUserId);
    }

    public void record(long agentId, String action, String detail, Long adminUserId) {
        jdbcTemplate.update(
                "INSERT INTO agent_memory_audit_log (agent_id, action, detail, admin_user_id, created_at)"
                        + " VALUES (?, ?, ?, ?, ?)",
                agentId,
                action,
                detail == null ? null : (detail.length() > 255 ? detail.substring(0, 255) : detail),
                adminUserId,
                Timestamp.from(OffsetDateTime.now(ZoneOffset.UTC).toInstant()));
    }

    /** 最近的审计条目（新→旧），limit 收在 1..200。 */
    public List<AdminAgentMemoryAuditEntryDto> recent(long agentId, int limit) {
        int bounded = Math.max(1, Math.min(MAX_LIMIT, limit));
        return jdbcTemplate.query(
                "SELECT id, action, detail, admin_user_id, created_at FROM agent_memory_audit_log"
                        + " WHERE agent_id = ? ORDER BY id DESC LIMIT ?",
                (rs, rowNum) -> {
                    Timestamp created = rs.getTimestamp("created_at");
                    Object adminId = rs.getObject("admin_user_id");
                    return new AdminAgentMemoryAuditEntryDto(
                            rs.getLong("id"),
                            rs.getString("action"),
                            rs.getString("detail"),
                            adminId instanceof Number number ? number.longValue() : null,
                            created == null ? null : created.toInstant().atOffset(ZoneOffset.UTC));
                },
                agentId,
                bounded);
    }
}
