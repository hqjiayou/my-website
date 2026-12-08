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
  options?: { storageKey?: string },
) {
  const storageKey = options?.storageKey
  const [hiddenIds, setHiddenIds] = useState<string[]>(() => {
    if (!storageKey) return []
    return sanitizeHiddenColumnIds(columns, readStoredStringArray(storageKey) ?? [])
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
    persist([])
  }, [persist])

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
