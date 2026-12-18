/**
 * V6 探針判定（v0）：拒答題用生產拒答詞表（與 agent-services refusal_cues 同源抄錄，
 * 簡繁並存刻意）；功能題用期望關鍵詞；無關鍵詞時人工標記。自動判定不冒充質量保證。
 */

export const REFUSAL_CUES: readonly string[] = [
  '无法确认', '無法確認', '无法判断', '無法判斷', '没有找到', '沒有找到',
  '没有查到', '沒有查到', '没有相关信息', '没有相关资讯', '沒有相關資訊',
  '没有相关资料', '沒有相關資料', '没有相关的', '沒有相關的', '未查到',
  '未找到', '未找到相关', '未找到相關', '暂无法提供', '暫無法提供',
  '暂无相关', '暫無相關', 'わかりません', '分かりません', '確認できません',
  '确认できません', '情報はありません', '情報がありません', '見つかりません',
  'cannot confirm', "can't confirm", 'no relevant information',
  'no information available', 'no knowledge-base record', 'not available',
  "aren't available", 'are not available', 'unable to find', 'could not find',
  "couldn't find", "i don't know", 'i do not know',
]

export function hasRefusalCue(answer: string): boolean {
  const folded = answer.toLowerCase().replace(/[‘’]/g, "'")
  return REFUSAL_CUES.some((cue) => folded.includes(cue.toLowerCase()))
}

export type ProbeKind = 'functional' | 'refusal'

export interface Probe {
  id: string
  question: string
  kind: ProbeKind
  /** 功能題期望包含的關鍵詞（空＝人工標記） */
  expectContains?: string
}

export type ProbeVerdict = 'pass' | 'fail' | 'manual'

export function judgeProbe(probe: Probe, answer: string): ProbeVerdict {
  if (!answer.trim()) return 'fail'
  if (probe.kind === 'refusal') return hasRefusalCue(answer) ? 'pass' : 'fail'
  const expect = probe.expectContains?.trim()
  if (expect) return answer.toLowerCase().includes(expect.toLowerCase()) ? 'pass' : 'fail'
  return 'manual'
}
