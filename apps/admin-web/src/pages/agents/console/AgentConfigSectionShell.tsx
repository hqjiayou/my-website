import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'

type EditState = 'clean' | 'dirty' | 'saving' | 'saved' | 'error'

/**
 * 配置子页统一壳：连续工作面，弱边框，减少边框套边框。
 * variant=studio：Build `?cap=` 同屏嵌入——去掉页面级大标题/描述（外层已有返回条），保留 summary/action/编辑态。
 */
export function AgentConfigSectionShell({
  title,
  description,
  summary,
  editState,
  editStateLabel,
  action,
  actions,
  children,
  className,
  variant = 'default',
}: {
  title: string
  description?: string
  summary?: ReactNode
  editState?: EditState
  editStateLabel?: string
  action?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  variant?: 'default' | 'studio'
}) {
  const studio = variant === 'studio'
  const showTitle = !studio && Boolean(title)
  const showDescription = !studio && Boolean(description)
  const showHeader = showTitle || showDescription || Boolean(summary) || Boolean(action) || Boolean(editState)

  return (
    <section className={cn('flex min-h-0 flex-1 flex-col', className)}>
      {showHeader ? (
        <header className={cn('flex flex-wrap items-center justify-between gap-3', studio ? 'mb-3' : 'mb-4')}>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            {showTitle ? (
              <h2
                data-testid="agent-config-page-title"
                className="text-v5-title font-semibold tracking-[-0.25px] text-admin"
              >
                {title}
              </h2>
            ) : null}
            {summary ? <span className="text-v5-sm text-admin-muted">{summary}</span> : null}
            {showDescription ? <p className="basis-full text-v5-sm text-admin-muted">{description}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {action}
            {editState && editState !== 'clean' && editStateLabel ? (
              <span
                className={cn(
                  'sticky top-2 z-[1] shrink-0 rounded-md px-2.5 py-1 text-v5-sm font-medium',
                  editState === 'dirty' && 'bg-warning-muted text-warning-emphasis',
                  editState === 'saving' && 'bg-info-muted text-info-emphasis',
                  editState === 'saved' && 'bg-success-muted text-success-emphasis',
                  editState === 'error' && 'bg-danger-muted text-danger-emphasis',
                )}
                role={editState === 'error' ? 'alert' : 'status'}
              >
                {editStateLabel}
              </span>
            ) : null}
          </div>
        </header>
      ) : null}
      <div className="min-h-0 min-w-0 flex-1">{children}</div>
      {actions ? <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-admin-subtle pt-3">{actions}</div> : null}
    </section>
  )
}
