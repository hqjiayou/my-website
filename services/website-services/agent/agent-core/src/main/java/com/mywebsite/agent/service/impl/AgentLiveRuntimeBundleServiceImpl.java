package com.mywebsite.agent.service.impl;

import com.mywebsite.agent.dto.AgentRuntimeBundle;
import com.mywebsite.agent.dto.AgentRuntimeBundleCodec;
import com.mywebsite.agent.entity.AgentAiPublishedRevisionEntity;
import com.mywebsite.agent.entity.AgentEntity;
import com.mywebsite.agent.mapper.AgentAiPublishedRevisionMapper;
import com.mywebsite.agent.mapper.AgentMapper;
import com.mywebsite.agent.service.AgentLiveRuntimeBundleService;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class AgentLiveRuntimeBundleServiceImpl implements AgentLiveRuntimeBundleService {

    private static final Logger log = LoggerFactory.getLogger(AgentLiveRuntimeBundleServiceImpl.class);

    private final AgentMapper agentMapper;
    private final AgentAiPublishedRevisionMapper revisionMapper;

    public AgentLiveRuntimeBundleServiceImpl(
            AgentMapper agentMapper, AgentAiPublishedRevisionMapper revisionMapper) {
        this.agentMapper = agentMapper;
        this.revisionMapper = revisionMapper;
    }

    @Override
    public Optional<AgentRuntimeBundle> findLiveBundle(long agentId) {
        try {
            AgentEntity agent = agentMapper.selectById(agentId);
            if (agent == null || agent.getLiveRevisionId() == null) {
                return Optional.empty();
            }
            AgentAiPublishedRevisionEntity revision = revisionMapper.selectById(agent.getLiveRevisionId());
            if (revision == null || !Long.valueOf(agentId).equals(revision.getAgentId())) {
                log.warn(
                        "agent {} live_revision_id {} missing or mismatched; falling back to working copy",
                        agentId,
                        agent.getLiveRevisionId());
                return Optional.empty();
            }
            return Optional.of(AgentRuntimeBundleCodec.parse(revision.getSnapshotJson()));
        } catch (RuntimeException ex) {
            log.warn("live revision lookup failed for agent {}; falling back to working copy", agentId, ex);
            return Optional.empty();
        }
    }
}
