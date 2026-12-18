type Listener = () => void

const dirtyKeys = new Map<string, boolean>()
const listeners = new Set<Listener>()

function emit() {
  listeners.forEach((listener) => listener())
}

/** 登记某一编辑域是否有未保存草稿（跨组件聚合，供配置区统一拦截）。 */
export function setUnsavedDirtyKey(key: string, dirty: boolean) {
  const wasDirty = dirtyKeys.get(key) === true
  if (dirty === wasDirty) return
  if (dirty) dirtyKeys.set(key, true)
  else dirtyKeys.delete(key)
  emit()
}

export function subscribeUnsavedDirty(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 某 Agent 是否有未保存草稿（dirty key 形如 agent-prompt-{id} / agent-chain-{id}-{mode} 等）。 */
export function hasUnsavedDirtyForAgent(agentId: number): boolean {
  for (const [key, dirty] of dirtyKeys) {
    if (dirty && (key.endsWith(`-${agentId}`) || key.includes(`-${agentId}-`))) return true
  }
  return false
}

export function getUnsavedDirtySnapshot() {
  for (const dirty of dirtyKeys.values()) {
    if (dirty) return true
  }
  return false
}

/** ?cap= 抽屜內編輯域的 dirty key：抽屜面板經 FormDialog 上報後由 Build 橋接登記。 */
export const STUDIO_CAP_DRAWER_DIRTY_KEY = 'studio-cap-drawer'

export function getStudioCapDrawerDirtySnapshot() {
  for (const [key, dirty] of dirtyKeys) {
    if (dirty && key.startsWith(STUDIO_CAP_DRAWER_DIRTY_KEY)) return true
  }
  return false
}

let capNavigationAllowance = false

/**
 * 抽屜自身已確認放棄（FormDialog 關閉確認 / 抽屜內頁籤確認）後的一次性放行：
 * 隨後的 cap search 導航不再被守衛二次攔截。只放行緊接著的一次 cap 變化。
 */
export function allowNextStudioCapNavigation() {
  capNavigationAllowance = true
  // 導航在同一 tick 內經 blocker 判定；未被消費即過期，不留給之後的無關 cap 變化。
  queueMicrotask(() => {
    capNavigationAllowance = false
  })
}

export function consumeStudioCapNavigationAllowance(): boolean {
  const allowed = capNavigationAllowance
  capNavigationAllowance = false
  return allowed
}

/** 会话过期强制退出等场景：清空全部草稿标记，避免 useBlocker 卡住登出导航。 */
export function clearAllUnsavedDirtyKeys() {
  if (dirtyKeys.size === 0) return
  dirtyKeys.clear()
  emit()
}
