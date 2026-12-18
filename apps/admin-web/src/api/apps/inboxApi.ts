/**
 * V6 值班台后端 API（G1 聚合 / G3 处置 / G5 审计）：/admin/inbox/*
 */
import { httpClient } from '@/utils/http/axios'
import type { HttpMessageBody } from '@/types/rbac'

import { unwrapData } from '@/utils/http/unwrap'

export interface InboxAgentFacts {
  agentId: number
  agentName: string
  status: string
  conversations24h: number
  failedTurns24h: number
  lastFailedAt: string | null
  pendingLessons: number
  lastActiveAt: string | null
  liveRevisionNo: number | null
}

export interface InboxFailedRun {
  agentId: number
  agentName: string | null
  conversationId: number
  failedTurns: number
  lastFailedAt: string
  /** 最新失敗輪次消息 id：失敗事件標識 + 精確深鏈（#298 UoW-2）；舊後端缺省。 */
  lastFailedMessageId?: number | null
}

export interface InboxAttention {
  facts: InboxAgentFacts[]
  failedRuns: InboxFailedRun[]
  fetchedAt: string
}

export interface InboxDisposition {
  itemKey: string
  dismissedUntil: string | null
}

export interface AgentProbeDto {
  id: number | null
  question: string
  kind: 'functional' | 'refusal'
  expectContains: string | null
  lastStatus: string | null
  lastAnswer: string | null
  lastRunAt: string | null
}

export interface AgentProbeSet {
  probes: AgentProbeDto[]
  /** 是否曾初始化：false=从未设置（可用默认集），true 且 probes 空=已清空（不得复活默认集）。 */
  initialized: boolean
  /** 并发前置 token：整表替换须带 baseSyncToken，过期服务端 409。 */
  syncToken: number
}

export const inboxApi = {
  listProbes(agentId: number): Promise<AgentProbeSet> {
    return httpClient
      .get<HttpMessageBody<AgentProbeSet>>(`/admin/agents/${agentId}/probes`)
      .then(unwrapData)
  },
  replaceProbes(
    agentId: number,
    probes: AgentProbeDto[],
    baseSyncToken: number,
  ): Promise<AgentProbeSet> {
    return httpClient
      .put<HttpMessageBody<AgentProbeSet>, { probes: AgentProbeDto[]; baseSyncToken: number }>(
        `/admin/agents/${agentId}/probes`,
        { probes, baseSyncToken },
      )
      .then(unwrapData)
  },
  attention(): Promise<InboxAttention> {
    return httpClient.get<HttpMessageBody<InboxAttention>>('/admin/inbox/attention').then(unwrapData)
  },
  listDispositions(): Promise<InboxDisposition[]> {
    return httpClient
      .get<HttpMessageBody<InboxDisposition[]>>('/admin/inbox/dispositions')
      .then(unwrapData)
  },
  upsertDisposition(itemKey: string, dismissedUntil: string | null): Promise<InboxDisposition> {
    return httpClient
      .post<HttpMessageBody<InboxDisposition>, { itemKey: string; dismissedUntil: string | null }>(
        '/admin/inbox/dispositions',
        { itemKey, dismissedUntil },
      )
      .then(unwrapData)
  },
  deleteDisposition(itemKey: string): Promise<void> {
    return httpClient
      .delete<HttpMessageBody<void>>(`/admin/inbox/dispositions?itemKey=${encodeURIComponent(itemKey)}`)
      .then(unwrapData)
  },
  recordAudit(action: string, detail: string): Promise<unknown> {
    return httpClient
      .post<HttpMessageBody<unknown>, { action: string; detail: string }>('/admin/inbox/audit', {
        action,
        detail,
      })
      .then(unwrapData)
  },
}
