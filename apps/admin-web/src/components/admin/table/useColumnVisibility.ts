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
  const defaultHiddenIds = useMemo(
    () => options?.defaultHiddenIds ?? [],
    // 调用方通常传字面量数组；以 JSON 稳定化为依赖，避免每渲重量化。
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional stringify
    [JSON.stringify(options?.defaultHiddenIds ?? [])],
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
