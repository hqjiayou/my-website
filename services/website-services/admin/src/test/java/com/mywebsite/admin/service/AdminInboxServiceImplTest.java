package com.mywebsite.admin.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.dto.AdminInboxDtos.DispositionRequest;
import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.entity.AdminAiMessageEntity;
import com.mywebsite.admin.entity.AdminInboxDispositionEntity;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.mapper.AdminAiConversationMapper;
import com.mywebsite.admin.mapper.AdminAiMessageMapper;
import com.mywebsite.admin.mapper.AdminInboxDispositionMapper;
import com.mywebsite.admin.mapper.AdminIntentAuditMapper;
import com.mywebsite.admin.service.impl.AdminInboxServiceImpl;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DuplicateKeyException;

/** #298 UoW-2：失敗事件標識（lastFailedMessageId）與處置 upsert 並發重試。 */
class AdminInboxServiceImplTest {

    private final AdminAgentMapper agentMapper = mock(AdminAgentMapper.class);
    private final AdminAiConversationMapper conversationMapper = mock(AdminAiConversationMapper.class);
    private final AdminAiMessageMapper messageMapper = mock(AdminAiMessageMapper.class);
    private final AdminInboxDispositionMapper dispositionMapper = mock(AdminInboxDispositionMapper.class);
    private final AdminIntentAuditMapper auditMapper = mock(AdminIntentAuditMapper.class);
    private final AdminAiExperienceLessonService lessonService = mock(AdminAiExperienceLessonService.class);

    private AdminInboxServiceImpl service() {
        return new AdminInboxServiceImpl(
                agentMapper,
                conversationMapper,
                messageMapper,
                dispositionMapper,
                auditMapper,
                lessonService,
                new ObjectMapper());
    }

    private AdminAiMessageEntity failedMessage(long id, OffsetDateTime createdAt) {
        AdminAiMessageEntity message = new AdminAiMessageEntity();
        message.setId(id);
        message.setAgentId(42L);
        message.setConversationId(201L);
        message.setRole("ASSISTANT");
        message.setContent("");
        message.setAgentMeta("{\"trace\":{\"status\":\"error\"}}");
        message.setCreatedAt(createdAt);
        return message;
    }

    @Test
    void attentionCarriesLatestFailedMessageIdPerConversation() {
        AdminAgentEntity agent = new AdminAgentEntity();
        agent.setId(42L);
        agent.setAgentName("Demo Agent");
        agent.setStatus("ACTIVE");
        when(agentMapper.selectList(any())).thenReturn(List.of(agent));
        when(conversationMapper.selectList(any())).thenReturn(List.of());
        OffsetDateTime now = OffsetDateTime.now(ZoneOffset.UTC);
        // 查詢按 createdAt 倒序：最新失敗在前
        when(messageMapper.selectList(any()))
                .thenReturn(List.of(failedMessage(9002L, now), failedMessage(9001L, now.minusHours(1))));
        when(lessonService.listByStatus("PENDING")).thenReturn(List.of());

        var attention = service().attention();

        assertEquals(1, attention.failedRuns().size());
        assertEquals(2, attention.failedRuns().get(0).failedTurns());
        assertEquals(9002L, attention.failedRuns().get(0).lastFailedMessageId());
    }

    @Test
    void upsertDispositionRetriesAsUpdateOnConcurrentInsert() {
        AdminInboxDispositionEntity winner = new AdminInboxDispositionEntity();
        winner.setId(7L);
        winner.setItemKey("failed-run:201:9001");
        when(dispositionMapper.selectOne(any())).thenReturn(null, winner);
        when(dispositionMapper.insert(any(AdminInboxDispositionEntity.class)))
                .thenThrow(new DuplicateKeyException("uq_inbox_disposition_item_key_active"));

        var result = service().upsertDisposition(new DispositionRequest("failed-run:201:9001", null));

        assertEquals("failed-run:201:9001", result.itemKey());
        verify(dispositionMapper).updateById(winner);
    }
}
