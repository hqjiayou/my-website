/**
 * V6 值班台 · 处置持久化：localStorage 即时生效 + 后端表同步（G3，跨设备一致）。
 * 后端失败不阻断本地处置（下次拉取对账）。
 */
import { inboxApi } from '@/api'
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
  const until = snoozeDays > 0 ? Date.now() + snoozeDays * 86400000 : 0
  const entries = load().filter((e) => e.id !== id)
  entries.push({ id, until })
  save(entries)
  void inboxApi
    .upsertDisposition(id, until > 0 ? new Date(until).toISOString() : null)
    .catch(() => undefined)
}

export function undismissItem(id: string) {
  save(load().filter((e) => e.id !== id))
  void inboxApi.deleteDisposition(id).catch(() => undefined)
}

/** 拉后端处置并合并进本地（后端为准，本地独有保留待同步）。 */
export async function syncDispositionsFromBackend(): Promise<void> {
  try {
    const remote = await inboxApi.listDispositions()
    const now = Date.now()
    const merged = new Map(load().map((e) => [e.id, e]))
    for (const d of remote) {
      const until = d.dismissedUntil ? new Date(d.dismissedUntil).getTime() : 0
      if (until === 0 || until > now) merged.set(d.itemKey, { id: d.itemKey, until })
    }
    save([...merged.values()])
  } catch {
    // 后端不可用时本地处置照常
  }
}
