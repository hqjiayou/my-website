package com.mywebsite.admin.service.impl;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

import com.mywebsite.admin.dto.AdminAiModelEntryDtos.AdminAiModelEntryDto;
import com.mywebsite.admin.constant.AdminAiModelChannelConstants.ChannelType;
import com.mywebsite.admin.dto.AdminAiModelEntryDtos.AdminAiModelEntryWriteRequest;
import com.mywebsite.admin.entity.AdminAiModelChannelEntity;
import com.mywebsite.admin.entity.AdminAiModelEntryEntity;
import com.mywebsite.admin.mapper.AdminAiModelChannelMapper;
import com.mywebsite.admin.mapper.AdminAiModelEntryMapper;
import com.mywebsite.agent.dto.AgentModelSelection;
import com.mywebsite.agent.service.AgentEmbeddingClassService;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import com.mywebsite.infra.crypto.ModelEntryCipher;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

/**
 * 对话生效链（Issue #210 UoW-7 起、#214 UoW-3 内置化）：链由 agent 自有链
 * 决定——按模式名单序取启用成员，名单首位作主用（#249 甲，不看 defaultEntry），
 * 其后按名单序备援；坏主用整链不启用。夹具以 {@link #givenChainMembers} 声明各模式成员
 * （入口未标 mode 按 KEY 归属；entry 的第二参数来源标注自 UoW-7 起不再参与
 * 组链、仅留痕）。与平台化前旧链的逐条等价由
 * {@link AdminAiChainPresetEquivalenceTest} 钉死。
 */
@ExtendWith(MockitoExtension.class)
class AdminAiModelEntryServiceImplTest {

    @Mock
    private AdminAiModelEntryMapper modelEntryMapper;

    @Mock
    private AdminAiModelChannelMapper channelMapper;

    @Mock
    private ModelEntryCipher cipher;

    @Mock
    private AgentEmbeddingClassService embeddingClassService;

    @Mock
    private com.mywebsite.admin.service.AdminAiChainPresetService chainPresetService;

    private AdminAiModelEntryServiceImpl service;

    @BeforeEach
    void setUp() {
        service = new AdminAiModelEntryServiceImpl(
                modelEntryMapper, channelMapper, cipher, embeddingClassService, chainPresetService);
        // 无默认入口的用例走不到解密，stub 放宽避免 strict stub 误报
        lenient().when(cipher.decrypt(any())).thenAnswer(invocation -> {
            String raw = invocation.getArgument(0);
            return raw != null && raw.startsWith("enc:") ? raw.substring(4) : raw;
        });
    }

    /**
     * 声明 agent 的自有链成员（参数顺序即名单序）：桩按入口 mode 拆分——
     * {@code ownChainEntryIds} 被以具体模式调用时只回该模式成员，整链（null）
     * 回 KEY 名单＋CLI 名单，与服务实现的整链定义一致。
     */
    private void givenChainMembers(long agentId, List<AdminAiModelEntryEntity> members) {
        lenient()
                .when(chainPresetService.ownChainEntryIds(org.mockito.ArgumentMatchers.eq(agentId), any()))
                .thenAnswer(invocation -> {
                    String mode = invocation.getArgument(1);
                    return members.stream()
                            .filter(member -> mode == null
                                    || mode.equalsIgnoreCase(
                                            member.getMode() == null || member.getMode().isBlank()
                                                    ? "KEY"
                                                    : member.getMode().trim()))
                            .map(AdminAiModelEntryEntity::getId)
                            .toList();
                });
        lenient().when(modelEntryMapper.selectBatchIds(any())).thenReturn(members);
    }

    private static AdminAiModelEntryEntity entry(long id, Long sourceAgentId, String spec, boolean isDefault) {
        AdminAiModelEntryEntity entry = new AdminAiModelEntryEntity();
        entry.setId(id);
        entry.setSourceAgentId(sourceAgentId);
        entry.setModelSpec(spec);
        entry.setApiKey("enc:key-" + id);
        entry.setEnabled(true);
        entry.setDefaultEntry(isDefault);
        return entry;
    }

    private static List<String> specs(List<AgentModelSelection> chain) {
        return chain.stream().map(AgentModelSelection::spec).toList();
    }

