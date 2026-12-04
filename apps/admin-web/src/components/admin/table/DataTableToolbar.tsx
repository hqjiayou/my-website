import { RefreshCw, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/cn'

import { adminSecondaryButtonClass } from '../controls'
import { SearchToolbar } from '../searchToolbar'

/**
 * 工具栏层次。
 * - default：左搜索+筛选+重置/刷新，右 trailing（兼容旧列表）
 * - list：左 筛选+重置，右 刷新+trailing+主操作（对齐 agent-admin-ui-style-design）
 */
export function DataTableToolbar({
  value,
  onChange,
  onSearch,
  onReset,
  onRefresh,
  placeholder,
  isRefreshing,
  debounceMs,
  showSearch = true,
  filters,
  trailing,
  className,
  layout = 'default',
}: {
  value: string
  onChange: (value: string) => void
  onSearch?: () => void
  onReset: () => void
  onRefresh: () => void
  placeholder?: string
  isRefreshing?: boolean
  debounceMs?: number
  showSearch?: boolean
  filters?: ReactNode
  trailing?: ReactNode
  className?: string
  layout?: 'default' | 'list'
}) {
  const { t } = useTranslation('common')

  if (layout === 'list') {
    return (
      <div className={cn('flex w-full flex-wrap items-center justify-between gap-3', className)}>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {filters}
          <button type="button" onClick={onReset} className={adminSecondaryButtonClass}>
            <RotateCcw className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
            {t('table.reset')}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className={adminSecondaryButtonClass}
          >
            <RefreshCw className={cn('h-3.5 w-3.5 shrink-0', isRefreshing && 'animate-spin')} strokeWidth={1.5} />
            {t('table.refresh')}
          </button>
          {trailing}
        </div>
      </div>
    )
  }

  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <SearchToolbar
        value={value}
        onChange={onChange}
        onSearch={onSearch}
        onReset={onReset}
        onRefresh={onRefresh}
        placeholder={placeholder}
        isRefreshing={isRefreshing}
        debounceMs={debounceMs}
        showSearch={showSearch}
        extra={filters}
        className="min-w-0 flex-1"
      />
      {trailing ? <div className="flex flex-wrap items-center gap-2">{trailing}</div> : null}
    </div>
  )
}
