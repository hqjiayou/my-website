package com.mywebsite.admin.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.admin.dto.AdminAiConversationDtos.AdminAiConversationListQuery;
import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.entity.AdminAiConversationEntity;
import com.mywebsite.admin.entity.AdminAiMessageEntity;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.mapper.AdminAiConversationMapper;
import com.mywebsite.admin.mapper.AdminAiMessageMapper;
import com.mywebsite.admin.service.impl.AdminAiConversationServiceImpl;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;

/** #299 G4-B：Runs 列表補 Agent 名 / 最近一輪狀態 / 耗時 / 模型；無 meta 為未知且不回退更早輪次。 */
class AdminAiConversationServiceImplTest {

    private final AdminAiConversationMapper conversationMapper = mock(AdminAiConversationMapper.class);
    private final AdminAiMessageMapper messageMapper = mock(AdminAiMessageMapper.class);
    private final AdminAgentMapper agentMapper = mock(AdminAgentMapper.class);

    private AdminAiConversationServiceImpl service() {
        return new AdminAiConversationServiceImpl(
                conversationMapper, messageMapper, agentMapper, new ObjectMapper(), 4000, 64000);
    }

    private AdminAiConversationEntity conversation(long id) {
        AdminAiConversationEntity entity = new AdminAiConversationEntity();
        entity.setId(id);
        entity.setAgentId(42L);
        entity.setSource(AdminAiConversationEntity.SOURCE_ADMIN_PREVIEW);
        entity.setTitle("chat " + id);
        entity.setLastMessageAt(OffsetDateTime.now(ZoneOffset.UTC));
        return entity;
    }

    private AdminAiMessageEntity assistant(long id, long conversationId, String agentMeta) {
        AdminAiMessageEntity message = new AdminAiMessageEntity();
        message.setId(id);
        message.setAgentId(42L);
        message.setConversationId(conversationId);
        message.setRole(AdminAiMessageEntity.ROLE_ASSISTANT);
        message.setContent("reply");
        message.setAgentMeta(agentMeta);
        return message;
    }

    @Test
    void listCarriesAgentNameAndLatestRunMetaWithoutFallingBack() {
        AdminAgentEntity agent = new AdminAgentEntity();
        agent.setId(42L);
        agent.setAgentName("Demo Agent");
        when(agentMapper.selectById(42L)).thenReturn(agent);

        Page<AdminAiConversationEntity> page = new Page<>(1, 20);
        page.setRecords(List.of(conversation(101L), conversation(102L)));
        page.setTotal(2);
        when(conversationMapper.selectPage(any(), any())).thenReturn(page);

        // 有界查詢每會話只回最新一輪：101 completed/1200/gpt-test；102 最新輪無 meta（不回退更早輪）。
        when(messageMapper.selectLatestAssistantByConversations(eq(42L), eq(List.of(101L, 102L))))
                .thenReturn(List.of(
                        assistant(
                                12L,
                                101L,
                                "{\"model\":\"gpt-test\",\"trace\":{\"status\":\"completed\",\"durationMs\":1200}}"),
                        assistant(11L, 102L, null)));

        var result = service().listConversations(42L, new AdminAiConversationListQuery(1, 20));

        // 不得再走無界 selectList 拉全部歷史消息。
        verify(messageMapper, never()).selectList(any());
        verify(messageMapper).selectLatestAssistantByConversations(42L, List.of(101L, 102L));

        var first = result.getRecords().get(0);
        assertEquals("Demo Agent", first.agentName());
        assertEquals("completed", first.lastRunStatus());
        assertEquals(1200, first.lastDurationMs());
        assertEquals("gpt-test", first.lastModel());

        var second = result.getRecords().get(1);
        assertEquals("Demo Agent", second.agentName());
        assertNull(second.lastRunStatus());
        assertNull(second.lastDurationMs());
        assertNull(second.lastModel());
    }

    @Test
    void emptyPageDoesNotQueryMessages() {
        AdminAgentEntity agent = new AdminAgentEntity();
        agent.setId(42L);
        agent.setAgentName("Demo Agent");
        when(agentMapper.selectById(42L)).thenReturn(agent);

        Page<AdminAiConversationEntity> page = new Page<>(1, 20);
        page.setRecords(List.of());
        page.setTotal(0);
        when(conversationMapper.selectPage(any(), any())).thenReturn(page);

        var result = service().listConversations(42L, new AdminAiConversationListQuery(1, 20));

        assertEquals(0, result.getRecords().size());
        verify(messageMapper, never()).selectLatestAssistantByConversations(any(Long.class), any());
        verify(messageMapper, never()).selectList(any());
    }
}
