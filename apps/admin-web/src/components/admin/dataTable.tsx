import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/page/errorState'
import { isRawErrorText } from '@/components/page/errorText'
import { cn } from '@/lib/cn'

import { adminFilterFieldClass } from './controls'
import { DataTableEmptyState } from './table/DataTableEmptyState'
import { DataTableSortHeader } from './table/DataTableSortHeader'
import { shouldIgnoreRowClick, sortClientPageRows, toggleSortOrder } from './table/tableHelpers'
import type {
  DataTableColumnDef,
  TableEmptyKind,
  TableSortOrder,
  TableSortScope,
} from './table/types'
import { Select } from '@/components/admin/select'

/** @deprecated 使用 DataTableColumnDef；保留别名以兼容现有页面 import。 */
export type DataTableColumn<T> = DataTableColumnDef<T>

export interface DataTablePagination {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  pageSizeOptions?: number[]
  onPageSizeChange?: (pageSize: number) => void
}

export interface DataTableSortProps {
  columnId: string | null
  order: TableSortOrder
  scope: TableSortScope
  onChange: (next: { columnId: string; order: TableSortOrder }) => void
}

export interface DataTableSelectionProps<T> {
  selectedKeys: Array<string | number>
  onChange: (keys: Array<string | number>) => void
  isRowSelectable?: (row: T) => boolean
}

export interface DataTableProps<T> {
  columns: DataTableColumnDef<T>[]
  data: T[]
  rowKey: (row: T) => string | number
  isLoading?: boolean
  isError?: boolean
  errorMessage?: string
  emptyMessage?: string
  emptyKind?: TableEmptyKind
  emptyDescription?: string
  emptyAction?: ReactNode
  onClearFilters?: () => void
  onRetry?: () => void
  pagination?: DataTablePagination
  sort?: DataTableSortProps
  selection?: DataTableSelectionProps<T>
  className?: string
  /** 传到 `<table>`；列表页可用 `table-fixed` 配列宽，避免宽屏把列拉开。 */
  tableClassName?: string
  /**
   * 行鼠标点击（可选）。不在 `<tr>` 上模拟 link/键盘导航；
   * 来自控件/链接/文本选择的事件会被忽略。主导航应提供真实 Link。
   */
  onRowClick?: (row: T) => void
  /** V5 列表模板：comfortable 行高 44（G4-B 新殼推廣頁）、default 36、dense 32，表头 32 且吸顶。不传则保持旧样式。 */
  density?: 'comfortable' | 'default' | 'dense'
}

const pageButtonClass =
  'inline-flex h-8 min-w-8 items-center justify-center rounded-md px-2 text-v5-sm font-medium text-admin transition hover:bg-primary/7 disabled:opacity-50 max-sm:min-h-11 max-sm:min-w-11'

/**
 * 能力底座表体：旧调用（仅 columns/data/pagination/loading/error/empty）保持行为不变。
 * 排序/选择/空态种类通过可选 props 启用；业务筛选与权限留在页面层。
 */
/** V5 <640 卡片：首列为标题，id=actions 为右上操作，其余为「标签：值」行；可用 column.mobile 覆盖。 */
function mobileRole<T>(column: DataTableColumnDef<T>, index: number) {
  if (column.mobile) return column.mobile
  if (column.id === 'actions') return 'actions'
  return index === 0 ? 'title' : 'field'
}