    // 嵌入类自 Issue #126 UoW-2 起改读登记：本类只委托 agent-core 共享服务，
    // 类的选择/合并/dedupe/物化语义由 AgentEmbeddingClassServiceImplTest 钉死；
    // 这里只钉委托本身（顺序即登记序，消费方取首元的口径在知识服务侧钉死）。
    // 单值接口 embeddingSelection 已于 UoW-5 退役删除。
    @Test
    void embeddingClassesForSpaceDelegateToRegistrationService() {
        List<AgentModelSelection> registered =
                List.of(
                        new AgentModelSelection(
                                "google:gemini-3-flash-preview", "key-5", null, "google:gemini-embedding-001"),
                        new AgentModelSelection("openai:chat", "key-9", null, "openai:text-embedding-3-small"));
        when(embeddingClassService.embeddingClassesForSpace(10L)).thenReturn(registered);

        assertThat(service.embeddingClassesForSpace(10L)).isSameAs(registered);
    }

    @Test
    void embeddingClassesForSpaceIsEmptyWhenNoRegisteredClasses() {
        when(embeddingClassService.embeddingClassesForSpace(10L)).thenReturn(List.of());

        assertThat(service.embeddingClassesForSpace(10L)).isEmpty();
    }

    @Test
    void chainStripsEmbeddingSpecFromCliEntry() {
        AdminAiModelEntryEntity cli = entry(2L, 10L, "openai:gpt", true);
        cli.setMode("CLI");
        cli.setEmbeddingSpec("google:gemini-embedding-001");
        givenChainMembers(10L, List.of(cli));

        List<AgentModelSelection> chain = service.selectionChain(10L);
        assertThat(chain).hasSize(1);
        assertThat(chain.get(0).embeddingSpec()).isNull();
    }

    @Test
    void chainFollowsOwnChainOrderWithPrimaryFirst() {
        // 名单序即组链序：首位为主用（#249 甲），其后按名单序备援
        givenChainMembers(
                10L,
                List.of(
                        entry(3L, 10L, "google:agent-default", true),
                        entry(4L, 10L, "openai:agent-alt", false),
                        entry(1L, null, "google:global-default", true),
                        entry(2L, null, "anthropic:global-alt", false)));

        List<AgentModelSelection> chain = service.selectionChain(10L);

        assertThat(specs(chain))
                .containsExactly(
                        "google:agent-default", "openai:agent-alt", "google:global-default", "anthropic:global-alt");
        assertThat(chain.get(0).apiKey()).isEqualTo("key-3");
    }

    @Test
    void currentSelectionReturnsChainHead() {
        givenChainMembers(
                10L,
                List.of(
                        entry(3L, 10L, "google:agent-default", true),
                        entry(1L, null, "google:global-default", true)));

        assertThat(service.currentSelection(10L).spec()).isEqualTo("google:agent-default");
    }

    @Test
    void chainKeepsListOrderWhenHeadIsNonDefault() {
        givenChainMembers(
                10L,
                List.of(
                        entry(4L, 10L, "openai:agent-alt", false),
                        entry(1L, null, "google:global-default", true),
                        entry(2L, null, "anthropic:global-alt", false)));

        List<AgentModelSelection> chain = service.selectionChain(10L);

        assertThat(specs(chain))
                .containsExactly("openai:agent-alt", "google:global-default", "anthropic:global-alt");
        assertThat(chain.get(0).apiKey()).isEqualTo("key-4");
    }

    @Test
    void chainAllowsAllNonDefaultMembers() {
        givenChainMembers(
                10L,
                List.of(
                        entry(4L, 10L, "openai:agent-alt", false),
                        entry(2L, null, "anthropic:global-alt", false)));

        List<AgentModelSelection> chain = service.selectionChain(10L);
        assertThat(specs(chain)).containsExactly("openai:agent-alt", "anthropic:global-alt");
        assertThat(service.currentSelection(10L).spec()).isEqualTo("openai:agent-alt");
    }

    @Test
    void chainIsEmptyWhenAgentHasNoOwnChain() {
        lenient()
                .when(chainPresetService.ownChainEntryIds(
                        org.mockito.ArgumentMatchers.eq(10L), any()))
                .thenReturn(List.of());

        assertThat(service.selectionChain(10L)).isEmpty();
        assertThat(service.currentSelection(10L)).isNull();
    }

    @Test
    void chainIsEmptyWhenPrimaryKeyUndecryptable() {
        when(cipher.decrypt("enc:key-3")).thenReturn("");
        givenChainMembers(
                10L,
                List.of(
                        entry(3L, 10L, "google:agent-default", true),
                        entry(4L, 10L, "openai:agent-alt", false),
                        entry(1L, null, "google:global-default", true)));

        // 主用坏掉时备援不得顶上，整链不启用
        assertThat(service.selectionChain(10L)).isEmpty();
    }

