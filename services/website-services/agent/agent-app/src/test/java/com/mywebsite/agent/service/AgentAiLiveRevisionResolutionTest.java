package com.mywebsite.agent.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.mywebsite.agent.dto.AgentPromptProfile;
import com.mywebsite.agent.dto.AgentRunMeta;
import com.mywebsite.agent.dto.AgentRuntimeBundle;
import com.mywebsite.agent.dto.AgentRuntimeBundleCodec;
import com.mywebsite.agent.dto.AgentMcpSelection;
import com.mywebsite.agent.service.AgentAiConversationService.ChatPreparation;
import com.mywebsite.agent.testsupport.AbstractAgentSpringBootTest;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 拍板 B：Portal prepare 读 live；无 live 回退工作副本。Admin Preview 路径不在本类覆盖。
 */
class AgentAiLiveRevisionResolutionTest extends AbstractAgentSpringBootTest {

    @Autowired
    private AgentAiConversationService conversationService;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void withoutLiveRevisionUsesWorkingCopy() {
        long agentId = insertAgent(9201, "working prompt", "0.50", "[\"skill-work\"]");

        ChatPreparation preparation = conversationService.prepare(agentId, 200L, null);

        assertThat(preparation.promptProfile())
                .isEqualTo(new AgentPromptProfile("working prompt", 0.5d));
        assertThat(preparation.defaultSkills()).containsExactly("skill-work");
        // 刀 12：无 live → 归属工作副本（无修订号、不记 hash）。
        assertThat(preparation.bundle()).isEqualTo(AgentRunMeta.Bundle.workingCopy());
    }

    @Test
    void withLiveRevisionIgnoresDirtyWorkingCopy() {
        long agentId = insertAgent(9202, "dirty working", "0.90", "[\"skill-dirty\"]");
        AgentRuntimeBundle liveBundle = new AgentRuntimeBundle(
                "live prompt",
                new BigDecimal("0.20"),
                null,
                List.of("skill-live"),
                List.of(),
                List.of(),
                AgentMcpSelection.inherit(),
                List.of());
        insertLiveRevision(agentId, 1, liveBundle);

        jdbcTemplate.update(
                "UPDATE agent SET prompt_system_prompt = 'dirty working', default_skill_ids = '[\"skill-dirty\"]'"
                        + " WHERE id = ?",
                agentId);

        ChatPreparation preparation = conversationService.prepare(agentId, 200L, null);

        assertThat(preparation.promptProfile())
                .isEqualTo(new AgentPromptProfile("live prompt", 0.2d));
        assertThat(preparation.defaultSkills()).containsExactly("skill-live");
        // 刀 12：有 live → 归属 LIVE + 修订号 + 快照 hash，不受工作副本脏改影响。
        assertThat(preparation.bundle())
                .isEqualTo(AgentRunMeta.Bundle.live(1, AgentRuntimeBundleCodec.contentHash(liveBundle)));
    }

    /** 刀 13 set-live：只把指针从 r2 切回 r1（admin 侧唯一写入），Portal 下一轮 prepare 即解析 r1。 */
    @Test
    void prepareFollowsLivePointerAfterSwitchBackToEarlierRevision() {
        long agentId = insertAgent(9203, "working prompt", "0.50", "[\"skill-work\"]");
        AgentRuntimeBundle r1 = new AgentRuntimeBundle(
                "r1 prompt",
                new BigDecimal("0.10"),
                null,
                List.of("skill-r1"),
                List.of(),
                List.of(),
                AgentMcpSelection.inherit(),
                List.of());
        AgentRuntimeBundle r2 = new AgentRuntimeBundle(
                "r2 prompt",
                new BigDecimal("0.80"),
                null,
                List.of("skill-r2"),
                List.of(),
                List.of(),
                AgentMcpSelection.inherit(),
                List.of());
        insertLiveRevision(agentId, 1, r1);
        insertLiveRevision(agentId, 2, r2);
        assertThat(conversationService.prepare(agentId, 200L, null).bundle())
                .isEqualTo(AgentRunMeta.Bundle.live(2, AgentRuntimeBundleCodec.contentHash(r2)));

        Long r1Id = jdbcTemplate.queryForObject(
                "SELECT id FROM agent_ai_published_revision WHERE agent_id = ? AND revision_no = 1",
                Long.class,
                agentId);
        jdbcTemplate.update(
                "UPDATE agent SET live_revision_id = ?, live_revision_no = 1 WHERE id = ?", r1Id, agentId);

        ChatPreparation preparation = conversationService.prepare(agentId, 200L, null);

        assertThat(preparation.promptProfile()).isEqualTo(new AgentPromptProfile("r1 prompt", 0.1d));
        assertThat(preparation.defaultSkills()).containsExactly("skill-r1");
        assertThat(preparation.bundle())
                .isEqualTo(AgentRunMeta.Bundle.live(1, AgentRuntimeBundleCodec.contentHash(r1)));
    }

    private long insertAgent(int tag, String prompt, String temperature, String skillsJson) {
        jdbcTemplate.update(
                "INSERT INTO agent (id, agent_code, agent_name, prompt_system_prompt, prompt_temperature,"
                        + " default_skill_ids) VALUES (?, ?, ?, ?, ?, ?)",
                tag,
                "live-test-" + tag,
                "Live 测试 " + tag,
                prompt,
                temperature == null ? null : new BigDecimal(temperature),
                skillsJson);
        return tag;
    }

    private void insertLiveRevision(long agentId, int revisionNo, AgentRuntimeBundle bundle) {
        String json = AgentRuntimeBundleCodec.toCanonicalJson(bundle);
        String hash = AgentRuntimeBundleCodec.contentHash(bundle);
        org.springframework.jdbc.support.GeneratedKeyHolder keyHolder =
                new org.springframework.jdbc.support.GeneratedKeyHolder();
        jdbcTemplate.update(
                connection -> {
                    java.sql.PreparedStatement ps = connection.prepareStatement(
                            "INSERT INTO agent_ai_published_revision"
                                    + " (agent_id, revision_no, snapshot_json, snapshot_schema_version, content_hash)"
                                    + " VALUES (?, ?, ?, ?, ?)",
                            new String[] {"id"});
                    ps.setLong(1, agentId);
                    ps.setInt(2, revisionNo);
                    ps.setString(3, json);
                    ps.setInt(4, AgentRuntimeBundle.SCHEMA_VERSION);
                    ps.setString(5, hash);
                    return ps;
                },
                keyHolder);
        long revisionId = keyHolder.getKey().longValue();
        jdbcTemplate.update(
                "UPDATE agent SET live_revision_id = ?, live_revision_no = ? WHERE id = ?",
                revisionId,
                revisionNo,
                agentId);
    }
}
