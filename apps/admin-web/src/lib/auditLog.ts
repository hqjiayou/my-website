/**
 * V6 意圖記錄（v1 localStorage + 後端落庫）：最近 50 條執行記錄＋執行/未命中計數。
 * 內容為前端自報（後端標 CLIENT_REPORTED），操作者由後端登入態綁定；
 * 不得冒充服務端可信審計證據。計數用來驗證白名單動作命中率。
 */

export interface AuditEntry {
  at: number
  intent: string
  summary: string
  ok: boolean
}

import { inboxApi } from '@/api'

const KEY = 'admin-web.intent.audit.v1'
const STATS_KEY = 'admin-web.intent.stats.v1'
const MAX = 50

export function loadAuditLog(): AuditEntry[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as AuditEntry[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function appendAuditLog(entry: AuditEntry): AuditEntry[] {
  // 後端落庫：只送 action/detail 自報內容，不傳身份；失敗不阻斷本地尾欄
  void inboxApi.recordAudit(entry.intent, entry.summary).catch(() => undefined)
  const next = [entry, ...loadAuditLog()].slice(0, MAX)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // 存不下不擋執行
  }
  return next
}

export function bumpIntentStat(kind: 'executed' | 'notUnderstood'): void {
  try {
    const raw = localStorage.getItem(STATS_KEY)
    const stats = raw ? (JSON.parse(raw) as Record<string, number>) : {}
    stats[kind] = (stats[kind] ?? 0) + 1
    localStorage.setItem(STATS_KEY, JSON.stringify(stats))
  } catch {
    // 同上
  }
}
