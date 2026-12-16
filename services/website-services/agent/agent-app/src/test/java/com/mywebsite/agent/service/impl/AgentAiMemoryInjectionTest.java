package com.mywebsite.agent.service.impl;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mywebsite.agent.client.AgentClient;
import com.mywebsite.agent.client.AgentStreamListener;
import com.mywebsite.agent.dto.AgentChatRequest;
import com.mywebsite.agent.dto.AgentChatResponse;
import com.mywebsite.agent.dto.AgentRunMeta;
import com.mywebsite.agent.properties.AgentProperties;
import com.mywebsite.common.security.AuthContext;
import com.mywebsite.common.security.AuthenticatedUser;
import com.mywebsite.common.security.SubjectCodes;
import com.mywebsite.common.security.TokenAudience;
import com.mywebsite.infra.crypto.ModelEntryCipher;
import com.mywebsite.infra.service.LocalizedMessageService;
import com.mywebsite.agent.dto.AgentAiChatRequestDto;
import com.mywebsite.agent.entity.AgentAiConversationEntity;
import com.mywebsite.agent.entity.AgentAiModelEntryEntity;
import com.mywebsite.agent.mapper.AgentAiKnowledgeDocumentMapper;
import com.mywebsite.agent.mapper.AgentAiModelEntryMapper;
import com.mywebsite.agent.service.AgentAiConversationService;
import com.mywebsite.agent.service.AgentAiConversationService.ChatPreparation;
import com.mywebsite.agent.service.AgentAiRateLimitService;
import com.mywebsite.agent.service.AgentEmbeddingClassService;
import com.mywebsite.agent.service.AgentExperienceLessonService;
import com.mywebsite.agent.service.AgentMcpSelectionService;
import com.mywebsite.agent.service.AgentUsageService;
import com.mywebsite.agent.service.AgentUserMemoryService;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** 站点对话把最近 20 条记忆注入请求，并在 chat / stream 成功后落库抽取结果。 */
@ExtendWith(MockitoExtension.class)
class AgentAiMemoryInjectionTest {

    @Mock
    private AgentClient agentClient;

    @Mock
    private AgentProperties agentProperties;

    @Mock
    private ModelEntryCipher modelEntryCipher;

    @Mock
    private AgentAiRateLimitService rateLimitService;

    @Mock
    private AgentAiConversationService conversationService;

    @Mock
    private AgentUserMemoryService memoryService;

    @Mock
    private AgentAiModelEntryMapper modelEntryMapper;

    @Mock
    private AgentAiKnowledgeDocumentMapper knowledgeDocumentMapper;

    @Mock
    private LocalizedMessageService localizedMessageService;

    @Mock
    private ExecutorService agentAiStreamExecutor;

    @Mock
    private com.mywebsite.agent.mapper.AgentMapper agentMapper;

    @Mock
    private com.mywebsite.agent.service.AgentLiveRuntimeBundleService liveBundleService;

