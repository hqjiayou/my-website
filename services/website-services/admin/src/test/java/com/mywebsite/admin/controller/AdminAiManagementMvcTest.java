package com.mywebsite.admin.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.asyncDispatch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mywebsite.admin.entity.AdminAiConversationEntity;
import com.mywebsite.admin.entity.AdminAiMessageEntity;
import com.mywebsite.admin.entity.AdminAiModelChannelEntity;
import com.mywebsite.admin.entity.AdminAiModelEntryEntity;
import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.entity.AdminAiPromptProfileEntity;
import com.mywebsite.admin.entity.AdminAiPromptTemplateEntity;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.mapper.AdminAiConversationMapper;
import com.mywebsite.admin.mapper.AdminAiKnowledgeDocumentMapper;
import com.mywebsite.admin.mapper.AdminAiMessageMapper;
import com.mywebsite.admin.mapper.AdminAiModelChannelMapper;
import com.mywebsite.admin.mapper.AdminAiModelEntryMapper;
import com.mywebsite.admin.mapper.AdminAiPromptProfileMapper;
import com.mywebsite.admin.mapper.AdminAiPromptTemplateMapper;
import com.mywebsite.admin.testsupport.AbstractAdminSpringBootTest;
import com.mywebsite.admin.testsupport.AdminTestJwtSigner;
import com.mywebsite.agent.client.AgentClient;
import com.mywebsite.agent.client.AgentStreamListener;
import com.mywebsite.agent.dto.AgentChatRequest;
import com.mywebsite.agent.dto.AgentExperienceLessonItem;
import com.mywebsite.agent.dto.AgentMcpReady;
import com.mywebsite.agent.dto.AgentRuntimeStatus;
import com.mywebsite.agent.dto.AgentSkillSummary;
import com.mywebsite.agent.dto.AgentTodoItem;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.infra.crypto.ModelEntryCipher;
import com.nimbusds.jose.jwk.RSAKey;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcPrint;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

// 预览 SSE 由 adminAiStreamExecutor 线程经 SseEmitter 写 MockHttpServletResponse 头，而 MockMvc 默认的
// 全局 print（LinesWritingResultHandler）在 perform() 返回时遍历同一份响应头（LinkedCaseInsensitiveMap），
// 两线程竞争即偶发 ConcurrentModificationException。关掉全局 print 即可，生产代码无此遍历。
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
@Sql(
        scripts = {"/rbac/rbac-h2-schema.sql", "/rbac/rbac-h2-data.sql"},
        executionPhase = Sql.ExecutionPhase.BEFORE_TEST_METHOD)
