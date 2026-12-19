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
  /** 否定句（#298 UoW-3）：識別到否定+動作，一律不解析為該動作。 */
  | { state: 'negated' }
  /** 多意圖（兩個動作，有無連接詞皆然）：拒絕並提示拆分，不只執行第一個。 */
  | { state: 'multi-intent' }
  /** 歧義（多同名 preset / 多條經驗命中）：列候選要求澄清，不取第一個。token 為澄清後綴（#id）。 */
  | { state: 'ambiguous'; candidates: { label: string; token: string }[] }
  /** 數值非法（負數/科學計數/超範圍/畸形）：報錯，不靜默修正。 */
  | { state: 'invalid-value'; verb: string; agent: IntentAgent }
  | { state: 'not-understood' }
  | { state: 'none' }

const VERBS = {
  temperature: /temperature|温度|溫度/i,
  pause: /暂停|暫停|停用|disable|pause/i,
  resume: /恢复|恢復|启用|啟用|enable|resume/i,
  publish: /发布|發布|公开|公開|publish/i,
  approve: /批准|通过|通過|approve/i,
  reject: /驳回|駁回|拒绝|拒絕|reject/i,
  failedRuns: /(失败|失敗|failed).*(运行|運行|run)|(运行|運行|run).*(失败|失敗|failed)/i,
  reembed: /重新嵌入|重嵌入|re-?embed/i,
  chain: /模型链|模型鏈|链预设|鏈預設|chain/i,
}

/** 否定式（中英常見 + 日語）：命中且句中有白名單動作詞時整句拒絕（#298 UoW-3）。
 *  「別」只在緊跟動作詞時算否定，避免「別名」誤傷；「拒絕+發布」是對發布的否定，
 *  但單獨「拒絕經驗」是駁回動作本身，不在此列。 */
const NEGATION =
  /不要|先不|不用|不需要|无需|無需|暂不|暫不|不发布|不發布|不公开|不公開|请勿|請勿|勿|禁止|不许|不准|不得|不能|不可以|取消|撤销|撤銷|(?:不|未)(?=发布|發布|公开|公開|批准|通过|通過|驳回|駁回|暂停|暫停|停用|恢复|恢復|启用|啟用|重新嵌入)|别(?=发布|發布|公开|公開|批准|通过|通過|驳回|駁回|拒绝|拒絕|暂停|暫停|停用|恢复|恢復|启用|啟用|重新嵌入|改|调|調|设|設|换|換|用)|別(?=发布|發布|公开|公開|批准|通过|通過|驳回|駁回|拒绝|拒絕|暂停|暫停|停用|恢复|恢復|启用|啟用|重新嵌入|改|调|調|设|設|换|換|用)|(?:拒绝|拒絕)(?=发布|發布|公开|公開|批准|通过|通過|暂停|暫停|停用|恢复|恢復|启用|啟用|重新嵌入)|公開しない|发布しない|發布しない|しないで|やめて|キャンセル/i
const NEGATION_EN =
  /\b(?:do not|don't|dont|never|no longer|cancel|stop)\b[^.!?]{0,24}\b(?:publish|approve|reject|disable|pause|enable|resume|re-?embed|set|change|apply)\b|\bnot\s+(?:publish|approve|reject|disable|pause|enable|resume)\b/i

function hasActionVerb(query: string): boolean {
  return Object.values(VERBS).some((re) => re.test(query))
}

const ACTION_VERB_GROUPS = [
  VERBS.temperature,
  VERBS.pause,
  VERBS.resume,
  VERBS.publish,
  VERBS.approve,
  VERBS.reject,
  VERBS.reembed,
  VERBS.chain,
]
function isMultiIntent(query: string): boolean {
  const groups = ACTION_VERB_GROUPS.filter((re) => re.test(query)).length
  if (groups < 2) return false
  // 無連接詞的雙動作（「暫停 X 發布 X」）同樣只會執行第一個：整句拒絕。
  // 例外：failed-runs 查詢句含「失敗/運行」不屬動作組，不受影響；
  // chain 句含 preset 名偶帶動作詞時寧可拒絕提示拆分，不猜。
  return true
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

  // 否定句先行（#298 UoW-3）：「不要發布」絕不解析成發布；提示改肯定句或手動操作。
  if (hasActionVerb(query) && (NEGATION.test(query) || NEGATION_EN.test(query))) {
    return { state: 'negated' }
  }

  // 多意圖先行：兩個動作只執行第一個會悄悄丟掉第二個（或反之），一律拒絕提示拆分。
  if (isMultiIntent(query)) {
    return { state: 'multi-intent' }
  }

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
    // 嚴格校驗（#298 UoW-3）：先抓第一個「數字樣」token 連同符號/指數，
    // 負數、科學計數、畸形（0.3.5）、超範圍一律報錯，不吞負號、不截斷修正。
    const token = tail.match(/[-\u2212\uFF0D+]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+/)
    if (!token) {
      return { state: 'missing-value', verb: 'temperature', agent: found.agent }
    }
    const raw = token[0]
    const rest = tail.slice((token.index ?? 0) + raw.length)
    if (
      /^[-\u2212\uFF0D]/.test(raw) ||
      /[eE]/.test(raw) ||
      /^\.\d/.test(rest)
    ) {
      return { state: 'invalid-value', verb: 'temperature', agent: found.agent }
    }
    const value = Number(raw)
    if (Number.isNaN(value) || value < 0 || value > 2) {
      return { state: 'invalid-value', verb: 'temperature', agent: found.agent }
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
    // 澄清後綴 #id 精確指定（歧義候選點選後追加）
    const idToken = query.match(/#(\d+)/)
    const byId = idToken
      ? ctx.pendingLessons.find((l) => l.id === Number(idToken[1]))
      : undefined
    if (byId) return { state: 'parsed', intent: { kind: 'lesson', lesson: byId, action } }
    const hits = ctx.pendingLessons.filter(
      (l) => q.includes(l.title.toLowerCase()) || titleKeywordHit(q, l.title),
    )
    // 多條命中不猜第一條：列候選要求澄清（#298 UoW-3）
    if (hits.length > 1) {
      return {
        state: 'ambiguous',
        candidates: hits.map((l) => ({ label: `${l.title} (#${l.id})`, token: `#${l.id}` })),
      }
    }
    const lesson = hits.length === 1 ? hits[0] : undefined
    if (lesson) return { state: 'parsed', intent: { kind: 'lesson', lesson, action } }
    if (/经验|經驗|lesson/i.test(query)) return { state: 'not-understood' }
    // 無經驗語境的批准/駁回不猜，交回跳轉搜尋
    return { state: 'none' }
  }

  if (VERBS.chain.test(query)) {
    const q = query.toLowerCase()
    // 澄清後綴 #id 精確指定；同名多個不取第一個（#298 UoW-3）。
    // 名稱互為子串時取最長名命中（確定性），同長多個才算歧義。
    const idToken = query.match(/#(\d+)/)
    let preset = idToken ? ctx.presets.find((p) => p.id === Number(idToken[1])) : undefined
    if (!preset) {
      const hits = ctx.presets.filter((p) => q.includes(p.name.toLowerCase()))
      if (hits.length === 0) return { state: 'not-understood' }
      const longest = Math.max(...hits.map((p) => p.name.length))
      const top = hits.filter((p) => p.name.length === longest)
      if (top.length > 1) {
        return {
          state: 'ambiguous',
          candidates: top.map((p) => ({
            label: `${p.name} (#${p.id} · ${p.entryIds.length})`,
            token: `#${p.id}`,
          })),
        }
      }
      preset = top[0]
    }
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
