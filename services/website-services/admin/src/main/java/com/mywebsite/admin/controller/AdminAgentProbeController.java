package com.mywebsite.admin.controller;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mywebsite.admin.entity.AdminAgentProbeEntity;
import com.mywebsite.admin.mapper.AdminAgentProbeMapper;
import com.mywebsite.common.api.HttpMessageBody;
import com.mywebsite.common.api.ResponseMessages;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * V6 探针台后端化（G10）：探针集整表替换 + 上轮结果落库。
 *
 * <p>#298 UoW-1（§9-4）：读沿用会话列表读码，写改既有 {@code admin:agent:update}
 * （不新造码）；整表替换带 {@code baseSyncToken} 前置校验，过期返回 409，
 * 不静默后写覆盖先写。syncToken = 该 Agent 探针行（含逻辑删除行）的最大 id：
 * 每次替换都会逻辑删除旧行并插入新行，token 必然前进；从未初始化 token=0、
 * initialized=false，已清空则 initialized=true 且 probes 为空——空集可跨端传播，
 * 不靠新 Flyway 字段区分。
 */
@RestController
@RequestMapping("/api/admin/agents/{agentId}/probes")
@Tag(name = "Admin · Agent Probes")
@SecurityRequirement(name = "adminBearer")
public class AdminAgentProbeController {

    public record ProbeDto(
            Long id,
            String question,
            String kind,
            String expectContains,
            String lastStatus,
            String lastAnswer,
            OffsetDateTime lastRunAt,
            String fingerprint) {}

    /** probes + 是否曾初始化（区分从未设置与已清空）+ 并发前置 token。 */
    public record ProbeSetDto(List<ProbeDto> probes, boolean initialized, long syncToken) {}

    public record ProbeReplaceRequest(List<ProbeDto> probes, Long baseSyncToken) {}

    private final AdminAgentProbeMapper probeMapper;

    public AdminAgentProbeController(AdminAgentProbeMapper probeMapper) {
        this.probeMapper = probeMapper;
    }

    @GetMapping
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-conversation:list')")
    @Operation(summary = "探针集 + 上轮结果")
    public ResponseEntity<HttpMessageBody<ProbeSetDto>> list(@PathVariable long agentId) {
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, currentSet(agentId)));
    }

    @PutMapping
    @Transactional
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:agent:update')")
    @Operation(summary = "整表替换探针集（含上轮结果，带 baseSyncToken 前置校验）")
    public ResponseEntity<HttpMessageBody<ProbeSetDto>> replace(
            @PathVariable long agentId, @RequestBody ProbeReplaceRequest request) {
        if (request == null || request.probes() == null || request.baseSyncToken() == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
        for (ProbeDto probe : request.probes()) {
            if (!StringUtils.hasText(probe.question())
                    || !("functional".equals(probe.kind()) || "refusal".equals(probe.kind()))) {
                throw new BusinessException(ErrorCode.BAD_REQUEST);
            }
        }
        // 锁 Agent 行串行化同 Agent 的整表替换，token 校验与写入在同一临界区内。
        if (probeMapper.lockAgentRow(agentId) == null) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
        }
        long currentToken = probeMapper.maxProbeRowId(agentId);
        if (request.baseSyncToken() != currentToken) {
            throw new BusinessException(ErrorCode.CONFLICT);
        }
        probeMapper.delete(new LambdaQueryWrapper<AdminAgentProbeEntity>()
                .eq(AdminAgentProbeEntity::getAgentId, agentId));
        int order = 0;
        for (ProbeDto probe : request.probes()) {
            AdminAgentProbeEntity row = new AdminAgentProbeEntity();
            row.setAgentId(agentId);
            row.setQuestion(probe.question());
            row.setKind(probe.kind());
            row.setExpectContains(probe.expectContains());
            row.setSortOrder(order++);
            row.setLastStatus(probe.lastStatus());
            row.setLastAnswer(probe.lastAnswer());
            row.setLastRunAt(probe.lastRunAt() != null ? probe.lastRunAt() : OffsetDateTime.now(ZoneOffset.UTC));
            row.setFingerprint(probe.fingerprint());
            probeMapper.insert(row);
        }
        if (request.probes().isEmpty()) {
            // 空集也须让 token 前进，否则并发方拿旧 token 能覆盖这次清空。
            probeMapper.insertTombstone(agentId);
        }
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, currentSet(agentId)));
    }

    private ProbeSetDto currentSet(long agentId) {
        List<ProbeDto> probes = probeMapper
                .selectList(new LambdaQueryWrapper<AdminAgentProbeEntity>()
                        .eq(AdminAgentProbeEntity::getAgentId, agentId)
                        .orderByAsc(AdminAgentProbeEntity::getSortOrder)
                        .orderByAsc(AdminAgentProbeEntity::getId))
                .stream()
                .map(e -> new ProbeDto(
                        e.getId(),
                        e.getQuestion(),
                        e.getKind(),
                        e.getExpectContains(),
                        e.getLastStatus(),
                        e.getLastAnswer(),
                        e.getLastRunAt(),
                        e.getFingerprint()))
                .toList();
        long token = probeMapper.maxProbeRowId(agentId);
        return new ProbeSetDto(probes, token > 0, token);
    }
}
