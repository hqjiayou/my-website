/**
 * V6 Agent 自述（值班台）：前端模板引擎，输入结构化事实、输出句子键 + 证据路径。
 * 禁止 LLM 生成——自述必须可追溯到事实，每句带证据链接。
 *
 * 诚实口径（#298 UoW-4 / Brief §9-9）：
 * - 「最近活跃」≠「正在运行」：24h 会话只是历史活动，无实时运行证据
 *   不得报运行中、不得呼吸动画（tone 里没有 running/ok）。
 * - 停用 / 未发布 / 配置不完整分别表达；停用只报停用与最近活跃。
 * - 任一事实源失败，该项为「未知」，不冒充 idle/正常。
 */

export interface AgentFacts {
  agentId: number
  agentName: string
  /** ACTIVE / DISABLED（后端原值）。 */
  status: string
  /** 过去 24h 内有活动的会话数（后端聚合或前端扇出近似，见 inboxSources）。 */
  conversations24h: number | null
  /** 24h 内失败轮次（isFailedAssistantTurn 判定）。 */
  failedTurns24h: number | null
  lastFailedAt: string | null
  /** 24h 内最近一次会话活动（ISO）；无活动或未知为 null。 */
  lastActiveAt?: string | null
  /** 待审经验条数（sourceAgentId 归属）。 */
  pendingLessons: number | null
  /** 线上版本号；0/null＝从未发布，undefined＝该事实未知（降级扇出拿不到）。 */
  liveRevisionNo?: number | null
  /** 配置是否完整（Prompt + 至少一条模型链）；undefined＝未知。 */
  configComplete?: boolean
  /** 读取失败的事实源（runs / experience / agents）；命中即相关项未知。 */
  unknownSources?: string[]
  /** 数据新鲜度（ISO）。 */
  fetchedAt: string
  /** fetchedAt 口径：server＝后端聚合时间，local＝前端本地时间（降级路径）。 */
  fetchedAtSource?: 'server' | 'local'
}

export interface SelfReport {
  /** i18n key（inbox namespace，report.*）。 */
  key: string
  params: Record<string, string | number>
  /** 证据路径（站内路由）。 */
  evidencePath: string
  tone: 'blocked' | 'attention' | 'recent' | 'idle' | 'disabled' | 'unknown'
}

export const SELF_REPORT_STALE_MS = 60 * 60 * 1000

/** stale 判定纯函数：now 由调用方随时间推进传入，不得冻结在挂载时刻。 */
export function isSelfReportStale(fetchedAt: string, nowMs: number): boolean {
  const fetchedMs = new Date(fetchedAt).getTime()
  if (Number.isNaN(fetchedMs)) return true
  return nowMs - fetchedMs > SELF_REPORT_STALE_MS
}

function timeParam(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/**
 * 模板优先级：停用 > 阻塞失败 > 待审经验 > 未知源 > 未发布 > 配置不完整
 * > 最近活跃 > 无活动。已知坏消息优先于未知；未知优先于「正常」结论。
 */
export function buildSelfReport(facts: AgentFacts): SelfReport {
  const runsPath = `/agent/${facts.agentId}/agent/runs`
  const unknown = new Set(facts.unknownSources ?? [])
  if (facts.conversations24h == null || facts.failedTurns24h == null) unknown.add('runs')
  if (facts.pendingLessons == null) unknown.add('experience')

  if (facts.status === 'DISABLED') {
    if (unknown.has('runs')) {
      return { key: 'report.disabledUnknown', params: {}, evidencePath: runsPath, tone: 'disabled' }
    }
    if ((facts.conversations24h ?? 0) > 0) {
      return {
        key: 'report.disabledRecent',
        params: { n: facts.conversations24h ?? 0, time: timeParam(facts.lastActiveAt) },
        evidencePath: runsPath,
        tone: 'disabled',
      }
    }
    return { key: 'report.disabled', params: {}, evidencePath: runsPath, tone: 'disabled' }
  }

  if (!unknown.has('runs') && (facts.failedTurns24h ?? 0) > 0) {
    return {
      key: 'report.blocked',
      params: { n: facts.failedTurns24h ?? 0 },
      evidencePath: runsPath,
      tone: 'blocked',
    }
  }
  if (!unknown.has('experience') && (facts.pendingLessons ?? 0) > 0) {
    return {
      key: 'report.pendingLessons',
      params: { n: facts.pendingLessons ?? 0 },
      evidencePath: '/inbox',
      tone: 'attention',
    }
  }
  if (unknown.size > 0) {
    return { key: 'report.unknown', params: {}, evidencePath: runsPath, tone: 'unknown' }
  }
  if (facts.liveRevisionNo === 0 || facts.liveRevisionNo === null) {
    return { key: 'report.unpublished', params: {}, evidencePath: runsPath, tone: 'attention' }
  }
  if (facts.configComplete === false) {
    return { key: 'report.configIncomplete', params: {}, evidencePath: runsPath, tone: 'attention' }
  }
  if ((facts.conversations24h ?? 0) > 0) {
    return {
      key: 'report.recentActive',
      params: { n: facts.conversations24h ?? 0, time: timeParam(facts.lastActiveAt) },
      evidencePath: runsPath,
      tone: 'recent',
    }
  }
  return { key: 'report.idle', params: {}, evidencePath: runsPath, tone: 'idle' }
}
