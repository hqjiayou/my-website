import { useCallback, useMemo, useState } from 'react'

import {
  readStoredStringArray,
  resolveVisibleColumns,
  sanitizeHiddenColumnIds,
  toggleColumnHidden,
  writeStoredStringArray,
} from './tableHelpers'
import type { DataTableColumnDef } from './types'

export function useColumnVisibility<T>(
  columns: Array<Pick<DataTableColumnDef<T>, 'id' | 'hideable' | 'defaultVisible' | 'header'>>,
  options?: { storageKey?: string; defaultHiddenIds?: string[] },
) {
  const storageKey = options?.storageKey
  // 调用方通常传字面量数组；用稳定字符串作依赖，避免每渲重算 / 触发 use-memo 规则。
  const defaultHiddenIdsKey = (options?.defaultHiddenIds ?? []).join('\0')
  const defaultHiddenIds = useMemo(
    () => (defaultHiddenIdsKey === '' ? [] : defaultHiddenIdsKey.split('\0')),
    [defaultHiddenIdsKey],
  )
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => {
    const stored = storageKey ? readStoredStringArray(storageKey) : null
    return sanitizeHiddenColumnIds(columns, stored ?? (options?.defaultHiddenIds ?? []))
  })

  const cleanedHiddenIds = useMemo(
    () => sanitizeHiddenColumnIds(columns, hiddenIds),
    [columns, hiddenIds],
  )

  const visibleColumnIds = useMemo(
    () => resolveVisibleColumns(columns, cleanedHiddenIds),
    [columns, cleanedHiddenIds],
  )

  const visibleColumns = useMemo(
    () => columns.filter((column) => visibleColumnIds.includes(column.id)),
    [columns, visibleColumnIds],
  )

  const persist = useCallback(
    (next: string[]) => {
      const cleaned = sanitizeHiddenColumnIds(columns, next)
      setHiddenIds(cleaned)
      if (storageKey) writeStoredStringArray(storageKey, cleaned)
    },
    [columns, storageKey],
  )

  const toggle = useCallback(
    (columnId: string) => {
      persist(toggleColumnHidden(columns, cleanedHiddenIds, columnId))
    },
    [columns, cleanedHiddenIds, persist],
  )

  const reset = useCallback(() => {
    persist(defaultHiddenIds)
  }, [defaultHiddenIds, persist])

  const isVisible = useCallback((columnId: string) => visibleColumnIds.includes(columnId), [visibleColumnIds])

  return {
    hiddenIds: cleanedHiddenIds,
    visibleColumnIds,
    visibleColumns,
    isVisible,
    toggle,
    reset,
  }
}
