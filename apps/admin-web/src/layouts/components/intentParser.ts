/**
 * V6 意圖命令層解析器：純函數、規則/槽位，不上 LLM。
 * 確定性優先——解析不出就降級（補全 chips 或「白名單外不執行」），絕不猜著執行。
 * 白名單 v1 只收現有 API 能執行的動作（deep1 模組 3）。
 */

export interface IntentAgent {
  id: number
  agentName: string
  agentCode: string
  status: string
  version: number
}

export interface IntentPreset {
  id: number
  name: string
  entryIds: number[]
}

export interface IntentLesson {
  id: number
  title: string
  sourceAgentId: number | null
}

export interface IntentContext {
  agents: IntentAgent[]
  presets: IntentPreset[]
  pendingLessons: IntentLesson[]
}

export type ParsedIntent =
  | { kind: 'temperature'; agent: IntentAgent; value: number }
  | { kind: 'agent-status'; agent: IntentAgent; status: 'ACTIVE' | 'DISABLED' }
  | { kind: 'publish'; agent: IntentAgent }
  | { kind: 'lesson'; lesson: IntentLesson; action: 'approve' | 'reject' }
  | { kind: 'failed-runs'; agent: IntentAgent | null }
  | { kind: 'reembed' }
  | { kind: 'chain-preset'; agent: IntentAgent; preset: IntentPreset; mode: 'KEY' | 'CLI' }

export type IntentParseResult =
  | { state: 'parsed'; intent: ParsedIntent }
  | { state: 'missing-agent'; verb: string; candidates: IntentAgent[] }
  | { state: 'missing-value'; verb: string; agent: IntentAgent }
  | { state: 'not-understood' }
  | { state: 'none' }

const VERBS = {
  temperature: /temperature|温度|溫度/i,
  pause: /暂停|暫停|停用|disable|pause/i,
  resume: /恢复|恢復|启用|啟用|enable|resume/i,
  publish: /发布|發布|publish/i,
  approve: /批准|通过|通過|approve/i,
  reject: /驳回|駁回|拒绝|拒絕|reject/i,
  failedRuns: /(失败|失敗|failed).*(运行|運行|run)|(运行|運行|run).*(失败|失敗|failed)/i,
  reembed: /重新嵌入|重嵌入|re-?embed/i,
  chain: /模型链|模型鏈|链预设|鏈預設|chain/i,
}

function matchAgents(query: string, agents: IntentAgent[]): IntentAgent[] {
  const q = query.toLowerCase()
  return agents.filter(
    (a) => q.includes(a.agentName.toLowerCase()) || q.includes(a.agentCode.toLowerCase()),
  )
}

function needAgent(
  verb: string,
  query: string,
  ctx: IntentContext,
): { agent: IntentAgent } | { result: IntentParseResult } {
  const matched = matchAgents(query, ctx.agents)
  if (matched.length === 1) return { agent: matched[0] }
  return {
    result: {
      state: 'missing-agent',
      verb,
      candidates: matched.length > 1 ? matched : ctx.agents.slice(0, 6),
    },
  }
}

export function parseIntent(rawQuery: string, ctx: IntentContext): IntentParseResult {
  const query = rawQuery.trim()
  if (!query) return { state: 'none' }

  if (VERBS.reembed.test(query)) {
    return { state: 'parsed', intent: { kind: 'reembed' } }
  }

  if (VERBS.failedRuns.test(query)) {
    const matched = matchAgents(query, ctx.agents)
    return {
      state: 'parsed',
      intent: { kind: 'failed-runs', agent: matched.length === 1 ? matched[0] : null },
    }
  }

  if (VERBS.temperature.test(query)) {
    const found = needAgent('temperature', query, ctx)
    if ('result' in found) return found.result
    // 取溫度關鍵詞之後的數字，避免 Agent 名裡的數字誤命中（審查 M5）
    const kw = query.search(VERBS.temperature)
    const tail = kw >= 0 ? query.slice(kw) : query
    const num = tail.match(/(\d+(?:\.\d+)?)/)
    const value = num ? Number(num[1]) : NaN
    if (!num || Number.isNaN(value) || value < 0 || value > 2) {
      return { state: 'missing-value', verb: 'temperature', agent: found.agent }
    }
    return { state: 'parsed', intent: { kind: 'temperature', agent: found.agent, value } }
  }

  if (VERBS.approve.test(query) || VERBS.reject.test(query)) {
    // 兩動詞同現不猜（審查 H2）
    if (VERBS.approve.test(query) && VERBS.reject.test(query)) {
      return { state: 'not-understood' }
    }
    const action = VERBS.reject.test(query) ? 'reject' : 'approve'
    const q = query.toLowerCase()
    const hits = ctx.pendingLessons.filter(
      (l) => q.includes(l.title.toLowerCase()) || titleKeywordHit(q, l.title),
    )
    // 多條命中不猜第一條
    const lesson = hits.length === 1 ? hits[0] : undefined
    if (lesson) return { state: 'parsed', intent: { kind: 'lesson', lesson, action } }
    if (/经验|經驗|lesson/i.test(query)) return { state: 'not-understood' }
    // 無經驗語境的批准/駁回不猜，交回跳轉搜尋
    return { state: 'none' }
  }

  if (VERBS.chain.test(query)) {
    const q = query.toLowerCase()
    const preset = ctx.presets.find((p) => q.includes(p.name.toLowerCase()))
    if (!preset) return { state: 'not-understood' }
    const found = needAgent('chain', query, ctx)
    if ('result' in found) return found.result
    const mode = /\bcli\b/i.test(query) ? 'CLI' : 'KEY'
    return { state: 'parsed', intent: { kind: 'chain-preset', agent: found.agent, preset, mode } }
  }

  if (VERBS.publish.test(query)) {
    const found = needAgent('publish', query, ctx)
    if ('result' in found) return found.result
    return { state: 'parsed', intent: { kind: 'publish', agent: found.agent } }
  }

  if (VERBS.pause.test(query) || VERBS.resume.test(query)) {
    if (VERBS.pause.test(query) && VERBS.resume.test(query)) {
      return { state: 'not-understood' }
    }
    const status = VERBS.pause.test(query) ? 'DISABLED' : 'ACTIVE'
    const found = needAgent(status === 'DISABLED' ? 'pause' : 'resume', query, ctx)
    if ('result' in found) return found.result
    return { state: 'parsed', intent: { kind: 'agent-status', agent: found.agent, status } }
  }

  return { state: 'none' }
}

/** 標題關鍵詞命中（審查 H2 收緊）：≥2 個 ≥4 字詞命中，或單個 ≥6 字長詞命中；
 *  the/api/for 等常見短詞不再單獨命中，避免批准錯經驗。 */
function titleKeywordHit(queryLower: string, title: string): boolean {
  const words = title
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/)
    .filter((w) => w.length >= 4)
  const hit = words.filter((w) => queryLower.includes(w))
  return hit.length >= 2 || hit.some((w) => w.length >= 6)
}
