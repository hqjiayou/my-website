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
}

export interface InboxFailedRun {
  agentId: number
  agentName: string | null
  conversationId: number
  failedTurns: number
  lastFailedAt: string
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

export const inboxApi = {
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
