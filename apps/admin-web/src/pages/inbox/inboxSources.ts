/**
 * V6 值班台 · 收件箱数据源聚合（v0 前端扇出）。
 *
 * 三种卡片：失败运行 P0（per-agent 扇出 conversations+messages 前端判定）、
 * 经验待审 P1（现成 API）、评测退化 P2（headline 差值前端推断）。
 * 待批准卡依赖 #296 + 批准队列，v0 不做。
 * 正解是后端聚合端点（缺口 G1/G2/G4）；单人规模（Agent <30）扇出可接受，并发限流 4。
 * 任一数据源失败只降级该源（partial failure），不拖垮整页。
 */
import { agentApi, aiAgentRuntimeApi, aiPlatformApi, inboxApi } from '@/api'
import type { AgentFacts } from '@/lib/selfReport'
import type { AiExperienceLessonListItem, AiHarnessLabReportItem } from '@/types/ai'
import type { AgentListItem } from '@/types/site'

import { isFailedAssistantTurn } from '../agents/failedTurn'

export const INBOX_QUERY_KEY = ['inbox', 'attention'] as const

/** #299 批三 C：按調用者權限決定拉哪些源，無權源不發請求（後端同口徑過濾）。 */
export interface InboxAccess {
  agents: boolean
  conversations: boolean
  lessons: boolean
}

export const FULL_INBOX_ACCESS: InboxAccess = { agents: true, conversations: true, lessons: true }

export function inboxQueryKey(access: InboxAccess) {
  return [...INBOX_QUERY_KEY, access.agents, access.conversations, access.lessons] as const
}

export type AttentionSeverity = 'P0' | 'P1' | 'P2'
export type AttentionKind = 'failed-run' | 'experience' | 'eval-regression'

export interface AttentionItem {
  /** 去重键 type:entityId。 */
  id: string
  kind: AttentionKind
  severity: AttentionSeverity
  agentId: number | null
  agentName: string | null
  createdAt: string
  /** experience：条目；failed-run：会话 id；eval-regression：指标差值。 */
  lesson?: AiExperienceLessonListItem
  conversationId?: number
  failedTurns?: number
  /** 最新失敗輪次消息 id：事件鍵與深鏈定位（#298 UoW-2）。 */
  failedMessageId?: number | null
  /** 評測退化對應的最新報告名（深鏈 ?report=）。 */
  reportName?: string
  regression?: { model: string; metric: string; from: number; to: number }
}

export interface InboxData {
  items: AttentionItem[]
  facts: AgentFacts[]
  agents: AgentListItem[]
  /** 失败的数据源名（experience / harness / agents / runs），页面出内联警告。 */
  sourceErrors: string[]
  fetchedAt: string
}

const DAY_MS = 24 * 60 * 60 * 1000

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

const REGRESSION_METRICS = ['passed', 'retrieval_hit', 'citation_precision', 'keyword_coverage'] as const

function detectRegressions(reports: AiHarnessLabReportItem[]): AttentionItem[] {
  const evals = reports
    .filter((r) => r.kind === 'eval' && r.model)
    .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))
  const byModel = new Map<string, AiHarnessLabReportItem[]>()
  for (const r of evals) {
    const list = byModel.get(r.model as string) ?? []
    list.push(r)
    byModel.set(r.model as string, list)
  }
  const items: AttentionItem[] = []
  for (const [model, list] of byModel) {
    if (list.length < 2) continue
    const [latest, prev] = list
    for (const metric of REGRESSION_METRICS) {
      const to = latest.headline[metric]
      const from = prev.headline[metric]
      if (typeof to === 'number' && typeof from === 'number' && from - to >= 0.1) {
        items.push({
          id: `eval-regression:${latest.name}:${metric}`,
          kind: 'eval-regression',
          severity: 'P2',
          agentId: null,
          agentName: null,
          createdAt: latest.generatedAt,
          reportName: latest.name,
          regression: { model, metric, from, to },
        })
      }
    }
    const refusalTo = latest.headline.refusal_correct
    const refusalFrom = prev.headline.refusal_correct
    if (
      typeof refusalTo === 'number' &&
      typeof refusalFrom === 'number' &&
      refusalFrom >= 0.999 &&
      refusalTo < 0.999
    ) {
      items.push({
        id: `eval-regression:${latest.name}:refusal_correct`,
        kind: 'eval-regression',
        severity: 'P2',
        agentId: null,
        agentName: null,
        createdAt: latest.generatedAt,
        reportName: latest.name,
        regression: { model, metric: 'refusal_correct', from: refusalFrom, to: refusalTo },
      })
    }
  }
  return items
}