class AdminAiManagementMvcTest extends AbstractAdminSpringBootTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private AdminAiConversationMapper conversationMapper;

    @Autowired
    private AdminAiMessageMapper messageMapper;

    @Autowired
    private AdminAiKnowledgeDocumentMapper knowledgeDocumentMapper;

    @Autowired
    private AdminAiPromptProfileMapper promptProfileMapper;

    @Autowired
    private AdminAiPromptTemplateMapper promptTemplateMapper;

    @Autowired
    private AdminAgentMapper adminAgentMapper;

    @Autowired
    private AdminAiModelEntryMapper modelEntryMapper;

    @Autowired
    private AdminAiModelChannelMapper modelChannelMapper;

    @Autowired
    private ModelEntryCipher modelEntryCipher;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @MockBean
    private AgentClient agentClient;

    /** 建一个 API_KEY 通道（凭据真相），返回 channelId。 */
    private long createKeyChannel(String token, String channelType, String apiKey, String baseUrl) throws Exception {
        ObjectNode body = MAPPER.createObjectNode();
        body.put("channelType", channelType);
        body.put("displayName", channelType);
        body.put("apiKey", apiKey);
        body.put("baseUrl", baseUrl);
        MvcResult created = mockMvc.perform(post("/api/admin/ai/model-channels")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.apiKeyConfigured").value(true))
                .andReturn();
        assertThat(created.getResponse().getContentAsString()).doesNotContain(apiKey);
        return MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();
    }

    /** CLI 条目只由代理同步派生、管理面不能手建：夹具按同步写库的形态直插（OAuth 通道 + 条目）。 */
    private long insertCliEntry(String displayName, String spec) {
        AdminAiModelChannelEntity channel = new AdminAiModelChannelEntity();
        channel.setChannelType("MUSE_CODE_OAUTH");
        channel.setDisplayName("Muse Code OAuth");
        channel.setApiKey(modelEntryCipher.encrypt("client-key"));
        modelChannelMapper.insert(channel);
        AdminAiModelEntryEntity entry = new AdminAiModelEntryEntity();
        entry.setChannelId(channel.getId());
        entry.setDisplayName(displayName);
        entry.setModelSpec(spec);
        entry.setApiKey(channel.getApiKey());
        entry.setMode("CLI");
        entry.setEnabled(true);
        entry.setDefaultEntry(true);
        entry.setDerivedSource("PROXY");
        modelEntryMapper.insert(entry);
        return entry.getId();
    }

    private String tokenFor(long userId) throws Exception {
        RSAKey pk = AdminTestJwtSigner.loadRsaFromClasspathPrivatePem("jwt/test-private.pem");
        return AdminTestJwtSigner.signAdminAccess(pk, "test-issuer", "ADMIN", userId);
    }

    /** 写接口须 ai-model:update：仅有 read 的角色对 create/update/delete/sync-cli 均 403。 */
    @Test
    void modelEntryWritesForbiddenWithoutUpdatePermission() throws Exception {
        jdbcTemplate.update(
                "INSERT INTO admin_role_permission (admin_role_id, admin_permission_id, deleted, created_at, updated_at, version)"
                        + " VALUES (1, 62, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)");
        String token = tokenFor(100L);

        mockMvc.perform(get("/api/admin/ai/model-entries").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());

        ObjectNode body = MAPPER.createObjectNode();
        body.put("channelId", 1);
        body.put("displayName", "x");
        body.put("modelSpec", "gpt-test");
        body.put("enabled", true);
        body.put("defaultEntry", false);
        mockMvc.perform(post("/api/admin/ai/model-entries")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(status().isForbidden());
        mockMvc.perform(put("/api/admin/ai/model-entries/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/admin/ai/model-entries/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/admin/ai/model-entries/sync-cli")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isForbidden());
    }

    /** 写接口须 ai-prompt:update：仅有 read 的角色对模板 create/update/delete 均 403。 */
    @Test
    void promptTemplateWritesForbiddenWithoutUpdatePermission() throws Exception {
        jdbcTemplate.update(
                "INSERT INTO admin_role_permission (admin_role_id, admin_permission_id, deleted, created_at, updated_at, version)"
                        + " VALUES (1, 55, FALSE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0)");
        String token = tokenFor(100L);

        mockMvc.perform(get("/api/admin/ai/prompt-templates").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());

        ObjectNode createBody = MAPPER.createObjectNode();
        createBody.put("name", "x");
        createBody.put("systemPrompt", "p");
        createBody.put("temperature", 0.5);
        ObjectNode updateBody = createBody.deepCopy();
        updateBody.put("version", 0);
        mockMvc.perform(post("/api/admin/ai/prompt-templates")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(createBody)))
                .andExpect(status().isForbidden());
        mockMvc.perform(put("/api/admin/ai/prompt-templates/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(updateBody)))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/admin/ai/prompt-templates/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isForbidden());
    }

    @Test
    void knowledgeCrudAndCrossSite404() throws Exception {
        String token = tokenFor(500L);
        long agentA = createSite(token);
        long agentB = createSite(token);

        ObjectNode create = MAPPER.createObjectNode();
        create.put("title", "Hours");
        create.put("content", "09:00-18:00");
        MvcResult created = mockMvc.perform(post("/api/admin/agents/" + agentA + "/ai/knowledge-documents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(create)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("ACTIVE"))
                .andReturn();
        long docId =
                MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();

        mockMvc.perform(get("/api/admin/agents/" + agentB + "/ai/knowledge-documents/" + docId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void deleteAgentRemovesAiRowsAndRetrievalIndex() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);

        // 旧 prompt-profile 管理端点已退役（Issue #213 UoW-D）：遗留行改经 Mapper 直插造数。
        AdminAiPromptProfileEntity legacyProfile = new AdminAiPromptProfileEntity();
        legacyProfile.setAgentId(agentId);
        legacyProfile.setSystemPrompt("shop");
        legacyProfile.setTemperature(new java.math.BigDecimal("0.2"));
        promptProfileMapper.insert(legacyProfile);

        // Issue #214 UoW-4：给该 agent 套用一份 Prompt 模板（本地副本＋留痕），
        // 删 agent 后模板须存活（模板是平台资源、不随 agent 删除）。
        AdminAiPromptTemplateEntity template = new AdminAiPromptTemplateEntity();
        template.setName("template-for-delete-agent");
        template.setSystemPrompt("shop");
        promptTemplateMapper.insert(template);
        AdminAgentEntity agentRow = adminAgentMapper.selectById(agentId);
        agentRow.setPromptSystemPrompt("shop");
        agentRow.setPromptTemplateId(template.getId());
        adminAgentMapper.updateById(agentRow);

        ObjectNode knowledge = MAPPER.createObjectNode();
        knowledge.put("title", "Hours");
        knowledge.put("content", "09:00-18:00");
        MvcResult created = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/knowledge-documents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(knowledge)))
                .andExpect(status().isOk())
                .andReturn();
        long docId = MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();
        long conversationId = insertConversation(agentId, "hours?");
        // 分区键已改 base（Issue #209 UoW-2）：删站点清索引按文档所属空间校验，先记下空间 id
        Long docBaseId = knowledgeDocumentMapper.selectById(docId).getBaseId();
        assertThat(docBaseId).isNotNull();

        doThrow(new RuntimeException("index down")).when(agentClient).deleteRetrievalDocument(any(), any());

        mockMvc.perform(delete("/api/admin/agents/" + agentId).header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());

        assertThat(knowledgeDocumentMapper.selectById(docId)).isNull();
        // Issue #211 起口径变更：旧 profile 表已是退役数据（解析停读），删
        // agent 不再清旧行，行保留待 #213 退役迁移统一清理；Prompt 模板是
        // 平台资源（#214 UoW-4），同样不得被删 agent 级联删除。
        assertThat(promptProfileMapper.selectCount(new LambdaQueryWrapper<AdminAiPromptProfileEntity>()
                        .eq(AdminAiPromptProfileEntity::getAgentId, agentId)))
                .isEqualTo(1);
        assertThat(promptTemplateMapper.selectById(template.getId())).isNotNull();
        assertThat(conversationMapper.selectById(conversationId)).isNull();
        assertThat(messageMapper.selectCount(new LambdaQueryWrapper<AdminAiMessageEntity>()
                        .eq(AdminAiMessageEntity::getConversationId, conversationId)))
                .isZero();
        verify(agentClient).deleteRetrievalDocument(String.valueOf(docBaseId), "kb:" + docId);
    }

    @Test
    void conversationListIsAgentScoped() throws Exception {
        String token = tokenFor(500L);
        long agentA = createSite(token);
        long agentB = createSite(token);
        long conversationId = insertConversation(agentA, "hours?");
        insertConversation(agentB, "other");

        mockMvc.perform(get("/api/admin/agents/" + agentA + "/ai/conversations")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.records[0].title").value("hours?"));

        mockMvc.perform(get("/api/admin/agents/" + agentA + "/ai/conversations/" + conversationId
                                + "/messages")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].agentMeta").doesNotExist())
                .andExpect(jsonPath("$.data[1].agentMeta.usage.toolCalls").value(1))
                .andExpect(jsonPath("$.data[1].agentMeta.tools[0].name").value("list_todos"))
                .andExpect(jsonPath("$.data[1].agentMeta.skillsApplied[0]").value("orchestration"))
                // 旧 fixture 无 trace：读侧为 null，不得合成树。
                .andExpect(jsonPath("$.data[1].agentMeta.trace").doesNotExist())
                // 旧 fixture 无 bundle：读侧为 null（未记录），不得回填。
                .andExpect(jsonPath("$.data[1].agentMeta.bundle").doesNotExist());
    }

    @Test
    void previewStreamForwardsAgentEvents() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        // 自备站点 CLI 默认入口：链为空会诚实 BLOCKED、到不了 agentClient mock；
        // 本类每方法前清空入口表（见 clearModelEntries），不能再靠其他方法的残留。
        long cliId = insertCliEntry("CLI default", "openai:muse-wonder-1.0");
        // 链预设口径（Issue #210 UoW-7）：把入口装进该 agent 的链预设，预览才组得出链
        givenAgentChain(token, agentId,
                cliId);
        doAnswer(invocation -> {
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("START", "{\"ok\":true}");
                    listener.onEvent("TEXT_DELTA", "{\"delta\":\"hi\"}");
                    listener.onEvent("DONE", "{\"reply\":\"hi\"}");
                    return null;
                })
                .when(agentClient)
                .chatStream(any(), any());

        ObjectNode body = MAPPER.createObjectNode();
        body.put("message", "hello");
        MvcResult mvcResult = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(request().asyncStarted())
                .andReturn();

        mockMvc.perform(asyncDispatch(mvcResult))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_EVENT_STREAM))
                .andExpect(content().string(org.hamcrest.Matchers.containsString("event:TEXT_DELTA")));
    }

    @Test
    void previewStreamForwardsVisualizationEventAndMarksPreview() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        // 同 previewStreamForwardsAgentEvents：自备站点 CLI 默认入口，保证链非空。
        long cliId = insertCliEntry("CLI default", "openai:muse-wonder-1.0");
        // 链预设口径（Issue #210 UoW-7）：把入口装进该 agent 的链预设，预览才组得出链
        givenAgentChain(token, agentId,
                cliId);
        ArgumentCaptor<AgentChatRequest> captor = ArgumentCaptor.forClass(AgentChatRequest.class);
        String cardJson = "{\"kind\":\"weather\",\"payload\":{\"current\":{\"temperatureC\":12.3}}}";
        doAnswer(invocation -> {
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("START", "{}");
                    listener.onEvent("VISUALIZATION", cardJson);
                    listener.onEvent("DONE", "{\"reply\":\"hi\"}");
                    return null;
                })
                .when(agentClient)
                .chatStream(captor.capture(), any());

        ObjectNode body = MAPPER.createObjectNode();
        body.put("message", "weather?");
        MvcResult mvcResult = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(request().asyncStarted())
                .andReturn();

        // VISUALIZATION 与 DONE 的 dataJson 透传口径一致：事件名与信封原文到达前端 SSE。
        mockMvc.perform(asyncDispatch(mvcResult))
                .andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.containsString("event:VISUALIZATION")))
                .andExpect(content().string(org.hamcrest.Matchers.containsString(cardJson)));
        // 试聊标记随请求下发执行层（Issue #179 卡片门控）。
        assertThat(captor.getValue().preview()).isTrue();
    }

    @Test
    void previewInjectsApprovedExperienceLessons() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        // 自备站点 CLI 默认入口，保证链非空（同 previewStreamForwardsAgentEvents）。
        long cliId = insertCliEntry("CLI default", "openai:muse-wonder-1.0");
        // 链预设口径（Issue #210 UoW-7）：把入口装进该 agent 的链预设，预览才组得出链
        givenAgentChain(token, agentId,
                cliId);
        ArgumentCaptor<AgentChatRequest> captor = ArgumentCaptor.forClass(AgentChatRequest.class);
        doAnswer(invocation -> {
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("START", "{}");
                    listener.onEvent("DONE", "{\"reply\":\"hi\"}");
                    return null;
                })
                .when(agentClient)
                .chatStream(captor.capture(), any());

        // 无已批准条目时不带字段（Issue #184 UoW-4）；条目表由 rbac-h2-data.sql 每方法清空。
        ObjectNode body = MAPPER.createObjectNode();
        body.put("message", "hello");
        MvcResult first = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(first)).andExpect(status().isOk());
        assertThat(captor.getValue().experienceLessons()).isNull();

        // 经人审端点新建并批准一条（L6），试聊下一轮即带上（请求注入、批准即生效）。
        MvcResult created = mockMvc.perform(post("/api/admin/ai/experience-lessons")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"集合问题先枚举\",\"symptom\":\"症状\","
                                + "\"lesson\":\"先枚举再逐份抽取\",\"evidence\":\"证据\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long lessonId = MAPPER.readTree(created.getResponse().getContentAsString())
                .path("data").path("id").asLong();
        mockMvc.perform(post("/api/admin/ai/experience-lessons/" + lessonId + "/approve")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk());

        MvcResult second = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(second)).andExpect(status().isOk());
        assertThat(captor.getValue().experienceLessons())
                .containsExactly(new AgentExperienceLessonItem(6, "先枚举再逐份抽取"));
    }

    @Test
    void previewForwardsSkillsAndTodosToAgent() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        // 同 previewStreamForwardsAgentEvents：自备站点 CLI 默认入口，保证链非空。
        long cliId = insertCliEntry("CLI default", "openai:muse-wonder-1.0");
        // 链预设口径（Issue #210 UoW-7）：把入口装进该 agent 的链预设，预览才组得出链
        givenAgentChain(token, agentId,
                cliId);
        ArgumentCaptor<AgentChatRequest> captor = ArgumentCaptor.forClass(AgentChatRequest.class);
        doAnswer(invocation -> {
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("DONE", "{\"reply\":\"hi\"}");
                    return null;
                })
                .when(agentClient)
                .chatStream(captor.capture(), any());

        String body = "{\"message\":\"hello\",\"skills\":[\" orchestration \",\"orchestration\"],"
                + "\"todos\":[{\"id\":\"t1\",\"title\":\"Step 1\",\"status\":\"IN_PROGRESS\"}],"
                + "\"timezone\":\" Asia/Tokyo \",\"latitude\":35.68124,\"longitude\":139.76712,\"accuracyMeters\":18}";
        MvcResult mvcResult = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .header(HttpHeaders.ACCEPT_LANGUAGE, "zh-CN")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(mvcResult)).andExpect(status().isOk());

        AgentChatRequest sent = captor.getValue();
        assertThat(sent.locale()).isEqualTo("zh-CN");
        assertThat(sent.timezone()).isEqualTo("Asia/Tokyo");
        assertThat(sent.latitude()).isEqualTo(35.68124);
        assertThat(sent.longitude()).isEqualTo(139.76712);
        assertThat(sent.accuracyMeters()).isEqualTo(18.0);
        assertThat(sent.skills()).containsExactly("orchestration");
        assertThat(sent.todos()).containsExactly(new AgentTodoItem("t1", "Step 1", "IN_PROGRESS"));
    }

    @Test
    void previewEmptySkillsStayEmptyAndDoesNotSendFallbacks() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        // 先给站点配一个 CLI 默认入口：链为空已改为诚实 BLOCKED（见 previewStreamBlocksWhenModeChainEmpty），
        // 本用例关注的是 skills=[] 原样透传、不发进程默认 skills，与模型选择无关。
        long cliId = insertCliEntry("CLI default", "openai:muse-wonder-1.0");
        // 链预设口径（Issue #210 UoW-7）：把入口装进该 agent 的链预设，预览才组得出链
        givenAgentChain(token, agentId,
                cliId);
        ArgumentCaptor<AgentChatRequest> captor = ArgumentCaptor.forClass(AgentChatRequest.class);
        doAnswer(invocation -> {
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("DONE", "{\"reply\":\"hi\"}");
                    return null;
                })
                .when(agentClient)
                .chatStream(captor.capture(), any());

        String body = "{\"message\":\"hello\",\"skills\":[],\"mode\":\"CLI\"}";
        MvcResult mvcResult = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(mvcResult)).andExpect(status().isOk());

        AgentChatRequest sent = captor.getValue();
        assertThat(sent.skills()).isEmpty();
        assertThat(sent.timezone()).isNull();
        assertThat(sent.latitude()).isNull();
        assertThat(sent.longitude()).isNull();
        assertThat(sent.fallbackModels()).isNull();
        assertThat(sent.model().spec()).isEqualTo("openai:muse-wonder-1.0");
    }

    @Test
    void previewStreamBlocksWhenModeChainEmpty() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        // 站点无任何模型入口：所选模式链为空 → SSE ERROR 携带 EXTERNAL_DEPENDENCY_BLOCKED，
        // 且不向 agent-services 发起请求（不再以 model=null 落进程模型应答）。
        String body = "{\"message\":\"hello\",\"mode\":\"CLI\"}";
        MvcResult mvcResult = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(mvcResult))
                .andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.containsString("EXTERNAL_DEPENDENCY_BLOCKED")));
        org.mockito.Mockito.verify(agentClient, org.mockito.Mockito.never()).chatStream(any(), any());
    }

    @Test
    void previewRejectsInvalidTodoStatus() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        String body = "{\"message\":\"hello\",\"todos\":[{\"id\":\"t1\",\"title\":\"x\",\"status\":\"DONE\"}]}";
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isBadRequest());
    }

    @Test
    void previewSkillsCatalogIsProxied() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        when(agentClient.listSkills()).thenReturn(List.of(new AgentSkillSummary("orchestration", "plan", "1")));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/preview/skills")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value("orchestration"))
                .andExpect(jsonPath("$.data[0].description").value("plan"));
    }

    @Test
    void runtimeStatusIsProxiedAndUnreachableIsReportedNotThrown() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        when(agentClient.runtimeStatus()).thenReturn(new AgentRuntimeStatus(
                "openai:gpt-4o",
                "LIVE",
                List.of("anthropic:claude"),
                "CONFIGURED",
                List.of(new AgentRuntimeStatus.McpServer("echo", true)),
                new AgentRuntimeStatus.Limits(10, 20, null, 30.0, 24000),
                "BLOCKED",
                "Retrieval database is not configured (missing RETRIEVAL_DATABASE_URL).",
                new AgentRuntimeStatus.HarnessFiles(true, true, false)));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/runtime")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.reachable").value(true))
                .andExpect(jsonPath("$.data.status.providerStatus").value("LIVE"))
                .andExpect(jsonPath("$.data.status.fallbackProviders[0]").value("anthropic:claude"))
                .andExpect(jsonPath("$.data.status.mcpServers[0].name").value("echo"))
                .andExpect(jsonPath("$.data.status.limits.maxRequests").value(10))
                .andExpect(jsonPath("$.data.status.retrievalStatus").value("BLOCKED"))
                .andExpect(jsonPath("$.data.status.harness.background").value(true))
                .andExpect(jsonPath("$.data.status.harness.guardrails").value(true))
                .andExpect(jsonPath("$.data.status.harness.toolGuidance").value(false));

        when(agentClient.runtimeStatus()).thenThrow(new BusinessException(ErrorCode.SYSTEM_ERROR));
        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/runtime")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.reachable").value(false))
                .andExpect(jsonPath("$.data.errorCode").value("SYSTEM_ERROR"));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/runtime")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + tokenFor(100L)))
                .andExpect(status().isForbidden());
    }

    @Test
    void mcpReadyIsProxiedIncludingUnreachableProbe() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        when(agentClient.mcpReady())
                .thenReturn(new AgentMcpReady(
                        false,
                        "CONFIGURED",
                        List.of(new AgentMcpReady.Server("dead", false, null, "TimeoutError")),
                        "MCP_UNAVAILABLE",
                        "MCP server unreachable: dead"));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/mcp-ready")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.reachable").value(true))
                .andExpect(jsonPath("$.data.probe.ok").value(false))
                .andExpect(jsonPath("$.data.probe.servers[0].name").value("dead"))
                .andExpect(jsonPath("$.data.probe.servers[0].error").value("TimeoutError"));

        when(agentClient.mcpReady()).thenThrow(new BusinessException(ErrorCode.SYSTEM_ERROR));
        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/mcp-ready")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.reachable").value(false))
                .andExpect(jsonPath("$.data.errorCode").value("SYSTEM_ERROR"));
    }

    @Test
    void previewForbiddenWithoutPermission() throws Exception {
        String token = tokenFor(100L);
        long agentId = createSite(tokenFor(500L));
        ObjectNode body = MAPPER.createObjectNode();
        body.put("message", "hello");
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(status().isForbidden());
    }

    @Test
    void previewMapsBlocked() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        doThrow(new BusinessException(ErrorCode.EXTERNAL_DEPENDENCY_BLOCKED))
                .when(agentClient)
                .chatStream(any(), any());

        ObjectNode body = MAPPER.createObjectNode();
        body.put("message", "hello");
        MvcResult mvcResult = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(request().asyncStarted())
                .andReturn();

        mockMvc.perform(asyncDispatch(mvcResult))
                .andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.containsString("EXTERNAL_DEPENDENCY_BLOCKED")));
    }

    @Test
    void previewModelBackfillMatchesSelectionChainJudgment() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);

        // 没有任何入口：mode 缺省按 previewMode 默认判定落到 KEY（CLI 链空），该模式也不可用。
        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/preview/model")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mode").value("KEY"))
                .andExpect(jsonPath("$.data.modelSpec").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.data.available").value(false));

        long cliId = insertCliEntry("CLI default", "openai:muse-wonder-1.0");

        ObjectNode keyEntry = MAPPER.createObjectNode();
        keyEntry.put("channelId", createKeyChannel(token, "OPENAI_API", "sk-live-key", null));
        keyEntry.put("displayName", "KEY default");
        keyEntry.put("modelSpec", "openai:gpt-4o-mini");
        keyEntry.put("enabled", true);
        keyEntry.put("defaultEntry", true);
        MvcResult keyCreated = mockMvc.perform(post("/api/admin/ai/model-entries")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(keyEntry)))
                .andExpect(status().isOk())
                .andReturn();
        long keyId =
                MAPPER.readTree(keyCreated.getResponse().getContentAsString()).path("data").path("id").asLong();

        // 自有链口径（Issue #214 UoW-3）：两条入口按各自模式写进该 agent 的自有链后才成链
        givenAgentChain(token, agentId, cliId, keyId);

        // mode 缺省：CLI 链非空 → 落到 CLI，与 previewStream 的默认判定（previewMode）同一路径。
        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/preview/model")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mode").value("CLI"))
                .andExpect(jsonPath("$.data.modelSpec").value("openai:muse-wonder-1.0"))
                .andExpect(jsonPath("$.data.available").value(true));

        // 显式指定 KEY（大小写不敏感），归一化后回显，链首 spec 为该站未命中时的全站默认入口。
        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/preview/model")
                        .param("mode", "key")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mode").value("KEY"))
                .andExpect(jsonPath("$.data.modelSpec").value("openai:gpt-4o-mini"))
                .andExpect(jsonPath("$.data.available").value(true));

        // 默认入口 key 无法解密（toSelection 为 null）：该模式 available=false、modelSpec=null——
        // 旧前端只看 enabled/defaultEntry 标志位会误报「正在使用该模型」，新口径与后端组链一致。
        AdminAiModelEntryEntity broken = modelEntryMapper.selectById(keyId);
        broken.setApiKey("enc:v1:not-a-valid-ciphertext");
        modelEntryMapper.updateById(broken);
        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/preview/model")
                        .param("mode", "KEY")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mode").value("KEY"))
                .andExpect(jsonPath("$.data.modelSpec").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.data.available").value(false));

        // 代理派生的 CLI 条目只读：账号下线由同步停用，管理面不能删。
        mockMvc.perform(delete("/api/admin/ai/model-entries/" + cliId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isConflict());
        mockMvc.perform(delete("/api/admin/ai/model-entries/" + keyId)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());
    }

    @Test
    void modelEntryKeepsKeyOffTheApiAndPreviewUsesTheDefault() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        String secret = "super-secret-key";

        // 凭据真相在通道（V75）：key 与地址写在通道上，条目只引用 channelId。
        long geminiChannelId = createKeyChannel(token, "GEMINI_API", secret, "https://example.test/v1");
        ObjectNode create = MAPPER.createObjectNode();
        create.put("channelId", geminiChannelId);
        create.put("displayName", "Gemini");
        create.put("modelSpec", "google:gemini-3-flash-preview");
        create.put("enabled", true);
        create.put("defaultEntry", true);
        MvcResult created = mockMvc.perform(post("/api/admin/ai/model-entries")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(create)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.apiKey").doesNotExist())
                .andExpect(jsonPath("$.data.apiKeyHint").value("…-key"))
                .andExpect(jsonPath("$.data.defaultEntry").value(true))
                .andReturn();
        assertThat(created.getResponse().getContentAsString()).doesNotContain(secret).doesNotContain("enc:v1:");
        var createdData = MAPPER.readTree(created.getResponse().getContentAsString()).path("data");
        long id = createdData.path("id").asLong();
        int version = createdData.path("version").asInt();
        // 链预设口径（Issue #210 UoW-7）：把该入口装进该 agent 的链预设，下方预览才用得上
        givenAgentChain(token, agentId, id);

        ObjectNode update = MAPPER.createObjectNode();
        update.put("channelId", geminiChannelId);
        update.put("displayName", "Gemini flash");
        update.put("modelSpec", "gemini-3-flash-preview");
        update.put("enabled", true);
        update.put("defaultEntry", true);
        update.put("version", version);
        MvcResult updated = mockMvc.perform(put("/api/admin/ai/model-entries/" + id)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(update)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.displayName").value("Gemini flash"))
                .andExpect(jsonPath("$.data.apiKeyHint").value("…-key"))
                .andExpect(jsonPath("$.data.modelSpec").value("google:gemini-3-flash-preview"))
                .andExpect(jsonPath("$.data.baseUrl").value("https://example.test/v1"))
                .andReturn();
        assertThat(updated.getResponse().getContentAsString()).doesNotContain(secret);

        ArgumentCaptor<AgentChatRequest> captor = ArgumentCaptor.forClass(AgentChatRequest.class);
        doAnswer(invocation -> {
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("DONE", "{\"reply\":\"hi\"}");
                    return null;
                })
                .when(agentClient)
                .chatStream(captor.capture(), any());
        ObjectNode preview = MAPPER.createObjectNode();
        preview.put("message", "hello");
        MvcResult streamed = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(preview)))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(streamed)).andExpect(status().isOk());
        assertThat(captor.getValue().model().spec()).isEqualTo("google:gemini-3-flash-preview");
        assertThat(captor.getValue().model().apiKey()).isEqualTo(secret);
        assertThat(captor.getValue().model().baseUrl()).isEqualTo("https://example.test/v1");

        when(agentClient.runtimeStatus()).thenReturn(new AgentRuntimeStatus(
                "blocked",
                "BLOCKED",
                List.of("should-not-show"),
                "DISABLED",
                List.of(),
                new AgentRuntimeStatus.Limits(null, null, null, null, null),
                "BLOCKED",
                "Retrieval database is not configured (missing RETRIEVAL_DATABASE_URL).",
                AgentRuntimeStatus.HarnessFiles.UNKNOWN));
        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/runtime")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status.provider").value("google:gemini-3-flash-preview"))
                .andExpect(jsonPath("$.data.status.providerStatus").value("CONFIGURED"))
                .andExpect(jsonPath("$.data.status.fallbackProviders").isEmpty())
                .andExpect(jsonPath("$.data.status.retrievalStatus").value("BLOCKED"))
                .andExpect(jsonPath("$.data.status.retrievalBlockedReason")
                        .value(org.hamcrest.Matchers.containsString("RETRIEVAL_DATABASE_URL")));

        ObjectNode second = MAPPER.createObjectNode();
        second.put("channelId", createKeyChannel(token, "OPENAI_API", "another-secret-key", null));
        second.put("displayName", "OpenAI");
        second.put("modelSpec", "openai:gpt-4o-mini");
        second.put("enabled", true);
        second.put("defaultEntry", true);
        mockMvc.perform(post("/api/admin/ai/model-entries")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(second)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.defaultEntry").value(true));

        MvcResult listed = mockMvc.perform(get("/api/admin/ai/model-entries")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].defaultEntry").value(true))
                .andExpect(jsonPath("$.data[1].defaultEntry").value(false))
                .andReturn();
        assertThat(listed.getResponse().getContentAsString())
                .doesNotContain(secret)
                .doesNotContain("another-secret-key")
                .doesNotContain("enc:v1:");

        ObjectNode agentEntry = MAPPER.createObjectNode();
        agentEntry.put("channelId", createKeyChannel(token, "GEMINI_API", "agent-secret-key", null));
        agentEntry.put("displayName", "Agent Gemini");
        agentEntry.put("modelSpec", "google:gemini-3-flash-preview");
        agentEntry.put("enabled", true);
        agentEntry.put("defaultEntry", true);
        mockMvc.perform(post("/api/admin/ai/model-entries")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(agentEntry)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.sourceAgentId").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.data.defaultEntry").value(true));
        MvcResult scoped = mockMvc.perform(get("/api/admin/ai/model-entries")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andReturn();
        boolean previousDefaultRemains = false;
        boolean newDefault = false;
        for (var item : MAPPER.readTree(scoped.getResponse().getContentAsString()).path("data")) {
            if ("OpenAI".equals(item.path("displayName").asText())) {
                previousDefaultRemains = item.path("defaultEntry").asBoolean();
            }
            if ("Agent Gemini".equals(item.path("displayName").asText())) {
                newDefault = item.path("defaultEntry").asBoolean();
            }
        }
        // 入口平台化（#210 UoW-6）：写入不再带 agent 作用域，新入口同为平台原生，
        // 同模式默认互斥——先前默认（OpenAI）被清，新默认（Agent Gemini）成立。
        assertThat(previousDefaultRemains).isFalse();
        assertThat(newDefault).isTrue();
        for (var item : MAPPER.readTree(scoped.getResponse().getContentAsString()).path("data")) {
            mockMvc.perform(delete("/api/admin/ai/model-entries/" + item.path("id").asLong())
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void previewPinsChainEntryAndRejectsOneThatIsNotOnTheChain() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        long defaultId = createPreviewEntry(token, agentId, "默认", "openai:default-model", true);
        long altId = createPreviewEntry(token, agentId, "备用", "openai:alt-model", false);

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/preview/model")
                        .param("mode", "KEY")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.entries[0].id").value((int) defaultId))
                .andExpect(jsonPath("$.data.entries[1].id").value((int) altId))
                .andExpect(jsonPath("$.data.entries[1].displayName").value("备用"))
                .andExpect(jsonPath("$.data.entries[1].modelSpec").value("openai:alt-model"));

        ArgumentCaptor<AgentChatRequest> captor = ArgumentCaptor.forClass(AgentChatRequest.class);
        doAnswer(invocation -> {
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("DONE", "{\"reply\":\"hi\"}");
                    return null;
                })
                .when(agentClient)
                .chatStream(captor.capture(), any());

        ObjectNode body = MAPPER.createObjectNode();
        body.put("message", "hello");
        body.put("mode", "KEY");
        body.put("modelEntryId", altId);
        MvcResult pinned = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(pinned)).andExpect(status().isOk());
        assertThat(captor.getValue().model().spec()).isEqualTo("openai:alt-model");
        assertThat(captor.getValue().fallbackModels()).isNull();

        mockMvc.perform(get("/api/admin/ai/model-entries").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.id == " + defaultId + ")].defaultEntry").value(org.hamcrest.Matchers.hasItem(true)));

        body.put("modelEntryId", 9_999_999L);
        MvcResult rejected = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(request().asyncStarted())
                .andReturn();
        mockMvc.perform(asyncDispatch(rejected))
                .andExpect(status().isOk())
                .andExpect(content().string(org.hamcrest.Matchers.containsString("MODEL_ENTRY_UNAVAILABLE")));
    }

    private void stubPreviewError(String errorJson) {
        doAnswer(invocation -> {
                    awaitPreviewGate();
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("START", "{}");
                    listener.onEvent("TEXT_DELTA", "{\"delta\":\"partial\"}");
                    listener.onEvent("ERROR", errorJson);
                    return null;
                })
                .when(agentClient)
                .chatStream(any(), any());
    }

    private static final String ERROR_TRACE_JSON =
            """
            {"errorCode":"MODEL_ERROR","message":"upstream failed","trace":{
              "traceId":"019a0000-0000-7000-8000-0000000000ee","schemaVersion":1,"source":"ADMIN_PREVIEW",
              "status":"error","startedAt":"2026-12-10T12:00:00.000Z","endedAt":"2026-12-10T12:00:01.000Z",
              "durationMs":1000,"rootSpanId":"root-ee",
              "spans":[{"spanId":"root-ee","parentSpanId":null,"kind":"AGENT","name":"Agent execution",
                "status":"error","startedAt":"2026-12-10T12:00:00.000Z","endedAt":"2026-12-10T12:00:01.000Z",
                "durationMs":1000,"attributes":{},"input":null,"output":null}]}}
            """;

    @Test
    void previewErrorWithTracePersistsFailedTurnAndAnnouncesConversation() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-error-trace", "openai:muse-wonder-1.0", true);
        stubPreviewError(ERROR_TRACE_JSON.replace("\n", ""));

        String sse = streamPreview(token, agentId, "{\"message\":\"will fail\"}");
        long conversationId = conversationIdFrom(sse);
        // CONVERSATION 在 ERROR 之前（前端读到 ERROR 即停止读流）
        assertThat(sse.indexOf("event:CONVERSATION")).isLessThan(sse.indexOf("event:ERROR"));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations/" + conversationId + "/messages")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].role").value("USER"))
                .andExpect(jsonPath("$.data[0].content").value("will fail"))
                .andExpect(jsonPath("$.data[1].role").value("ASSISTANT"))
                .andExpect(jsonPath("$.data[1].content").value(""))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.status").value("error"))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.conversationId").value(String.valueOf(conversationId)))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.assistantMessageId").isNotEmpty())
                // 失败轮不记账：usage 归零（AgentRunMeta 规范化后的空用量）
                .andExpect(jsonPath("$.data[1].agentMeta.usage.requests").value(0));
    }

    @Test
    void previewErrorWithoutTrustedTraceStoresNothing() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-error-notrace", "openai:muse-wonder-1.0", true);

        // 无 trace
        stubPreviewError("{\"errorCode\":\"MODEL_ERROR\",\"message\":\"boom\"}");
        String sse = streamPreview(token, agentId, "{\"message\":\"no trace\"}");
        assertThat(sse).contains("event:ERROR").doesNotContain("event:CONVERSATION");

        // trace 声称 completed（不是失败终态）、或根 span 不在 spans 里：都不可信，不落
        stubPreviewError(ERROR_TRACE_JSON.replace("\n", "").replaceFirst("\"status\":\"error\"", "\"status\":\"completed\""));
        sse = streamPreview(token, agentId, "{\"message\":\"claims completed\"}");
        assertThat(sse).doesNotContain("event:CONVERSATION");
        stubPreviewError(ERROR_TRACE_JSON.replace("\n", "").replace("\"rootSpanId\":\"root-ee\"", "\"rootSpanId\":\"missing\""));
        sse = streamPreview(token, agentId, "{\"message\":\"bad root\"}");
        assertThat(sse).doesNotContain("event:CONVERSATION");

        Integer conversations = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM agent_ai_conversation WHERE agent_id = ?", Integer.class, agentId);
        assertThat(conversations).isZero();
    }

    @Test
    void previewDoneWithToolTracePersistsToolSpanAndToolCallId() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-trace-tool", "openai:muse-wonder-1.0", true);
        stubPreviewDoneWithTrace(
                "with tools",
                """
                {
                  "traceId":"019a0000-0000-7000-8000-0000000000aa",
                  "schemaVersion":1,
                  "source":"ADMIN_PREVIEW",
                  "status":"completed",
                  "startedAt":"2026-12-10T12:00:00.000Z",
                  "endedAt":"2026-12-10T12:00:01.000Z",
                  "durationMs":1000,
                  "rootSpanId":"root-aa",
                  "spans":[
                    {
                      "spanId":"root-aa","parentSpanId":null,"kind":"AGENT","name":"Agent execution",
                      "status":"ok","startedAt":"2026-12-10T12:00:00.000Z","endedAt":"2026-12-10T12:00:01.000Z",
                      "durationMs":1000,"attributes":{},"input":null,"output":null
                    },
                    {
                      "spanId":"tool-aa","parentSpanId":"root-aa","kind":"TOOL","name":"search_site_knowledge",
                      "status":"ok","startedAt":"2026-12-10T12:00:00.100Z","endedAt":"2026-12-10T12:00:00.180Z",
                      "durationMs":80,"attributes":{"toolCallId":"call-42","ok":true},"input":null,"output":null
                    }
                  ]
                }
                """);

        String sse = streamPreview(token, agentId, "{\"message\":\"search hours\"}");
        long conversationId = conversationIdFrom(sse);

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations/" + conversationId + "/messages")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[1].agentMeta.trace.schemaVersion").value(1))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.source").value("ADMIN_PREVIEW"))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.status").value("completed"))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.conversationId").value(String.valueOf(conversationId)))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.assistantMessageId").isNotEmpty())
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[0].kind").value("AGENT"))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[1].kind").value("TOOL"))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[1].name").value("search_site_knowledge"))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[1].attributes.toolCallId").value("call-42"));
    }

    @Test
    void previewToolSpanIoIsCappedBeforePersisting() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-trace-io", "openai:muse-wonder-1.0", true);
        stubPreviewDoneWithTrace(
                "with io",
                """
                {
                  "traceId":"019a0000-0000-7000-8000-0000000000ab",
                  "schemaVersion":1,
                  "source":"ADMIN_PREVIEW",
                  "status":"completed",
                  "rootSpanId":"root-ab",
                  "spans":[
                    {"spanId":"root-ab","parentSpanId":null,"kind":"AGENT","name":"Agent execution",
                     "status":"ok","attributes":{},"input":null,"output":null},
                    {"spanId":"tool-ab","parentSpanId":"root-ab","kind":"TOOL","name":"ping",
                     "status":"ok","attributes":{"toolCallId":"call-io","ok":true},
                     "input":"q=hi","output":"%s"}
                  ]
                }
                """.formatted("x".repeat(5000)));

        String sse = streamPreview(token, agentId, "{\"message\":\"big io\"}");
        long conversationId = conversationIdFrom(sse);

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations/" + conversationId + "/messages")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[0].input").value(nullValue()))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[1].input").value("q=hi"))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[1].output")
                        .value("x".repeat(4000) + "…[truncated]"))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[1].attributes.ioTruncated").value(true))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[1].attributes.toolCallId").value("call-io"));
    }

    @Test
    void conversationTracesListsTurnTracesAscendingAndSkipsTurnsWithoutTrace() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-traces", "openai:muse-wonder-1.0", true);
        stubPreviewDoneWithTrace("first", traceJson("019a0000-0000-7000-8000-0000000000c1", "root-c1"));
        long conversationId = conversationIdFrom(streamPreview(token, agentId, "{\"message\":\"one\"}"));
        stubPreviewDone("no trace turn");
        streamPreview(token, agentId, "{\"message\":\"two\",\"conversationId\":" + conversationId + "}");
        stubPreviewDoneWithTrace("third", traceJson("019a0000-0000-7000-8000-0000000000c3", "root-c3"));
        streamPreview(token, agentId, "{\"message\":\"three\",\"conversationId\":" + conversationId + "}");

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations/" + conversationId + "/traces")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].trace.traceId").value("019a0000-0000-7000-8000-0000000000c1"))
                .andExpect(jsonPath("$.data[1].trace.traceId").value("019a0000-0000-7000-8000-0000000000c3"))
                .andExpect(jsonPath("$.data[0].messageId").isNumber())
                .andExpect(jsonPath("$.data[0].createdAt").isNotEmpty())
                .andExpect(jsonPath("$.data[1].trace.conversationId").value(String.valueOf(conversationId)));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations/999999/traces")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    void portalConversationTracesAreVisibleToAdminWithoutIo() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        jdbcTemplate.update(
                "INSERT INTO agent_user (id, agent_id, username, status) VALUES (920011, ?, 'portal_member', 'ACTIVE')",
                agentId);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_conversation (id, agent_id, agent_user_id, title) VALUES (920031, ?, 920011, 'portal')",
                agentId);
        jdbcTemplate.update(
                "INSERT INTO agent_ai_message (conversation_id, agent_id, role, content) VALUES (920031, ?, 'USER', 'hi')",
                agentId);
        // V4 BE-1b：Portal 落库的 trace 只有结构与时钟（agent-app 已清空 I/O）。
        jdbcTemplate.update(
                "INSERT INTO agent_ai_message (conversation_id, agent_id, role, content, agent_meta)"
                        + " VALUES (920031, ?, 'ASSISTANT', 'hello', ?)",
                agentId,
                "{\"trace\":" + traceJson("019a0000-0000-7000-8000-0000000000d1", "root-d1").replace("ADMIN_PREVIEW", "PORTAL") + "}");

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations/920031/traces")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].trace.source").value("PORTAL"))
                .andExpect(jsonPath("$.data[0].trace.spans[0].input").value(nullValue()));
    }

    @Test
    void conversationTracesIsEmptyWhenNoTurnHasTrace() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-traces-empty", "openai:muse-wonder-1.0", true);
        stubPreviewDone("plain");
        long conversationId = conversationIdFrom(streamPreview(token, agentId, "{\"message\":\"hi\"}"));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations/" + conversationId + "/traces")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0));
    }

    private static String traceJson(String traceId, String rootSpanId) {
        return """
                {"traceId":"%s","schemaVersion":1,"source":"ADMIN_PREVIEW","status":"completed",
                 "startedAt":"2026-12-10T12:00:00.000Z","rootSpanId":"%s",
                 "spans":[{"spanId":"%s","parentSpanId":null,"kind":"AGENT","name":"Agent execution",
                           "status":"ok","attributes":{},"input":null,"output":null}]}
                """.formatted(traceId, rootSpanId, rootSpanId);
    }

    @Test
    void previewDoneWithoutToolsPersistsAgentRootOnly() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-trace-plain", "openai:muse-wonder-1.0", true);
        stubPreviewDoneWithTrace(
                "plain",
                """
                {
                  "traceId":"019a0000-0000-7000-8000-0000000000bb",
                  "schemaVersion":1,
                  "source":"ADMIN_PREVIEW",
                  "status":"completed",
                  "startedAt":"2026-12-10T12:00:00.000Z",
                  "rootSpanId":"root-bb",
                  "spans":[
                    {
                      "spanId":"root-bb","parentSpanId":null,"kind":"AGENT","name":"Agent execution",
                      "status":"ok","startedAt":"2026-12-10T12:00:00.000Z",
                      "attributes":{},"input":null,"output":null
                    }
                  ]
                }
                """);

        String sse = streamPreview(token, agentId, "{\"message\":\"hi\"}");
        long conversationId = conversationIdFrom(sse);

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations/" + conversationId + "/messages")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans.length()").value(1))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[0].kind").value("AGENT"))
                .andExpect(jsonPath("$.data[1].agentMeta.trace.spans[1]").doesNotExist())
                // withTraceRefs 重建 runMeta 时不得丢 bundle。
                .andExpect(jsonPath("$.data[1].agentMeta.bundle.source").value("WORKING_COPY"));
    }

    @Test
    void previewPersistsWorkingCopyBundleEvenWhenAgentHasLiveRevision() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-bundle", "openai:muse-wonder-1.0", true);
        mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/published-revisions")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"note\":\"live now\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.live").value(true));
        stubPreviewDone("from working copy");

        long conversationId = conversationIdFrom(streamPreview(token, agentId, "{\"message\":\"hello\"}"));

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations/" + conversationId + "/messages")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].agentMeta").doesNotExist())
                .andExpect(jsonPath("$.data[1].agentMeta.bundle.source").value("WORKING_COPY"))
                .andExpect(jsonPath("$.data[1].agentMeta.bundle.revisionNo").doesNotExist())
                .andExpect(jsonPath("$.data[1].agentMeta.bundle.contentHash").doesNotExist());
    }

    @Test
    void previewDonePersistsAdminPreviewConversationWithoutMemory() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-persist", "openai:muse-wonder-1.0", true);
        stubPreviewDone("hello back");
        Integer memoryBefore = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM agent_user_memory", Integer.class);

        String first = streamPreview(token, agentId, "{\"message\":\"hello\"}");
        long conversationId = conversationIdFrom(first);

        AdminAiConversationEntity conversation = conversationMapper.selectById(conversationId);
        assertThat(conversation.getSource()).isEqualTo(AdminAiConversationEntity.SOURCE_ADMIN_PREVIEW);
        assertThat(conversation.getAgentUserId()).isNull();
        assertThat(conversation.getAgentId()).isEqualTo(agentId);
        assertThat(conversation.getTitle()).isEqualTo("hello");
        List<AdminAiMessageEntity> messages = messageMapper.selectList(new LambdaQueryWrapper<AdminAiMessageEntity>()
                .eq(AdminAiMessageEntity::getConversationId, conversationId)
                .orderByAsc(AdminAiMessageEntity::getId));
        assertThat(messages).extracting(AdminAiMessageEntity::getRole).containsExactly("USER", "ASSISTANT");
        assertThat(messages).extracting(AdminAiMessageEntity::getContent).containsExactly("hello", "hello back");
        // 预览不写 user memory。
        assertThat(jdbcTemplate.queryForObject("SELECT COUNT(*) FROM agent_user_memory", Integer.class))
                .isEqualTo(memoryBefore);

        // 带 conversationId 续写同一会话：不新建会话，追加两条消息，且不再回传新的会话。
        String second = streamPreview(token, agentId, "{\"message\":\"again\",\"conversationId\":" + conversationId + "}");
        assertThat(conversationIdFrom(second)).isEqualTo(conversationId);
        assertThat(conversationMapper.selectCount(new LambdaQueryWrapper<AdminAiConversationEntity>()
                        .eq(AdminAiConversationEntity::getAgentId, agentId)))
                .isEqualTo(1L);
        assertThat(messageMapper.selectCount(new LambdaQueryWrapper<AdminAiMessageEntity>()
                        .eq(AdminAiMessageEntity::getConversationId, conversationId)))
                .isEqualTo(4L);

        mockMvc.perform(get("/api/admin/agents/" + agentId + "/ai/conversations")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.records[0].source").value("ADMIN_PREVIEW"))
                .andExpect(jsonPath("$.data.records[0].agentUserId").doesNotExist());
    }

    @Test
    void previewWithoutDoneDoesNotPersist() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        createPreviewEntry(token, agentId, "preview-nodone", "openai:muse-wonder-1.0", true);
        doAnswer(invocation -> {
                    awaitPreviewGate();
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("START", "{}");
                    throw new BusinessException(ErrorCode.EXTERNAL_DEPENDENCY_BLOCKED);
                })
                .when(agentClient)
                .chatStream(any(), any());

        String sse = streamPreview(token, agentId, "{\"message\":\"hello\"}");

        assertThat(sse).contains("EXTERNAL_DEPENDENCY_BLOCKED").doesNotContain("CONVERSATION");
        assertThat(conversationMapper.selectCount(new LambdaQueryWrapper<AdminAiConversationEntity>()
                        .eq(AdminAiConversationEntity::getAgentId, agentId)))
                .isZero();
        assertThat(messageMapper.selectCount(
                        new LambdaQueryWrapper<AdminAiMessageEntity>().eq(AdminAiMessageEntity::getAgentId, agentId)))
                .isZero();
    }

    @Test
    void previewRejectsPortalOrForeignConversationId() throws Exception {
        String token = tokenFor(500L);
        long agentId = createSite(token);
        long otherAgentId = createSite(token);
        long portalConversationId = insertConversation(agentId, "portal chat");
        stubPreviewDone("x");
        long foreignPreviewId = conversationIdFrom(streamPreviewOnNewEntry(token, otherAgentId));

        for (long id : new long[] {portalConversationId, foreignPreviewId, 999_999_999L}) {
            mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"message\":\"hello\",\"conversationId\":" + id + "}"))
                    .andExpect(status().isNotFound());
        }
        // PORTAL 会话未被污染。
        assertThat(messageMapper.selectCount(new LambdaQueryWrapper<AdminAiMessageEntity>()
                        .eq(AdminAiMessageEntity::getConversationId, portalConversationId)))
                .isEqualTo(2L);
    }

    /**
     * 流在 perform 返回（MockMvc 打印响应）之后才开始写：否则异步写线程与打印并发改响应头，
     * 会抛 ConcurrentModificationException（同 Issue #163 的竞态）。stub 先等闸门，streamPreview 放行。
     */
    private final AtomicReference<CountDownLatch> previewGate = new AtomicReference<>(new CountDownLatch(0));

    private void awaitPreviewGate() throws InterruptedException {
        previewGate.get().await(5, TimeUnit.SECONDS);
    }

    private void stubPreviewDone(String reply) {
        doAnswer(invocation -> {
                    awaitPreviewGate();
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("START", "{}");
                    listener.onEvent("DONE", "{\"reply\":\"" + reply + "\"}");
                    return null;
                })
                .when(agentClient)
                .chatStream(any(), any());
    }

    private void stubPreviewDoneWithTrace(String reply, String traceJson) {
        doAnswer(invocation -> {
                    awaitPreviewGate();
                    AgentStreamListener listener = invocation.getArgument(1);
                    listener.onEvent("START", "{}");
                    listener.onEvent(
                            "DONE",
                            "{\"reply\":\""
                                    + reply
                                    + "\",\"providerStatus\":\"LIVE\","
                                    + "\"usage\":{\"requests\":1,\"toolCalls\":0,\"inputTokens\":0,\"outputTokens\":0},"
                                    + "\"tools\":[],\"skillsApplied\":[],\"trace\":"
                                    + traceJson
                                    + "}");
                    return null;
                })
                .when(agentClient)
                .chatStream(any(), any());
    }

    private String streamPreview(String token, long agentId, String body) throws Exception {
        CountDownLatch gate = new CountDownLatch(1);
        previewGate.set(gate);
        MvcResult mvcResult = mockMvc.perform(post("/api/admin/agents/" + agentId + "/ai/preview/chat/stream")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(request().asyncStarted())
                .andReturn();
        gate.countDown();
        return mockMvc.perform(asyncDispatch(mvcResult))
                .andExpect(status().isOk())
                .andReturn()
                .getResponse()
                .getContentAsString();
    }

    private String streamPreviewOnNewEntry(String token, long agentId) throws Exception {
        createPreviewEntry(token, agentId, "preview-other", "openai:muse-wonder-1.0", true);
        return streamPreview(token, agentId, "{\"message\":\"hello\"}");
    }

    /** 从 SSE 文本里取 CONVERSATION 事件的 conversationId。 */
    private static long conversationIdFrom(String sse) {
        java.util.regex.Matcher matcher = java.util.regex.Pattern.compile(
                        "event:CONVERSATION\\s*\\r?\\ndata:\\{\"conversationId\":\"(\\d+)\"\\}")
                .matcher(sse);
        assertThat(matcher.find()).as("CONVERSATION event in: %s", sse).isTrue();
        return Long.parseLong(matcher.group(1));
    }

    private long createPreviewEntry(String token, long agentId, String name, String spec, boolean defaultEntry)
            throws Exception {
        ObjectNode entry = MAPPER.createObjectNode();
        entry.put("channelId", createKeyChannel(token, "OPENAI_API", "sk-" + name, null));
        entry.put("displayName", name);
        entry.put("modelSpec", spec);
        entry.put("enabled", true);
        entry.put("defaultEntry", defaultEntry);
        MvcResult created = mockMvc.perform(post("/api/admin/ai/model-entries")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(entry)))
                .andExpect(status().isOk())
                .andReturn();
        long entryId =
                MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();
        // 自有链口径（Issue #214 UoW-3）：入口本身不再决定链，把它累积进该 agent 的
        // KEY 自有链（本辅助建的入口 mode 恒 KEY），预览组链才看得到（同方法内
        // 多次调用按创建序累积、整表重写）。
        java.util.List<Long> memberIds =
                chainEntryIdsByAgent.computeIfAbsent(agentId, key -> new java.util.ArrayList<>());
        memberIds.add(entryId);
        saveAgentOwnChain(token, agentId, "KEY", memberIds);
        return entryId;
    }

    /** 本方法内各 agent 的 KEY 自有链夹具状态（JUnit 每方法新实例，天然隔离）。 */
    private final java.util.Map<Long, java.util.List<Long>> chainEntryIdsByAgent = new java.util.HashMap<>();

    /** 整表保存 agent 某模式的自有链（成员顺序即链序）。 */
    private void saveAgentOwnChain(
            String token, long agentId, String mode, java.util.List<Long> entryIds) throws Exception {
        ObjectNode body = MAPPER.createObjectNode();
        var ids = body.putArray("entryIds");
        for (Long entryId : entryIds) {
            ids.add(entryId);
        }
        mockMvc.perform(put("/api/admin/agents/" + agentId + "/ai/chain/" + mode)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(status().isOk());
    }

    /**
     * 一次性夹具：把给定入口按各自的模式写进 agent 对应模式的自有链
     * （内联建入口的用例用；混模式调用按入口 mode 分组、组内保序）。
     */
    private void givenAgentChain(String token, long agentId, long... entryIds) throws Exception {
        java.util.Map<String, java.util.List<Long>> byMode = new java.util.LinkedHashMap<>();
        for (long entryId : entryIds) {
            AdminAiModelEntryEntity entry = modelEntryMapper.selectById(entryId);
            String mode = entry == null || entry.getMode() == null || entry.getMode().isBlank()
                    ? "KEY"
                    : entry.getMode().trim().toUpperCase(java.util.Locale.ROOT);
            byMode.computeIfAbsent(mode, key -> new java.util.ArrayList<>()).add(entryId);
        }
        for (var group : byMode.entrySet()) {
            saveAgentOwnChain(token, agentId, group.getKey(), group.getValue());
        }
    }

    private long createSite(String token) throws Exception {
        ObjectNode body = MAPPER.createObjectNode();
        body.put("agentCode", "ai_" + Long.toHexString(System.nanoTime()));
        body.put("agentName", "AI Agent");
        body.put("agentType", "CAKE");
        MvcResult created = mockMvc.perform(post("/api/admin/agents")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(MAPPER.writeValueAsString(body)))
                .andExpect(status().isOk())
                .andReturn();
        return MAPPER.readTree(created.getResponse().getContentAsString()).path("data").path("id").asLong();
    }

    private long insertConversation(long agentId, String title) {
        AdminAiConversationEntity conversation = new AdminAiConversationEntity();
        conversation.setAgentId(agentId);
        conversation.setAgentUserId(1L);
        conversation.setTitle(title);
        conversation.setLastMessageAt(OffsetDateTime.now(ZoneOffset.UTC));
        conversationMapper.insert(conversation);

        AdminAiMessageEntity user = new AdminAiMessageEntity();
        user.setConversationId(conversation.getId());
        user.setAgentId(agentId);
        user.setRole(AdminAiMessageEntity.ROLE_USER);
        user.setContent(title);
        messageMapper.insert(user);

        AdminAiMessageEntity assistant = new AdminAiMessageEntity();
        assistant.setConversationId(conversation.getId());
        assistant.setAgentId(agentId);
        assistant.setRole(AdminAiMessageEntity.ROLE_ASSISTANT);
        assistant.setContent("ok");
        assistant.setAgentMeta("{\"usage\":{\"requests\":2,\"toolCalls\":1,\"inputTokens\":30,\"outputTokens\":5},"
                + "\"tools\":[{\"name\":\"list_todos\",\"ok\":true}],\"skillsApplied\":[\"orchestration\"],\"x\":1}");
        messageMapper.insert(assistant);
        return conversation.getId();
    }
}
