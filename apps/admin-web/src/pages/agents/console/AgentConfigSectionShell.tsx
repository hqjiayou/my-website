import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'

type EditState = 'clean' | 'dirty' | 'saving' | 'saved' | 'error'

/**
 * 配置子页统一壳：一张卡，标题行（标题 + 行内摘要 + 右侧操作）→ 内容。
 * 不承载业务保存逻辑，只统一视觉层次。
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
}: {
  title: string
  description?: string
  summary?: ReactNode
  editState?: EditState
  editStateLabel?: string
  /** 标题行右侧主操作（如跳转平台页） */
  action?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('space-y-4 rounded-xl border border-admin bg-admin-surface p-4 sm:p-5', className)}>
      <header>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-base font-semibold text-admin">{title}</h2>
            {summary ? <span className="text-xs text-admin-muted">{summary}</span> : null}
            {description ? <p className="basis-full text-sm text-admin-muted">{description}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {action}
            {editState && editState !== 'clean' && editStateLabel ? (
              <span
                className={cn(
                  'sticky top-2 z-[1] shrink-0 rounded-full px-2.5 py-1 text-xs font-medium',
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
        </div>
      </header>
      <div className="min-w-0 space-y-4">{children}</div>
      {actions ? <div className="flex flex-wrap items-center gap-2 border-t border-admin pt-3">{actions}</div> : null}
    </section>
  )
}