export async function fetchInboxData(access: InboxAccess = FULL_INBOX_ACCESS): Promise<InboxData> {
  // 本地时间只是降级口径；后端聚合成功时用服务端 fetchedAt（#298 UoW-4）。
  let fetchedAt = new Date().toISOString()
  const sourceErrors: string[] = []
  const items: AttentionItem[] = []

  const skipped = <T,>(value: T) => Promise.resolve(value)
  const [agentsResult, lessonsResult, reportsResult] = await Promise.allSettled([
    access.agents
      ? agentApi.listSites({ pageNum: 1, pageSize: 100 })
      : skipped({ records: [] } as unknown as Awaited<ReturnType<typeof agentApi.listSites>>),
    access.lessons
      ? aiPlatformApi.listExperienceLessons('PENDING')
      : skipped([] as Awaited<ReturnType<typeof aiPlatformApi.listExperienceLessons>>),
    // 評測報告與經驗同屬 ai-model:read 域
    access.lessons
      ? aiPlatformApi.getHarnessLabReports()
      : skipped({ reports: [], truncated: false } as Awaited<ReturnType<typeof aiPlatformApi.getHarnessLabReports>>),
  ])

  const agents = agentsResult.status === 'fulfilled' ? agentsResult.value.records : []
  if (agentsResult.status === 'rejected') sourceErrors.push('agents')
  const agentName = new Map(agents.map((a) => [a.id, a.agentName]))

  const lessons = lessonsResult.status === 'fulfilled' ? lessonsResult.value : []
  if (lessonsResult.status === 'rejected') sourceErrors.push('experience')
  for (const lesson of lessons) {
    items.push({
      id: `experience:${lesson.id}`,
      kind: 'experience',
      severity: 'P1',
      agentId: lesson.sourceAgentId,
      agentName: lesson.sourceAgentId != null ? (agentName.get(lesson.sourceAgentId) ?? null) : null,
      createdAt: lesson.createdAt,
      lesson,
    })
  }

  if (reportsResult.status === 'fulfilled') {
    items.push(...detectRegressions(reportsResult.value.reports))
  } else {
    sourceErrors.push('harness')
  }

  // 配置完整度来自 Agent 列表（Prompt + 至少一条链）；列表源失败则未知。
  const configByAgent = new Map(
    agents.map((a) => [a.id, a.promptConfigured && a.chainKeyCount + a.chainCliCount > 0]),
  )
  const lessonsUnknown = !access.lessons || lessonsResult.status === 'rejected'

  // 失败运行 + Agent 事实：后端聚合优先（G1），失败降级前端扇出（partial failure）
  const facts: AgentFacts[] = []
  let backendOk: boolean
  try {
    if (!access.agents && !access.conversations && !access.lessons) throw new Error('no inbox access')
    const attention = await inboxApi.attention()
    backendOk = true
    fetchedAt = attention.fetchedAt
    for (const f of attention.facts) {
      facts.push({
        ...f,
        configComplete: configByAgent.get(f.agentId),
        unknownSources: lessonsUnknown ? ['experience'] : [],
        fetchedAt,
        fetchedAtSource: 'server',
      })
    }
    for (const run of attention.failedRuns) {
      items.push({
        // 事件級鍵（#298 UoW-2）：含最新失敗消息 id，忽略只壓舊事件，
        // 同會話新失敗（新消息 id）重新入隊；舊後端無 id 時退回失敗時間。
        id: `failed-run:${run.conversationId}:${run.lastFailedMessageId ?? run.lastFailedAt}`,
        kind: 'failed-run',
        severity: 'P0',
        agentId: run.agentId,
        agentName: run.agentName,
        createdAt: run.lastFailedAt,
        conversationId: run.conversationId,
        failedTurns: run.failedTurns,
        failedMessageId: run.lastFailedMessageId ?? null,
      })
    }
  } catch {
    backendOk = false
  }
  if (!backendOk && access.agents && access.conversations) {
    const since = Date.now() - DAY_MS
    let runsFailed = false
    await mapLimit(agents, 4, async (agent) => {
      const fact: AgentFacts = {
        agentId: agent.id,
        agentName: agent.agentName,
        status: agent.status,
        conversations24h: 0,
        failedTurns24h: 0,
        lastFailedAt: null,
        pendingLessons: lessons.filter((l) => l.sourceAgentId === agent.id).length,
        lastActiveAt: null,
        configComplete: configByAgent.get(agent.id),
        unknownSources: lessonsUnknown ? ['experience'] : [],
        fetchedAt,
        fetchedAtSource: 'local',
      }
      try {
        const page = await aiAgentRuntimeApi.listConversations(agent.id, { pageNum: 1, pageSize: 20 })
        const recent = page.records.filter(
          (c) => c.lastMessageAt != null && new Date(c.lastMessageAt).getTime() >= since,
        )
        fact.conversations24h = recent.length
        fact.lastActiveAt =
          recent.reduce<string | null>(
            (max, c) => (max == null || (c.lastMessageAt as string) > max ? c.lastMessageAt : max),
            null,
          )
        await mapLimit(recent, 4, async (conv) => {
          const messages = await aiAgentRuntimeApi.listConversationMessages(agent.id, conv.id)
          const failed = messages.filter(isFailedAssistantTurn)
          if (failed.length === 0) return
          fact.failedTurns24h += failed.length
          const lastFailed = failed[failed.length - 1]
          const lastAt = lastFailed.createdAt
          if (fact.lastFailedAt == null || lastAt > fact.lastFailedAt) fact.lastFailedAt = lastAt
          items.push({
            id: `failed-run:${conv.id}:${lastFailed.id}`,
            kind: 'failed-run',
            severity: 'P0',
            agentId: agent.id,
            agentName: agent.agentName,
            createdAt: lastAt,
            conversationId: conv.id,
            failedTurns: failed.length,
            failedMessageId: lastFailed.id,
          })
        })
      } catch {
        runsFailed = true
        // 该 Agent 的运行事实未知，不以 0 冒充无活动（#298 UoW-4）。
        fact.unknownSources = [...(fact.unknownSources ?? []), 'runs']
        fact.lastActiveAt = null
      }
      facts.push(fact)
    })
    if (runsFailed) sourceErrors.push('runs')
  }

  const severityRank: Record<AttentionSeverity, number> = { P0: 0, P1: 1, P2: 2 }
  items.sort(
    (a, b) =>
      severityRank[a.severity] - severityRank[b.severity] || b.createdAt.localeCompare(a.createdAt),
  )
  facts.sort((a, b) => a.agentId - b.agentId)

  return { items, facts, agents, sourceErrors, fetchedAt }
}

/** 侧栏徽标数：P0+P1（P2 只进队列不计徽标，防通知疲劳）。 */
export function badgeCount(items: AttentionItem[]): number {
  return items.filter((i) => i.severity !== 'P2').length
}
