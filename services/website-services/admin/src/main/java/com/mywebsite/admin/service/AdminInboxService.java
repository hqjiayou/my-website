package com.mywebsite.admin.service;

import com.mywebsite.admin.dto.AdminInboxDtos.AuditDto;
import com.mywebsite.admin.dto.AdminInboxDtos.AuditRequest;
import com.mywebsite.admin.dto.AdminInboxDtos.DispositionDto;
import com.mywebsite.admin.dto.AdminInboxDtos.DispositionRequest;
import com.mywebsite.admin.dto.AdminInboxDtos.DurationStatsDto;
import com.mywebsite.admin.dto.AdminInboxDtos.InboxAttentionDto;
import java.util.List;

/** V6 值班台：收件箱聚合（G1/G4）、处置持久化（G3）、意图审计（G5）。 */
public interface AdminInboxService {

    InboxAttentionDto attention();

    List<DispositionDto> listDispositions();

    DispositionDto upsertDisposition(DispositionRequest request);

    void deleteDisposition(String itemKey);

    AuditDto recordAudit(AuditRequest request);

    List<AuditDto> listAudit(int limit);

    DurationStatsDto durationStats(int days);
}
