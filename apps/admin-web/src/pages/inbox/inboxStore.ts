/**
 * V6 值班台 · 处置持久化：localStorage 即时生效 + 后端表同步（G3，跨设备一致）。
 * 同步結果以 Promise<boolean> 回報：false=未落庫，UI 不得 toast 全局成功。
 * 無 agent:update 時 caller 傳 sync:false，只做本地處置、不發必 403 的請求。
 */
import { inboxApi } from '@/api'
const KEY = 'admin-web.inbox.dismissed.v1'

interface DismissedEntry {
  id: string
  /** 到期时间戳；0 = 永久忽略。 */
  until: number
  /** 已成功同步到后端；同步对账时后端已删的 synced 条目本地一并移除（#298 UoW-2）。 */
  synced?: boolean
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

export function dismissItem(
  id: string,
  snoozeDays = 0,
  options: { sync?: boolean } = {},
): Promise<boolean> {
  const until = snoozeDays > 0 ? Date.now() + snoozeDays * 86400000 : 0
  const entries = load().filter((e) => e.id !== id)
  entries.push({ id, until })
  save(entries)
  if (options.sync === false) return Promise.resolve(false)
  return inboxApi
    .upsertDisposition(id, until > 0 ? new Date(until).toISOString() : null)
    .then(() => {
      const cur = load()
      const entry = cur.find((e) => e.id === id && e.until === until)
      if (entry) {
        entry.synced = true
        save(cur)
      }
      return true
    })
    .catch(() => false)
}

export function undismissItem(
  id: string,
  options: { sync?: boolean } = {},
): Promise<boolean> {
  save(load().filter((e) => e.id !== id))
  if (options.sync === false) return Promise.resolve(false)
  return inboxApi
    .deleteDisposition(id)
    .then(() => true)
    .catch(() => false)
}

/** 拉后端处置并合并进本地（后端为准，本地独有保留待同步）。 */
export async function syncDispositionsFromBackend(): Promise<void> {
  try {
    const remote = await inboxApi.listDispositions()
    const now = Date.now()
    // 只进不出修复（#298 UoW-2）：未同步的本地处置保留待同步；
    // 已同步但后端已不存在（他端 undo）→ 本地移除，删除能传播。
    const merged = new Map(load().filter((e) => !e.synced).map((e) => [e.id, e]))
    for (const d of remote) {
      const until = d.dismissedUntil ? new Date(d.dismissedUntil).getTime() : 0
      if (until === 0 || until > now) merged.set(d.itemKey, { id: d.itemKey, until, synced: true })
    }
    save([...merged.values()])
  } catch {
    // 后端不可用时本地处置照常
  }
}