    @Test
    void chainStaysInsideTheRequestedMode() {
        AdminAiModelEntryEntity cli = entry(2L, 10L, "openai:muse-wonder-1.0", true);
        cli.setMode("CLI");
        AdminAiModelEntryEntity key = entry(1L, null, "google:gemini-3-flash-preview", true);
        key.setMode("KEY");
        givenChainMembers(10L, List.of(cli, key));

        assertThat(specs(service.selectionChain(10L, "CLI"))).containsExactly("openai:muse-wonder-1.0");
        assertThat(specs(service.selectionChain(10L, "key"))).containsExactly("google:gemini-3-flash-preview");
    }

    @Test
    void chainRejectsUnknownMode() {
        assertThatThrownBy(() -> service.selectionChain(10L, "BOGUS")).isInstanceOf(BusinessException.class);
    }

    @Test
    void chainSkipsUndecryptableFallbacks() {
        when(cipher.decrypt("enc:key-4")).thenReturn("");
        givenChainMembers(
                10L,
                List.of(
                        entry(3L, 10L, "google:agent-default", true),
                        entry(4L, 10L, "openai:agent-alt", false),
                        entry(1L, null, "google:global-default", true)));

        assertThat(specs(service.selectionChain(10L)))
                .containsExactly("google:agent-default", "google:global-default");
    }

    @Test
    void chainSkipsDisabledAndMissingMembers() {
        AdminAiModelEntryEntity disabled = entry(4L, 10L, "openai:agent-alt", false);
        disabled.setEnabled(false);
        // 自有链含已删除成员 99：批量查询不返回它（@TableLogic），组链按缺失跳过；
        // 停用成员 4 在结果里但被启用过滤挡下
        lenient()
                .when(chainPresetService.ownChainEntryIds(
                        org.mockito.ArgumentMatchers.eq(10L), any()))
                .thenReturn(List.of(3L, 4L, 99L, 1L));
        when(modelEntryMapper.selectBatchIds(any()))
                .thenReturn(
                        List.of(
                                entry(3L, 10L, "google:agent-default", true),
                                disabled,
                                entry(1L, null, "google:global-default", true)));

        assertThat(specs(service.selectionChain(10L)))
                .containsExactly("google:agent-default", "google:global-default");
    }

    @Test
    void normalizeModeDefaultsToKeyAndAcceptsCli() {
        assertThat(AdminAiModelEntryServiceImpl.normalizeMode(null)).isEqualTo("KEY");
        assertThat(AdminAiModelEntryServiceImpl.normalizeMode(" ")).isEqualTo("KEY");
        assertThat(AdminAiModelEntryServiceImpl.normalizeMode(" cli ")).isEqualTo("CLI");
        assertThat(AdminAiModelEntryServiceImpl.normalizeMode("key")).isEqualTo("KEY");
    }

