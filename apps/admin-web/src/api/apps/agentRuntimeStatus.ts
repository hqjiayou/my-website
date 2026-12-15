import { aiApi } from '@/api/apps/aiApi'
import { agentApi } from '@/api/apps/agentApi'
import type { AgentRuntimeStatus } from '@/types/site'

/**
 * 由现有 REAL API 推导 Agent 概览指标（非独立 runtime-status 端点）。
 * Content / Appearance 已下线；checklist 不再含 theme / homeContent。
 */
export async function deriveAgentRuntimeStatus(agentId: number): Promise<AgentRuntimeStatus> {
  const site = await agentApi.getSite(agentId)
  const promptConfig = await aiApi.getAgentPromptConfig(agentId).catch(() => null)

  return {
    agentId,
    visitCountToday: null,
    aiConversationCountToday: null,
    publishChecklist: {
      basicInfo: Boolean(site.agentName?.trim() && site.agentCode?.trim()),
      domain: Boolean(site.defaultDomain?.trim()),
      aiConfig:
        promptConfig != null &&
        (promptConfig.promptTemplateId != null ||
          Boolean(promptConfig.systemPrompt?.trim()) ||
          promptConfig.temperature != null),
    },
  }
}
