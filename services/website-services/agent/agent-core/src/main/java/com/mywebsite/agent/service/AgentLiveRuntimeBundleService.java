package com.mywebsite.agent.service;

import com.mywebsite.agent.dto.AgentRunMeta;
import com.mywebsite.agent.dto.AgentRuntimeBundle;
import com.mywebsite.agent.dto.AgentRuntimeBundleCodec;
import java.util.Optional;

/**
 * Portal 正式对话读 live 快照（拍板 B）。无 live 时返回 empty，调用方回退工作副本。
 */
public interface AgentLiveRuntimeBundleService {

    /** live 快照连同其修订号（Run 归属落库用）。 */
    record LiveBundle(AgentRuntimeBundle bundle, int revisionNo) {

        /** 本轮归属：来源 LIVE + 修订号 + 快照 contentHash（复用 Codec，不另写 hash）。 */
        public AgentRunMeta.Bundle toRunBundle() {
            return AgentRunMeta.Bundle.live(revisionNo, AgentRuntimeBundleCodec.contentHash(bundle));
        }
    }

    Optional<LiveBundle> findLive(long agentId);

    default Optional<AgentRuntimeBundle> findLiveBundle(long agentId) {
        return findLive(agentId).map(LiveBundle::bundle);
    }
}
