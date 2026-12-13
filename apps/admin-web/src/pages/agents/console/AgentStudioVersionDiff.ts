import type { TFunction } from 'i18next'

import type { AiAgentRuntimeSnapshot } from '@/types/ai'

/**
 * Versions 差异的纯函数：两份运行时快照按字段分组比较。
 * 使用方：已发布修订详情（对比 live / 上一条 / 工作副本）与工作副本行（对比 live）。
 */

export const DIFF_FIELD_LABEL_KEYS = {
  systemPrompt: 'studio.versions.diffFieldPrompt',
  temperature: 'studio.versions.diffFieldTemperature',
  promptTemplateId: 'studio.versions.diffFieldTemplate',
  defaultSkillIds: 'studio.versions.diffFieldSkills',
  chainKeyEntryIds: 'studio.versions.diffFieldChainKey',
  chainCliEntryIds: 'studio.versions.diffFieldChainCli',
  mcp: 'studio.versions.diffFieldMcp',
  knowledgeBaseIds: 'studio.versions.diffFieldKnowledge',
} as const

export type DiffFieldKey = keyof typeof DIFF_FIELD_LABEL_KEYS

export interface DiffLine {
  op: 'add' | 'del' | 'same'
  text: string
}

/** 只有真有变化的部分才会出现；三者都缺省 = 该字段无变化。 */
export interface DiffGroup {
  key: DiffFieldKey
  changed: boolean
  scalar?: { from: string; to: string }
  set?: { added: string[]; removed: string[]; reordered: boolean }
  lines?: DiffLine[]
}

export const EMPTY_VALUE = '—'
// 超过该规模的 LCS 表不再构建，退化为整段删除 + 整段新增，避免超长 Prompt 卡住渲染。
const MAX_LCS_CELLS = 250_000

export function showScalar(value: string | number | null) {
  return value === null ? EMPTY_VALUE : String(value)
}

export function splitLines(text: string | null) {
  return text ? text.split(/\r?\n/) : []
}

/** 行级差异：先裁掉公共头尾，中间段做 LCS。 */
export function diffLines(base: string[], target: string[]): DiffLine[] {
  let head = 0
  while (head < base.length && head < target.length && base[head] === target[head]) head++
  let tail = 0
  while (
    tail < base.length - head &&
    tail < target.length - head &&
    base[base.length - 1 - tail] === target[target.length - 1 - tail]
  ) {
    tail++
  }
  const a = base.slice(head, base.length - tail)
  const b = target.slice(head, target.length - tail)

  const middle: DiffLine[] = []
  if (a.length * b.length > MAX_LCS_CELLS) {
    middle.push(...a.map((text): DiffLine => ({ op: 'del', text })), ...b.map((text): DiffLine => ({ op: 'add', text })))
  } else {
    const lcs = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1))
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        middle.push({ op: 'same', text: a[i] })
        i++
        j++
      } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
        middle.push({ op: 'del', text: a[i++] })
      } else {
        middle.push({ op: 'add', text: b[j++] })
      }
    }
    while (i < a.length) middle.push({ op: 'del', text: a[i++] })
    while (j < b.length) middle.push({ op: 'add', text: b[j++] })
  }

  return [
    ...base.slice(0, head).map((text): DiffLine => ({ op: 'same', text })),
    ...middle,
    ...base.slice(base.length - tail).map((text): DiffLine => ({ op: 'same', text })),
  ]
}

function diffSet(base: readonly (string | number)[], target: readonly (string | number)[], format: (v: string) => string) {
  const baseSet = new Set(base.map(String))
  const targetSet = new Set(target.map(String))
  const added = [...targetSet].filter((v) => !baseSet.has(v)).map(format)
  const removed = [...baseSet].filter((v) => !targetSet.has(v)).map(format)
  // 集合相同但顺序不同（链的顺序有语义）：单独标出，不能当作「无变化」。
  const reordered = added.length === 0 && removed.length === 0 && base.join(',') !== target.join(',')
  return added.length > 0 || removed.length > 0 || reordered ? { added, removed, reordered } : undefined
}

