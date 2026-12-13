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
