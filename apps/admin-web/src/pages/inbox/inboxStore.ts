/**
 * V6 值班台 · 处置持久化 v0：dismissed / 静音存 localStorage（去重键 + 到期时间）。
 * 正解是后端表（缺口 G3，跨设备一致）；v0 先本地。
 */
const KEY = 'admin-web.inbox.dismissed.v1'

interface DismissedEntry {
  id: string
  /** 到期时间戳；0 = 永久忽略。 */
  until: number
}

function load(): DismissedEntry[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as DismissedEntry[]
    const now = Date.now()
    return Array.isArray(parsed) ? parsed.filter((e) => e.until === 0 || e.until > now) : []
  } catch {
    return []
  }
}

function save(entries: DismissedEntry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries))
  } catch {
    // 存储不可用时静默降级：本次会话内仍由 React 状态隐藏。
  }
}

export function loadDismissedIds(): Set<string> {
  return new Set(load().map((e) => e.id))
}

export function dismissItem(id: string, snoozeDays = 0) {
  const entries = load().filter((e) => e.id !== id)
  entries.push({ id, until: snoozeDays > 0 ? Date.now() + snoozeDays * 86400000 : 0 })
  save(entries)
}

export function undismissItem(id: string) {
  save(load().filter((e) => e.id !== id))
}