function mobileLabel<T>(column: DataTableColumnDef<T>) {
  if (column.mobileLabel != null) return column.mobileLabel
  return typeof column.header === 'string' ? column.header : undefined
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  isLoading = false,
  isError = false,
  errorMessage,
  emptyMessage,
  emptyKind = 'empty',
  emptyDescription,
  emptyAction,
  onClearFilters,
  onRetry,
  pagination,
  sort,
  selection,
  className,
  tableClassName,
  onRowClick,
  density,
}: DataTableProps<T>) {
  const { t } = useTranslation('common')
  const showSelection = selection != null
  const colSpan = columns.length + (showSelection ? 1 : 0)
  const totalPages = pagination ? Math.max(1, Math.ceil(pagination.total / pagination.pageSize)) : 1
  const skeletonRows = 4

  const displayRows = useMemo(() => {
    if (!sort || sort.scope !== 'client-page' || !sort.columnId) return data
    return sortClientPageRows(data, columns, sort)
  }, [columns, data, sort])

  const hasRows = displayRows.length > 0
  const showErrorBanner = isError && hasRows
  const selectablePageKeys = selection
    ? displayRows
        .filter((row) => selection.isRowSelectable?.(row) ?? true)
        .map((row) => rowKey(row))
    : []
  const allPageSelected =
    selectablePageKeys.length > 0 &&
    selectablePageKeys.every((key) => selection?.selectedKeys.some((item) => item === key))

  return (
    <div className={cn('admin-table-shell', className)}>
      {showErrorBanner ? (
        <div
          role="alert"
          data-testid="data-table-error-banner"
          className="flex flex-wrap items-center gap-3 border-b border-danger/35 bg-danger-muted px-4 py-3"
        >
          <p className="min-w-0 flex-1 text-v5-sm text-danger-emphasis">
            {errorMessage && !isRawErrorText(errorMessage) ? errorMessage : t('table.error')}
            {errorMessage && isRawErrorText(errorMessage) ? (
              <span className="mt-0.5 block break-words text-admin-muted">{errorMessage}</span>
            ) : null}
          </p>
          {onRetry ? (
            <button type="button" className={pageButtonClass} onClick={onRetry}>
              {t('table.retry')}
            </button>
          ) : null}
        </div>
      ) : null}
      {/* V5：≥640 不设横向滚动容器，表头才能相对内容区吸顶；<640 由 CSS 改卡片或横滚 */}
      <div className={density ? 'min-w-0 max-w-full max-sm:overflow-x-auto' : 'min-w-0 max-w-full overflow-x-auto'}>
        <table
          className={cn(
            'admin-data-table',
            density && 'admin-data-table-v5',
            density === 'dense' && 'admin-data-table-dense',
            density === 'comfortable' && 'admin-data-table-comfortable',
            tableClassName,
          )}
        >
          <thead>
            <tr>
              {showSelection ? (
                <th className="w-10" data-mobile={density ? 'select' : undefined} data-label={density ? t('table.selectPage') : undefined}>
                  <input
                    type="checkbox"
                    className="admin-v4-checkbox"
                    aria-label={t('table.selectPage')}
                    checked={allPageSelected}
                    disabled={selectablePageKeys.length === 0 || isLoading || isError}
                    onChange={(event) => {
                      if (!selection) return
                      const checked = event.target.checked
                      if (checked) {
                        const next = [...selection.selectedKeys]
                        for (const key of selectablePageKeys) {
                          if (!next.some((item) => item === key)) next.push(key)
                        }
                        selection.onChange(next)
                      } else {
                        const pageSet = new Set(selectablePageKeys)
                        selection.onChange(selection.selectedKeys.filter((key) => !pageSet.has(key)))
                      }
                    }}
                  />
                </th>
              ) : null}
              {columns.map((column) => {
                const sortable = Boolean(column.sortable && sort)
                const active = sort?.columnId === column.id
                const ariaSort = !sortable
                  ? undefined
                  : active
                    ? sort!.order === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                return (
                  <th
                    key={column.id}
                    className={column.headerClassName}
                    aria-sort={ariaSort}
                  >
                    {sortable && sort ? (
                      <DataTableSortHeader
                        label={column.header}
                        active={Boolean(active)}
                        order={sort.order}
                        scope={sort.scope}
                        onToggle={() => {
                          const next = toggleSortOrder(
                            { columnId: sort.columnId, order: sort.order, scope: sort.scope },
                            column.id,
                          )
                          sort.onChange(next)
                        }}
                      />
                    ) : (
                      column.header
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: skeletonRows }, (_, index) => (
                <tr key={`skeleton-${index}`}>
                  {showSelection ? (
                    <td>
                      <div className="admin-skeleton h-3 w-3" />
                    </td>
                  ) : null}
                  {columns.map((column) => (
                    <td key={column.id}>
                      <div className="admin-skeleton h-3 w-full max-w-40" />
                    </td>
                  ))}
                </tr>
              ))
            ) : isError && !hasRows ? (
              <tr>
                <td colSpan={colSpan} className="py-10">
                  <ErrorState
                    compact
                    title={errorMessage && !isRawErrorText(errorMessage) ? errorMessage : t('table.error')}
                    detail={errorMessage && isRawErrorText(errorMessage) ? errorMessage : null}
                    onRetry={onRetry}
                  />
                </td>
              </tr>
            ) : displayRows.length === 0 ? (
              <tr>
                <td colSpan={colSpan}>
                  <DataTableEmptyState
                    kind={emptyKind}
                    title={emptyMessage}
                    description={emptyDescription}
                    action={emptyAction}
                    onClearFilters={onClearFilters}
                  />
                </td>
              </tr>
            ) : (
              displayRows.map((row) => {
                const key = rowKey(row)
                const selectable = selection?.isRowSelectable?.(row) ?? true
                const selected = selection?.selectedKeys.some((item) => item === key) ?? false
                const clickable = onRowClick != null
                return (
                  <tr
                    key={key}
                    data-row-key={key}
                    className={cn('admin-table-hover', selected && 'bg-primary/8', clickable && 'cursor-pointer')}
                    aria-selected={showSelection ? selected : undefined}
                    // V5（§11.2 / §11.7）：可点行可用键盘聚焦，Enter 打开，↑↓ 在行间移动
                    tabIndex={density && clickable ? 0 : undefined}
                    onKeyDown={
                      density && clickable
                        ? (event) => {
                            if (event.target !== event.currentTarget) return
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              onRowClick(row)
                            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                              event.preventDefault()
                              const sibling =
                                event.key === 'ArrowDown'
                                  ? event.currentTarget.nextElementSibling
                                  : event.currentTarget.previousElementSibling
                              if (sibling instanceof HTMLElement) sibling.focus()
                            }
                          }
                        : undefined
                    }
                    onClick={
                      clickable
                        ? (event) => {
                            if (shouldIgnoreRowClick(event)) return
                            onRowClick(row)
                          }
                        : undefined
                    }
                  >
                    {showSelection ? (
                      <td data-mobile="select" onClick={(event) => event.stopPropagation()}>
                        <input
                          type="checkbox"
                          className="admin-v4-checkbox"
                          aria-label={t('table.selectRow')}
                          checked={selected}
                          disabled={!selectable}
                          title={!selectable ? t('table.rowNotSelectable') : undefined}
                          onChange={(event) => {
                            if (!selection || !selectable) return
                            const checked = event.target.checked
                            if (checked) {
                              selection.onChange(
                                selection.selectedKeys.some((item) => item === key)
                                  ? selection.selectedKeys
                                  : [...selection.selectedKeys, key],
                              )
                            } else {
                              selection.onChange(selection.selectedKeys.filter((item) => item !== key))
                            }
                          }}
                        />
                      </td>
                    ) : null}
                    {columns.map((column, columnIndex) => (
                      <td
                        key={column.id}
                        className={cn('admin-table-row', column.className)}
                        data-mobile={density ? mobileRole(column, columnIndex) : undefined}
                        data-label={density ? mobileLabel(column) : undefined}
                      >
                        {column.cell(row)}
                      </td>
                    ))}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {pagination && (pagination.total > pagination.pageSize || pagination.onPageSizeChange) ? (
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-admin px-4 py-3">
          <span className="text-v5-sm text-admin-muted">{t('table.paginationTotal', { total: pagination.total })}</span>
          <div className="flex flex-wrap items-center gap-2">
            {pagination.pageSizeOptions && pagination.onPageSizeChange ? (
              <label className="flex items-center gap-1.5 text-v5-sm text-admin-muted">
                <span>{t('table.pageSize')}</span>
                <Select
                  className={cn(adminFilterFieldClass, 'w-auto min-w-16')}
                  value={pagination.pageSize}
                  aria-label={t('table.pageSize')}
                  onChange={(event) => pagination.onPageSizeChange?.(Number(event.target.value))}
                >
                  {pagination.pageSizeOptions.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </Select>
              </label>
            ) : null}
            {pagination.total > pagination.pageSize ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => pagination.onPageChange(pagination.page - 1)}
                  className={pageButtonClass}
                  aria-label={t('table.prev')}
                >
                  {t('table.prev')}
                </button>
                <span
                  className="inline-flex h-8 min-w-8 items-center justify-center rounded-md bg-admin-primary px-2 text-v5-sm font-medium text-admin-on-primary tabular-nums max-sm:min-h-11 max-sm:min-w-11"
                  aria-current="page"
                >
                  {pagination.page}
                </span>
                <span className="px-1 text-v5-sm text-admin-muted tabular-nums">/ {totalPages}</span>
                <button
                  type="button"
                  disabled={pagination.page >= totalPages}
                  onClick={() => pagination.onPageChange(pagination.page + 1)}
                  className={pageButtonClass}
                  aria-label={t('table.next')}
                >
                  {t('table.next')}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