    private AgentAiServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new AgentAiServiceImpl(
                agentClient,
                agentProperties,
                modelEntryCipher,
                rateLimitService,
                conversationService,
                memoryService,
                modelEntryMapper,
                knowledgeDocumentMapper,
                localizedMessageService,
                agentAiStreamExecutor,
                new ObjectMapper(),
                org.mockito.Mockito.mock(AgentUsageService.class),
                org.mockito.Mockito.mock(AgentEmbeddingClassService.class),
                org.mockito.Mockito.mock(AgentExperienceLessonService.class),
                org.mockito.Mockito.mock(AgentMcpSelectionService.class),
                agentMapper,
                org.mockito.Mockito.mock(KnowledgeSpaceResolver.class),
                liveBundleService);
    }

    @AfterEach
    void tearDown() {
        AuthContext.clear();
    }

    @Test
    void chatInjectsTwentyMemoriesAndStoresExtractedAfterTheReply() {
        String subject = SubjectCodes.formatAgentUserSubject(200L);
        AuthContext.set(new AuthenticatedUser(TokenAudience.AGENT, subject, "u", 10L, Set.of()));
        when(rateLimitService.tryAcquire(10L, subject)).thenReturn(true);
        when(localizedMessageService.currentLanguageTag()).thenReturn("zh-Hant-TW");
        // 片段回退在无可达空间时短路不查文档（Issue #209 UoW-4），本 stub 只在有空间的用例才被消费。
        lenient().when(knowledgeDocumentMapper.selectList(any())).thenReturn(List.of());
        AgentAiConversationEntity conversation = conversation(77L);
        when(conversationService.prepare(10L, 200L, null))
                .thenReturn(new ChatPreparation(conversation, List.of(), null, List.of(), null));
        List<String> memories = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            memories.add("m" + i);
        }
        when(memoryService.recentContents(10L, 200L)).thenReturn(memories);
        when(agentClient.chat(any()))
                .thenReturn(new AgentChatResponse(
                        "reply",
                        "77",
                        "LIVE",
                        List.of(),
                        AgentRunMeta.EMPTY,
                        List.of(),
                        List.of("  likes   tea  ")));
        // 模式必填且该模式要有可用入口（Issue #145）：给一条 KEY 默认入口
        AgentAiModelEntryEntity entry = new AgentAiModelEntryEntity();
        entry.setId(3L);
        entry.setAgentId(10L);
        entry.setModelSpec("google:test-model");
        entry.setApiKey("enc:key-3");
        entry.setEnabled(true);
        entry.setDefaultEntry(true);
        entry.setMode("KEY");
        // 自有链口径（Issue #214 UoW-3）：agent 10 的 KEY 自有链只含该入口
        com.mywebsite.agent.entity.AgentEntity agent = new com.mywebsite.agent.entity.AgentEntity();
        agent.setId(10L);
        agent.setChainKeyEntryIds("[3]");
        when(agentMapper.selectById(10L)).thenReturn(agent);
        when(modelEntryMapper.selectBatchIds(any())).thenReturn(List.of(entry));
        when(modelEntryCipher.decrypt("enc:key-3")).thenReturn("key-3");

        service.chat(10L, new AgentAiChatRequestDto("hello", null, null, null, "KEY"));

        ArgumentCaptor<AgentChatRequest> captor = ArgumentCaptor.forClass(AgentChatRequest.class);
        verify(agentClient).chat(captor.capture());
        assertThat(captor.getValue().memories()).containsExactlyElementsOf(memories);
        assertThat(captor.getValue().memoryEnabled()).isTrue();
        InOrder order = inOrder(conversationService, memoryService);
        order.verify(conversationService)
                .recordExchange(any(), any(), any(), any(), any(), any(), any(), any(), any());
        order.verify(memoryService)
                .storeExtracted(10L, 200L, 77L, List.of("  likes   tea  "));
    }

    @Test
    void readOnlyMemoryModeInjectsButNeverExtractsOrStores() {
        AgentChatRequest sent = chatWithMemoryMode("READ_ONLY");
        assertThat(sent.memories()).containsExactly("m0");
        assertThat(sent.memoryEnabled()).isFalse();
        verify(memoryService, org.mockito.Mockito.never()).storeExtracted(any(Long.class), any(Long.class), any(), any());
    }

    @Test
    void offMemoryModeNeitherInjectsNorExtracts() {
        AgentChatRequest sent = chatWithMemoryMode("OFF");
        assertThat(sent.memories()).isNull();
        assertThat(sent.memoryEnabled()).isFalse();
        verify(memoryService, org.mockito.Mockito.never()).recentContents(any(Long.class), any(Long.class));
        verify(memoryService, org.mockito.Mockito.never()).storeExtracted(any(Long.class), any(Long.class), any(), any());
    }

    @Test
    void liveSnapshotMemoryModeWinsOverWorkingCopy() {
        // V4 BE-2c：有 live 修订时按 live 快照的 memoryMode（OFF），即使工作副本已改回 ON
        when(liveBundleService.findLiveBundle(10L)).thenReturn(java.util.Optional.of(new com.mywebsite.agent.dto.AgentRuntimeBundle(
                null, null, null, List.of(), List.of(3L), List.of(), null, List.of(), "OFF")));
        AgentChatRequest sent = chatWithMemoryMode("ON");
        assertThat(sent.memories()).isNull();
        assertThat(sent.memoryEnabled()).isFalse();
        verify(memoryService, org.mockito.Mockito.never()).storeExtracted(any(Long.class), any(Long.class), any(), any());
    }

    /** V4 BE-2a：按 agent.memory_mode 决定注入 / 抽取；执行层即使回报了抽取结果，非 ON 也不落库。 */
    private AgentChatRequest chatWithMemoryMode(String memoryMode) {
        String subject = SubjectCodes.formatAgentUserSubject(200L);
        AuthContext.set(new AuthenticatedUser(TokenAudience.AGENT, subject, "u", 10L, Set.of()));
        when(rateLimitService.tryAcquire(10L, subject)).thenReturn(true);
        lenient().when(localizedMessageService.currentLanguageTag()).thenReturn("zh-CN");
        lenient().when(knowledgeDocumentMapper.selectList(any())).thenReturn(List.of());
        when(conversationService.prepare(10L, 200L, null))
                .thenReturn(new ChatPreparation(conversation(77L), List.of(), null, List.of(), null));
        lenient().when(memoryService.recentContents(10L, 200L)).thenReturn(List.of("m0"));
        when(agentClient.chat(any()))
                .thenReturn(new AgentChatResponse(
                        "reply", "77", "LIVE", List.of(), AgentRunMeta.EMPTY, List.of(), List.of("should not store")));
        AgentAiModelEntryEntity entry = new AgentAiModelEntryEntity();
        entry.setId(3L);
        entry.setAgentId(10L);
        entry.setModelSpec("google:test-model");
        entry.setApiKey("enc:key-3");
        entry.setEnabled(true);
        entry.setDefaultEntry(true);
        entry.setMode("KEY");
        com.mywebsite.agent.entity.AgentEntity agent = new com.mywebsite.agent.entity.AgentEntity();
        agent.setId(10L);
        agent.setChainKeyEntryIds("[3]");
        agent.setMemoryMode(memoryMode);
        // 有 live 修订时链与记忆策略都读 live 快照，不再查 agent 行
        lenient().when(agentMapper.selectById(10L)).thenReturn(agent);
        when(modelEntryMapper.selectBatchIds(any())).thenReturn(List.of(entry));
        when(modelEntryCipher.decrypt("enc:key-3")).thenReturn("key-3");

        service.chat(10L, new AgentAiChatRequestDto("hello", null, null, null, "KEY"));

        ArgumentCaptor<AgentChatRequest> captor = ArgumentCaptor.forClass(AgentChatRequest.class);
        verify(agentClient).chat(captor.capture());
        return captor.getValue();
    }

    @Test
    void streamDoneStoresExtractedMemoriesWithTheReply() {
        AgentAiConversationEntity conversation = conversation(77L);
        ChatPreparation preparation = new ChatPreparation(conversation, List.of(), null, List.of(), null);
        doAnswer(invocation -> {
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent(
                            "DONE",
                            "{\"reply\":\"hi\",\"providerStatus\":\"LIVE\",\"extractedMemories\":[\"likes tea\"]}");
                    return null;
                })
                .when(agentClient)
                .chatStream(any(), any());

        service.forwardStream(
                10L,
                200L,
                preparation,
                "hello",
                List.of(),
                new AgentChatRequest("10", "hello"),
                "KEY",
                org.mockito.Mockito.mock(SseEmitter.class),
                List.of());

        verify(memoryService).storeExtracted(10L, 200L, 77L, List.of("likes tea"));
    }

    private static AgentAiConversationEntity conversation(long id) {
        AgentAiConversationEntity entity = new AgentAiConversationEntity();
        entity.setId(id);
        entity.setAgentId(10L);
        entity.setAgentUserId(200L);
        return entity;
    }
}
