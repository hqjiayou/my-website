package com.mywebsite.agent.service;

import com.mywebsite.agent.dto.AgentRuntimeBundle;
import java.util.Optional;

/**
 * Portal 正式对话读 live 快照（拍板 B）。无 live 时返回 empty，调用方回退工作副本。
 */
public interface AgentLiveRuntimeBundleService {

    Optional<AgentRuntimeBundle> findLiveBundle(long agentId);
}
