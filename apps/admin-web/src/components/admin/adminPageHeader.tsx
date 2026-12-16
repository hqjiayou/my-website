import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { cn } from '@/lib/cn'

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
      <div className="flex min-h-v5-md flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-v5-title text-v5-text">{title}</h1>
          {description ? <div className="mt-1 max-w-3xl text-v5-sm text-v5-secondary">{description}</div> : null}
        </div>
        {action ? (
          <div className="flex shrink-0 items-center gap-2" data-testid={actionTestId}>
            {action}
          </div>
        ) : null}
      </div>

      {hint ? <div className="mt-2 max-w-3xl text-v5-sm text-v5-tertiary">{hint}</div> : null}
    </header>
  )
}
