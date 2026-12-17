import { AlertCircle, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { adminSecondaryButtonClass } from '@/components/admin/controls'
import { cn } from '@/lib/cn'

export interface ErrorStateProps {
  /** 标题；缺省为「加载失败」。 */
  title?: ReactNode
  /** 说明；缺省为通用说明。 */
  description?: ReactNode
  /** 原始错误信息（HTTP 状态、路径、异常文本），收进可展开的「查看详情」。 */
  detail?: string | null
  onRetry?: () => void
  retryLabel?: ReactNode
  /** 额外操作（如返回首页）。 */
  action?: ReactNode
  /** 紧凑：表格单元格 / 卡片内使用，去掉大图标留白。 */
  compact?: boolean
  className?: string
}

/**
 * V5 统一错误态：固定中文标题 + 重试，原始错误信息收进「查看详情」（P0-6）。
 * 列表、设置、整页错误都用它，避免各页直接把英文原文摆在页面上。
 */
export function ErrorState({
  title,
  description,
  detail,
  onRetry,
  retryLabel,
  action,
  compact = false,
  className,
}: ErrorStateProps) {
  const { t } = useTranslation('common')
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center gap-2 text-center',
        compact ? 'py-6' : 'py-12',
        className,
      )}
    >
      <AlertCircle className={cn('text-admin-danger', compact ? 'h-5 w-5' : 'h-6 w-6')} aria-hidden />
      <p className="text-v5-base font-medium text-admin">{title ?? t('errorState.title')}</p>
      <p className="max-w-md text-v5-sm text-admin-muted">{description ?? t('errorState.description')}</p>
      {detail ? (
        <details className="max-w-md text-v5-sm text-admin-muted">
          <summary className="cursor-pointer select-none">{t('errorState.details')}</summary>
          <pre className="mt-1 whitespace-pre-wrap break-all rounded-md bg-admin-surface-muted px-2 py-1 text-left font-mono">
            {detail}
          </pre>
        </details>
      ) : null}
      {onRetry || action ? (
        <div className="mt-1 flex items-center gap-2">
          {onRetry ? (
            <button type="button" onClick={onRetry} className={adminSecondaryButtonClass}>
              <RefreshCw className="h-4 w-4" aria-hidden />
              {retryLabel ?? t('errorState.retry')}
            </button>
          ) : null}
          {action}
        </div>
      ) : null}
    </div>
  )
}
