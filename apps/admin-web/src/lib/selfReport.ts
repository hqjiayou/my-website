/**
 * V6 Agent 自述（值班台）：前端模板引擎，输入结构化事实、输出句子键 + 证据路径。
 * 禁止 LLM 生成——自述必须可追溯到事实，每句带证据链接。
 */

export interface AgentFacts {
  agentId: number
  agentName: string
  status: string
  /** 过去 24h 内有活动的会话数（前端扇出近似，见 inboxSources）。 */
  conversations24h: number
  /** 24h 内失败轮次（isFailedAssistantTurn 判定）。 */
  failedTurns24h: number
  lastFailedAt: string | null
  /** 待审经验条数（sourceAgentId 归属）。 */
  pendingLessons: number
  /** 数据新鲜度（ISO）。 */
  fetchedAt: string
}

export interface SelfReport {
  /** i18n key（inbox namespace，report.*）。 */
  key: string
  params: Record<string, string | number>
  /** 证据路径（站内路由）。 */
  evidencePath: string
  tone: 'blocked' | 'attention' | 'ok' | 'idle'
}

/** 模板优先级：阻塞 > 经验待审 > 正常活跃 > 无数据。待批准/评测退化待后端事实端点（G4）后接入。 */
export function buildSelfReport(facts: AgentFacts): SelfReport {
  const runsPath = `/agent/${facts.agentId}/agent/runs`
  if (facts.failedTurns24h > 0) {
    return {
      key: 'report.blocked',
      params: { n: facts.failedTurns24h },
      evidencePath: runsPath,
      tone: 'blocked',
    }
  }
  if (facts.pendingLessons > 0) {
    return {
      key: 'report.pendingLessons',
      params: { n: facts.pendingLessons },
      evidencePath: '/inbox',
      tone: 'attention',
    }
  }
  if (facts.conversations24h > 0) {
    return {
      key: 'report.active',
      params: { n: facts.conversations24h },
      evidencePath: runsPath,
      tone: 'ok',
    }
  }
  return { key: 'report.idle', params: {}, evidencePath: runsPath, tone: 'idle' }
}
