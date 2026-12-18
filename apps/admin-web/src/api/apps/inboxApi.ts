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
  /** 無 ai-conversation:list 時為 null（未知），不得以 0 冒充。 */
  conversations24h: number | null
  failedTurns24h: number | null
  lastFailedAt: string | null
  /** 無 ai-model:read 時為 null（未知）。 */
  pendingLessons: number | null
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

export interface InboxAuditRecord {
  id: number
  action: string
  detail: string | null
  createdAt: string | null
  actorUserId: number | null
  actorUsername: string | null
  /** CLIENT_REPORTED：內容為前端自報，非服務端可信審計證據。 */
  contentSource: string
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
  /** 上輪運行前凍結的配置指紋（V87）；null=舊數據無指紋，結論判未知。 */
  fingerprint: string | null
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
  /**
   * 意圖記錄落庫：action/detail 為前端自報內容（後端標 CLIENT_REPORTED），
   * 操作者由後端登入態綁定，前端不傳身份字段。
   */
  recordAudit(action: string, detail: string): Promise<InboxAuditRecord> {
    return httpClient
      .post<HttpMessageBody<InboxAuditRecord>, { action: string; detail: string }>('/admin/inbox/audit', {
        action,
        detail,
      })
      .then(unwrapData)
  },
}
