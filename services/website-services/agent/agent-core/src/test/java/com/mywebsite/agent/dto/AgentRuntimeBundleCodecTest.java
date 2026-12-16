package com.mywebsite.agent.dto;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.mywebsite.common.exception.BusinessException;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;

class AgentRuntimeBundleCodecTest {

    @Test
    void hashStableForSameBundle() {
        AgentRuntimeBundle bundle = sample();
        String hash1 = AgentRuntimeBundleCodec.contentHash(bundle);
        String hash2 = AgentRuntimeBundleCodec.contentHash(AgentRuntimeBundleCodec.parse(
                AgentRuntimeBundleCodec.toCanonicalJson(bundle)));
        assertThat(hash1).isEqualTo(hash2).hasSize(64);
    }

    @Test
    void parseRejectsUnknownRootKey() {
        assertThatThrownBy(() -> AgentRuntimeBundleCodec.parse(
                        "{\"systemPrompt\":null,\"temperature\":null,\"promptTemplateId\":null,"
                                + "\"defaultSkillIds\":[],\"chainKeyEntryIds\":[],\"chainCliEntryIds\":[],"
                                + "\"mcp\":{\"mode\":\"INHERIT\",\"serverNames\":[]},"
                                + "\"knowledgeBaseIds\":[],\"appearance\":{}}"))
                .isInstanceOf(BusinessException.class);
    }

    @Test
    void defaultMemoryModeKeepsLegacyCanonicalJsonAndHash() {
        // V4 BE-2c hash 陷阱：默认 ON 不得改变存量快照的规范 JSON 与 hash
        // V81 之前的规范 JSON（逐字）
        String legacyJson = "{\"systemPrompt\":\"hi\",\"temperature\":\"0.7\",\"promptTemplateId\":9,"
                + "\"defaultSkillIds\":[\"a\",\"b\"],\"chainKeyEntryIds\":[1,2],\"chainCliEntryIds\":[3],"
                + "\"mcp\":{\"mode\":\"CUSTOM\",\"serverNames\":[\"fs\"]},\"knowledgeBaseIds\":[10,20]}";
        assertThat(AgentRuntimeBundleCodec.toCanonicalJson(sample())).isEqualTo(legacyJson);
        AgentRuntimeBundle parsed = AgentRuntimeBundleCodec.parse(legacyJson);
        assertThat(parsed.memoryMode()).isEqualTo("ON");
        assertThat(AgentRuntimeBundleCodec.contentHash(parsed)).isEqualTo(AgentRuntimeBundleCodec.contentHash(sample()));
    }

    @Test
    void nonDefaultMemoryModeRoundTripsAndChangesHash() {
        AgentRuntimeBundle base = sample();
        AgentRuntimeBundle readOnly = new AgentRuntimeBundle(
                base.systemPrompt(), base.temperature(), base.promptTemplateId(), base.defaultSkillIds(),
                base.chainKeyEntryIds(), base.chainCliEntryIds(), base.mcp(), base.knowledgeBaseIds(), "READ_ONLY");
        String json = AgentRuntimeBundleCodec.toCanonicalJson(readOnly);
        assertThat(json).contains("\"memoryMode\":\"READ_ONLY\"");
        assertThat(AgentRuntimeBundleCodec.parse(json).memoryMode()).isEqualTo("READ_ONLY");
        assertThat(AgentRuntimeBundleCodec.contentHash(readOnly)).isNotEqualTo(AgentRuntimeBundleCodec.contentHash(base));
    }

    @Test
    void parseRejectsUnknownMemoryMode() {
        String json = AgentRuntimeBundleCodec.toCanonicalJson(sample());
        String bad = json.substring(0, json.length() - 1) + ",\"memoryMode\":\"SOMETIMES\"}";
        assertThatThrownBy(() -> AgentRuntimeBundleCodec.parse(bad)).isInstanceOf(BusinessException.class);
    }

    private static AgentRuntimeBundle sample() {
        return new AgentRuntimeBundle(
                "hi",
                new BigDecimal("0.70"),
                9L,
                List.of("a", "b"),
                List.of(1L, 2L),
                List.of(3L),
                new AgentMcpSelection("CUSTOM", List.of("fs")),
                List.of(10L, 20L));
    }
}
