import { MoreHorizontal } from 'lucide-react'
import { Children, Fragment, isValidElement, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { cn } from '@/lib/cn'

import { registerModalLayer } from './modalLayer'
import { v5GhostButtonClass } from './v5Controls'

const NARROW_QUERY = '(max-width: 639.98px)'

function useIsNarrow() {
  const [narrow, setNarrow] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(NARROW_QUERY).matches
      : false,
  )
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mql = window.matchMedia(NARROW_QUERY)
    const onChange = () => setNarrow(mql.matches)
    onChange()
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])
  return narrow
}

/** 把 action（可能是 Fragment）摊平成独立的操作节点。 */
function flattenActions(action: ReactNode): ReactNode[] {
  const out: ReactNode[] = []
  Children.forEach(action, (child) => {
    // 页面若用一层纯布局 div 包住多个操作，同样摊平，否则 <640 无法收进「⋯」
    const el = isValidElement<{ children?: ReactNode; onClick?: unknown }>(child)
      ? (child as ReactElement<{ children?: ReactNode; onClick?: unknown }>)
      : null
    if (el && (el.type === Fragment || (el.type === 'div' && el.props.onClick == null))) {
      out.push(...flattenActions(el.props.children))
    } else if (child != null && child !== false) {
      out.push(child)
    }
  })
  return out
}

/**
 * V5 §10：<640 页头只留主操作（最后一个），其余收进「⋯」。
 * 面板挂在页头内（不 portal），Esc 经弹层栈关闭并把焦点还给「⋯」；点外部或点任一操作后收起。
 */
function PageHeaderActions({ action, testId }: { action: ReactNode; testId: string }) {
  const { t } = useTranslation('common')
  const narrow = useIsNarrow()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const items = flattenActions(action)
  const folded = narrow && items.length > 1
  // 变宽后不再折叠：面板随之视为关闭（不在 effect 里 setState）。
  const isOpen = open && folded

  useEffect(() => {
    if (!isOpen) return
    const release = registerModalLayer({
      panel: panelRef.current,
      lockScroll: false,
      onEscape: () => {
        setOpen(false)
        triggerRef.current?.focus()
      },
    })
    const first = panelRef.current?.querySelector<HTMLElement>('button:not([disabled]), a[href]')
    first?.focus()
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current?.contains(event.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      release()
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [isOpen])

  if (!folded) {
    return (
      <div className="flex shrink-0 items-center gap-2" data-testid={testId}>
        {action}
      </div>
    )
  }

  const primary = items[items.length - 1]
  const rest = items.slice(0, -1)
  return (
    <div ref={rootRef} className="relative flex shrink-0 items-center gap-2" data-testid={testId}>
      <button
        ref={triggerRef}
        type="button"
        className={cn(v5GhostButtonClass, 'size-v5-sm px-0')}
        aria-label={t('moreActions')}
        aria-haspopup="true"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        data-testid="page-header-more"
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal className="size-4" aria-hidden />
      </button>
      {primary}
      {isOpen ? (
        <div
          id={panelId}
          ref={panelRef}
          data-testid="page-header-more-panel"
          className="absolute top-full right-0 z-30 mt-1 flex min-w-44 flex-col gap-1 rounded-v5-md border border-v5-border bg-v5-elevated p-1 shadow-v5-pop [&>*]:w-full [&>*]:justify-start"
          onClick={() => setOpen(false)}
        >
          {rest}
        </div>
      ) : null}
    </div>
  )
}

export interface AdminBreadcrumbItem {
  label: string
  to?: string
}

interface AdminPageHeaderProps {
  title: string
  description?: ReactNode
  breadcrumbs?: AdminBreadcrumbItem[]
  action?: ReactNode
  hint?: ReactNode
  className?: string
  /** 页头操作区 testid（列表模板用 list-page-actions）。 */
  actionTestId?: string
}

export function AdminPageHeader({
  title,
  description,
  breadcrumbs,
  action,
  hint,
  className,
  actionTestId = 'page-header-actions',
}: AdminPageHeaderProps) {
  const { t } = useTranslation('common')

  return (
    <header className={cn('mb-4 shrink-0', className)}>
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <nav className="mb-2 flex flex-wrap items-center gap-2 text-v5-sm text-v5-secondary" aria-label={t('breadcrumb')}>
          {breadcrumbs.map((item, index) => {
            const isCurrent = index === breadcrumbs.length - 1
            return (
              <span key={`${item.label}-${index}`} className="inline-flex items-center gap-2">
                {index > 0 ? <span aria-hidden>/</span> : null}
                {item.to && !isCurrent ? (
                  <Link to={item.to} className="transition hover:text-v5-text">
                    {item.label}
                  </Link>
                ) : (
                  <span className={isCurrent ? 'font-medium text-v5-text' : undefined}>{item.label}</span>
                )}
              </span>
            )
          })}
        </nav>
      ) : null}

      {/* V5 页头（DESIGN_SYSTEM v5 §4 / §11.7）：18/600 标题 + 12 次要说明；主操作在右，所有页面同一位置 */}
      <div
        className={cn(
          'flex min-h-v5-md flex-wrap justify-between gap-3',
          // 无说明时标题与右侧操作垂直居中（右侧按钮比 18 标题行高，顶对齐会显得标题偏上）
          description ? 'items-start' : 'items-center',
        )}
      >
        <div className="min-w-0 flex-1">
          <h1 className="text-v5-title text-v5-text">{title}</h1>
          {description ? <div className="mt-1 max-w-3xl text-v5-sm text-v5-secondary">{description}</div> : null}
        </div>
        {action ? <PageHeaderActions action={action} testId={actionTestId} /> : null}
      </div>

      {hint ? <div className="mt-2 max-w-3xl text-v5-sm text-v5-tertiary">{hint}</div> : null}
    </header>
  )
}
