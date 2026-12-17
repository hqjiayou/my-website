import { useEffect, useSyncExternalStore } from 'react'

/**
 * 顶栏面包屑末级（V5 单一外壳）：详情类页面（如 Agent Studio）登记当前对象名，
 * 全局 Header 在「页面标题」后追加一级；页面卸载即清除。
 */
let current: string | null = null
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

export function setPageCrumb(label: string | null) {
  if (current === label) return
  current = label
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePageCrumbValue(): string | null {
  return useSyncExternalStore(subscribe, () => current, () => null)
}

export function usePageCrumb(label: string | null | undefined) {
  useEffect(() => {
    setPageCrumb(label ?? null)
    return () => setPageCrumb(null)
  }, [label])
}
