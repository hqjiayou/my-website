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
 * 单人规模整表 PUT 足够；权限沿用会话列表读码，不新造权限码。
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
            OffsetDateTime lastRunAt) {}

    public record ProbeReplaceRequest(List<ProbeDto> probes) {}

    private final AdminAgentProbeMapper probeMapper;

    public AdminAgentProbeController(AdminAgentProbeMapper probeMapper) {
        this.probeMapper = probeMapper;
    }

    @GetMapping
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-conversation:list')")
    @Operation(summary = "探针集 + 上轮结果")
    public ResponseEntity<HttpMessageBody<List<ProbeDto>>> list(@PathVariable long agentId) {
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
                        e.getLastRunAt()))
                .toList();
        return ResponseEntity.ok(new HttpMessageBody<>(ResponseMessages.SUCCESS, probes));
    }

    @PutMapping
    @Transactional
    @PreAuthorize("@adminPermissionChecker.hasPermission('admin:ai-conversation:list')")
    @Operation(summary = "整表替换探针集（含上轮结果）")
    public ResponseEntity<HttpMessageBody<List<ProbeDto>>> replace(
            @PathVariable long agentId, @RequestBody ProbeReplaceRequest request) {
        if (request == null || request.probes() == null) {
            throw new BusinessException(ErrorCode.BAD_REQUEST);
        }
        for (ProbeDto probe : request.probes()) {
            if (!StringUtils.hasText(probe.question())
                    || !("functional".equals(probe.kind()) || "refusal".equals(probe.kind()))) {
                throw new BusinessException(ErrorCode.BAD_REQUEST);
            }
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
            probeMapper.insert(row);
        }
        return list(agentId);
    }
}