    @Test
    void normalizeModeRejectsUnknown() {
        assertThatThrownBy(() -> AdminAiModelEntryServiceImpl.normalizeMode("BOGUS"))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void normalizeAliasBlankReturnsNull() {
        assertThat(AdminAiModelEntryServiceImpl.normalizeAlias(null)).isNull();
        assertThat(AdminAiModelEntryServiceImpl.normalizeAlias("   ")).isNull();
    }

    @Test
    void normalizeAliasTrimsAndLowercases() {
        assertThat(AdminAiModelEntryServiceImpl.normalizeAlias(" Gpt-4o_Mini ")).isEqualTo("gpt-4o_mini");
    }

    @Test
    void normalizeAliasRejectsInvalidFormat() {
        assertThatThrownBy(() -> AdminAiModelEntryServiceImpl.normalizeAlias("A"))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> AdminAiModelEntryServiceImpl.normalizeAlias("-leading-dash"))
                .isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> AdminAiModelEntryServiceImpl.normalizeAlias("has space"))
                .isInstanceOf(BusinessException.class);
    }

    private AdminAiModelChannelEntity givenChannel(long id, ChannelType type) {
        AdminAiModelChannelEntity channel = new AdminAiModelChannelEntity();
        channel.setId(id);
        channel.setChannelType(type.name());
        channel.setDisplayName(type.label());
        channel.setApiKey("enc:channel-key-" + id);
        channel.setBaseUrl(type.oauth() ? "http://proxy/v1" : null);
        lenient().when(channelMapper.selectById(id)).thenReturn(channel);
        return channel;
    }

    private static AdminAiModelEntryWriteRequest write(Long channelId, String spec, boolean asDefault, String alias) {
        return new AdminAiModelEntryWriteRequest(channelId, "Display", spec, null, true, asDefault, 0, alias);
    }

    private ArgumentCaptor<AdminAiModelEntryEntity> captureInsert(long newId) {
        ArgumentCaptor<AdminAiModelEntryEntity> captor = ArgumentCaptor.forClass(AdminAiModelEntryEntity.class);
        when(modelEntryMapper.insert(captor.capture()))
                .thenAnswer(invocation -> {
                    captor.getValue().setId(newId);
                    return 1;
                });
        lenient().when(modelEntryMapper.selectById(newId)).thenAnswer(invocation -> captor.getValue());
        return captor;
    }

    @Test
    void createEntryRejectsAliasAlreadyTakenByAnotherEntry() {
        givenChannel(7L, ChannelType.GEMINI_API);
        when(modelEntryMapper.selectCount(any())).thenReturn(1L);

        assertThatThrownBy(() -> service.createEntry(write(7L, "gemini-3-flash-preview", false, "taken-alias")))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void createEntryStopsWritingAgentScope() {
        // 平台化后新建入口：agent_id 停写、无来源标注，不再校验任何 agent 存在性。
        givenChannel(7L, ChannelType.GEMINI_API);
        ArgumentCaptor<AdminAiModelEntryEntity> captor = captureInsert(42L);

        AdminAiModelEntryDto dto = service.createEntry(write(7L, "google:gemini-3-flash-preview", false, null));

        assertThat(captor.getValue().getAgentId()).isNull();
        assertThat(captor.getValue().getSourceAgentId()).isNull();
        assertThat(dto.sourceAgentId()).isNull();
    }

    @Test
    void createEntryTakesCredentialsAndModeFromChannelAndCompletesSpecPrefix() {
        givenChannel(7L, ChannelType.ANTHROPIC_API);
        ArgumentCaptor<AdminAiModelEntryEntity> captor = captureInsert(42L);

        AdminAiModelEntryDto dto = service.createEntry(write(7L, "claude-sonnet-5-5", false, null));

        AdminAiModelEntryEntity saved = captor.getValue();
        assertThat(saved.getChannelId()).isEqualTo(7L);
        assertThat(saved.getModelSpec()).isEqualTo("anthropic:claude-sonnet-5-5");
        assertThat(saved.getApiKey()).isEqualTo("enc:channel-key-7");
        assertThat(saved.getMode()).isEqualTo("KEY");
        assertThat(dto.channelId()).isEqualTo(7L);
    }

    @Test
    void createEntryKeepsColonInsideModelIdForOpenAiCompatibleChannel() {
        givenChannel(7L, ChannelType.OPENAI_API);
        ArgumentCaptor<AdminAiModelEntryEntity> captor = captureInsert(42L);

        service.createEntry(write(7L, "llama3:8b", false, null));

        assertThat(captor.getValue().getModelSpec()).isEqualTo("openai:llama3:8b");
    }

    @Test
    void createEntryRejectsSpecOfAnotherProtocol() {
        givenChannel(7L, ChannelType.OPENAI_API);

        assertThatThrownBy(() -> service.createEntry(write(7L, "anthropic:claude-x", false, null)))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void embeddingSpecMustMatchChannelProtocol() {
        givenChannel(7L, ChannelType.OPENAI_API);
        ArgumentCaptor<AdminAiModelEntryEntity> captor = captureInsert(42L);

        AdminAiModelEntryDto dto = service.createEntry(new AdminAiModelEntryWriteRequest(
                7L, "Display", "gpt-5.5", "text-embedding-3-small", true, false, null, null));
        assertThat(captor.getValue().getEmbeddingSpec()).isEqualTo("openai:text-embedding-3-small");
        assertThat(dto.embeddingSpec()).isEqualTo("openai:text-embedding-3-small");

        assertThatThrownBy(() -> service.createEntry(new AdminAiModelEntryWriteRequest(
                        7L, "Display", "gpt-5.5", "google:text-embedding-004", true, false, null, null)))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void createEntryRejectsOauthChannel() {
        // OAuth 通道的条目只由 CLI 同步生成，人工不能往里加模型。
        givenChannel(3L, ChannelType.CODEX_OAUTH);

        assertThatThrownBy(() -> service.createEntry(write(3L, "gpt-5.5", false, null)))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void createEntryRejectsChannelWithoutUsableKey() {
        AdminAiModelChannelEntity channel = givenChannel(7L, ChannelType.OPENAI_API);
        channel.setApiKey(null);

        assertThatThrownBy(() -> service.createEntry(write(7L, "gpt-5.5", false, null)))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void createEntryRejectsMissingChannel() {
        assertThatThrownBy(() -> service.createEntry(write(null, "gpt-5.5", false, null)))
                .isInstanceOfSatisfying(
                        BusinessException.class,
                        ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.BAD_REQUEST.getCode()));
    }

    @Test
    void updateEntryWithoutChannelKeepsLegacyCredentialsAndMode() {
        AdminAiModelEntryEntity target = entry(5L, null, "vendor:old-model", false);
        target.setDisplayName("Old display");
        target.setBaseUrl("https://legacy.example/v1");
        target.setMode("KEY");
        when(modelEntryMapper.selectById(5L)).thenReturn(target);
        when(modelEntryMapper.updateById(any(AdminAiModelEntryEntity.class))).thenReturn(1);

        AdminAiModelEntryDto dto = service.updateEntry(5L, write(null, "vendor:new-model", false, null));

        assertThat(target.getApiKey()).isEqualTo("enc:key-5");
        assertThat(target.getBaseUrl()).isEqualTo("https://legacy.example/v1");
        assertThat(target.getMode()).isEqualTo("KEY");
        assertThat(target.getDisplayName()).isEqualTo("Display");
        assertThat(target.getModelSpec()).isEqualTo("vendor:new-model");
        assertThat(dto.channelId()).isNull();
    }

    @Test
    void updateEntryWithChannelRejectsMissingChannelInRequest() {
        AdminAiModelEntryEntity target = entry(5L, null, "openai:gpt-5.5", false);
        target.setChannelId(7L);
        target.setMode("KEY");
        when(modelEntryMapper.selectById(5L)).thenReturn(target);

        assertThatThrownBy(() -> service.updateEntry(5L, write(null, "openai:gpt-5.5", false, null)))
                .isInstanceOfSatisfying(
                        BusinessException.class,
                        ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.BAD_REQUEST.getCode()));
    }

    @Test
    void updateEntryAsDefaultClearsOldDefaultInSameSourceAndModeGroupOnly() {
        // 默认位互斥口径（Issue #216 UoW-3 钉死）：更新时把目标标为默认，服务层须在
        // 同一事务内清掉同「来源 × 模式」组的旧默认；异模式、同模式异来源的默认不受影响。
        AdminAiModelEntryEntity oldGroupDefault = entry(1L, null, "google:old-default", true);
        oldGroupDefault.setMode("KEY");
        AdminAiModelEntryEntity otherModeDefault = entry(2L, null, "openai:cli-default", true);
        otherModeDefault.setMode("CLI");
        AdminAiModelEntryEntity otherSourceDefault = entry(3L, 10L, "google:agent-default", true);
        otherSourceDefault.setMode("KEY");
        AdminAiModelEntryEntity target = entry(5L, null, "google:new-default", false);
        target.setMode("KEY");
        givenChannel(7L, ChannelType.GEMINI_API);

        lenient().when(modelEntryMapper.selectById(5L)).thenReturn(target);
        // DB 对 clearOtherDefaults 的「同来源 × 同模式 × 默认位」查询只会回同组旧默认；
        // 异组两条不落入该 wrapper 的过滤条件，不出现在结果里。
        when(modelEntryMapper.selectList(any())).thenReturn(List.of(oldGroupDefault));
        when(modelEntryMapper.updateById(any(AdminAiModelEntryEntity.class))).thenReturn(1);

        AdminAiModelEntryDto dto = service.updateEntry(5L, write(7L, "google:new-default", true, null));

        assertThat(dto.defaultEntry()).isTrue();
        assertThat(target.getDefaultEntry()).isTrue();
        assertThat(oldGroupDefault.getDefaultEntry()).isFalse();
        assertThat(otherModeDefault.getDefaultEntry()).isTrue();
        assertThat(otherSourceDefault.getDefaultEntry()).isTrue();
    }
}