function diffScalar(from: string, to: string) {
  return from === to ? undefined : { from, to }
}

function diffGroup(key: DiffFieldKey, parts: Pick<DiffGroup, 'scalar' | 'set' | 'lines'>): DiffGroup {
  return { key, changed: Boolean(parts.scalar || parts.set || parts.lines), ...parts }
}

/** 两份快照的按字段分组差异；约定 base 为「旧」、target 为「新」（added = 只在 target 里）。 */
export function diffSnapshots(base: AiAgentRuntimeSnapshot, target: AiAgentRuntimeSnapshot): DiffGroup[] {
  const promptLines = diffLines(splitLines(base.systemPrompt), splitLines(target.systemPrompt))
  const asId = (v: string) => `#${v}`
  return [
    diffGroup('systemPrompt', { lines: promptLines.some((line) => line.op !== 'same') ? promptLines : undefined }),
    diffGroup('temperature', { scalar: diffScalar(showScalar(base.temperature), showScalar(target.temperature)) }),
    diffGroup('promptTemplateId', {
      scalar: diffScalar(showScalar(base.promptTemplateId), showScalar(target.promptTemplateId)),
    }),
    diffGroup('defaultSkillIds', { set: diffSet(base.defaultSkillIds, target.defaultSkillIds, String) }),
    diffGroup('chainKeyEntryIds', { set: diffSet(base.chainKeyEntryIds, target.chainKeyEntryIds, asId) }),
    diffGroup('chainCliEntryIds', { set: diffSet(base.chainCliEntryIds, target.chainCliEntryIds, asId) }),
    diffGroup('mcp', {
      scalar: diffScalar(base.mcp.mode, target.mcp.mode),
      set: diffSet(base.mcp.serverNames, target.mcp.serverNames, String),
    }),
    diffGroup('knowledgeBaseIds', { set: diffSet(base.knowledgeBaseIds, target.knowledgeBaseIds, asId) }),
  ]
}

/** 「Prompt 变更、技能 +2」式一行摘要；供「设为线上」「恢复」确认框使用。 */
export function describeChanges(groups: DiffGroup[], t: TFunction) {
  const parts = groups
    .filter((group) => group.changed)
    .map((group) => {
      const field = t(DIFF_FIELD_LABEL_KEYS[group.key])
      const set = group.set
      if (set && !group.scalar && !group.lines && set.added.length + set.removed.length > 0) {
        const counts = [
          set.added.length > 0 ? `+${set.added.length}` : '',
          set.removed.length > 0 ? `−${set.removed.length}` : '',
        ]
          .filter(Boolean)
          .join(' ')
        return t('studio.versions.diffSummaryCounts', { field, counts })
      }
      return t('studio.versions.diffSummaryChanged', { field })
    })
  return parts.length === 0
    ? t('studio.versions.diffSummaryNone')
    : parts.join(t('studio.versions.diffSummarySeparator'))
}

export type DiffRow = DiffLine | { op: 'skip'; count: number }

/** 长段无变化行折叠成一行「N 行未变」，变化行上下各留 1 行上下文。 */
export function collapseSameLines(lines: DiffLine[], context = 1): DiffRow[] {
  const keep = lines.map(
    (line, i) =>
      line.op !== 'same' ||
      lines.slice(Math.max(0, i - context), i + context + 1).some((near) => near.op !== 'same'),
  )
  const rows: DiffRow[] = []
  let skipped = 0
  lines.forEach((line, i) => {
    if (keep[i]) {
      if (skipped > 0) rows.push({ op: 'skip', count: skipped })
      skipped = 0
      rows.push(line)
    } else {
      skipped++
    }
  })
  if (skipped > 0) rows.push({ op: 'skip', count: skipped })
  return rows
}
