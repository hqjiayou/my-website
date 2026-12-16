import { RefreshCw, RotateCcw, Search, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { v5FieldClass, v5GhostButtonClass } from '@/components/admin/v5Controls'
import { cn } from '@/lib/cn'

/**
 * V5 列表页模板（DESIGN_SYSTEM v5 §4、§11.7）：
 * 页头（标题 18 + 说明，主操作在页头右侧）→ 工具栏（搜索 240 + 筛选，右侧重置/刷新；有选中项时换成批量操作栏）→ 表格。
 */
export function ListPage({
  title,
  description,
  actions,
  toolbar,
  children,
  testId,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  toolbar?: ReactNode
  children: ReactNode
  testId?: string
}) {
  return (
    <section className="flex min-w-0 flex-col" data-testid={testId}>
      <header className="mb-4 flex min-h-v5-md flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-v5-title text-v5-text">{title}</h1>
          {description ? <div className="mt-1 max-w-3xl text-v5-sm text-v5-secondary">{description}</div> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2" data-testid="list-page-actions">{actions}</div> : null}
      </header>
      {toolbar}
      {children}
    </section>
  )
}

export interface ListToolbarProps {
  search?: { value: string; onChange: (value: string) => void; placeholder: string }
  filters?: ReactNode
  /** 有筛选时显示「重置」。 */
  onReset?: () => void
  canReset?: boolean
  onRefresh?: () => void
  refreshing?: boolean
  end?: ReactNode
  selectedCount?: number
  bulkActions?: ReactNode
  onClearSelection?: () => void
}

/** 输入框内 / 选中文字时不响应单键快捷键（§11.2）。 */
function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

export function ListToolbar({
  search,
  filters,
  onReset,
  canReset = false,
  onRefresh,
  refreshing = false,
  end,
  selectedCount = 0,
  bulkActions,
  onClearSelection,
}: ListToolbarProps) {
  const { t } = useTranslation('common')
  const inputRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState(search?.value ?? '')
  const external = search?.value ?? ''
  const onSearch = search?.onChange

  // URL 变化（后退 / 重置）时同步输入框（渲染期比对，避免 effect 里 setState）
  const [syncedExternal, setSyncedExternal] = useState(external)
  if (syncedExternal !== external) {
    setSyncedExternal(external)
    setDraft(external)
  }

  // 300ms 防抖写回 URL
  useEffect(() => {
    if (!onSearch || draft === external) return
    const timer = window.setTimeout(() => onSearch(draft.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [draft, external, onSearch])

  // 「/」聚焦搜索框
  useEffect(() => {
    if (!search) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || isTypingTarget(event.target)) return
      event.preventDefault()
      inputRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [search])

  if (selectedCount > 0) {
    return (
      <div
        className="mb-3 flex h-v5-md items-center gap-2 rounded-v5-sm bg-v5-selected px-2"
        data-testid="list-bulk-bar"
        role="toolbar"
        aria-label={t('table.selectedCount', { count: selectedCount })}
      >
        <span className="px-1 text-v5-base text-v5-text">{t('table.selectedCount', { count: selectedCount })}</span>
        <div className="flex items-center gap-1">{bulkActions}</div>
        <button type="button" className={cn(v5GhostButtonClass, 'ml-auto')} onClick={onClearSelection}>
          <X className="h-3.5 w-3.5" aria-hidden />
          {t('table.clearSelection')}
        </button>
      </div>
    )
  }

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="list-toolbar" role="toolbar">
      {search ? (
        <label className="relative w-full sm:w-auto">
          <span className="sr-only">{search.placeholder}</span>
          <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-v5-tertiary" aria-hidden />
          <input
            ref={inputRef}
            type="search"
            data-testid="list-search"
            value={draft}
            placeholder={search.placeholder}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && draft) {
                event.preventDefault()
                setDraft('')
              }
            }}
            className={cn(v5FieldClass, 'w-full pl-7 sm:w-60')}
          />
        </label>
      ) : null}
      {filters}
      <div className="ml-auto flex items-center gap-1">
        {onReset && canReset ? (
          <button type="button" className={v5GhostButtonClass} onClick={onReset} data-testid="list-reset">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            {t('table.reset')}
          </button>
        ) : null}
        {onRefresh ? (
          <button type="button" className={v5GhostButtonClass} onClick={onRefresh} aria-label={t('table.refresh')}>
            <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} aria-hidden />
            {t('table.refresh')}
          </button>
        ) : null}
        {end}
      </div>
    </div>
  )
}
