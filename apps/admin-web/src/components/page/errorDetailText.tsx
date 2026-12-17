import { useTranslation } from 'react-i18next'

import { isRawErrorText } from './errorText'

/**
 * 分区内联错误的补充说明：服务端给了本地化文案就直接显示；英文原文（如 "mock: unhandled GET …"）
 * 收进可展开的「查看详情」，页面上只留中文错误说明（§9 / §11.3）。
 */
export function ErrorDetailText({ error }: { error: unknown }) {
  const { t } = useTranslation('common')
  const message = error instanceof Error ? error.message : ''
  if (!message) return null
  if (!isRawErrorText(message)) return <p className="text-v5-sm text-admin-muted">{message}</p>
  return (
    <details className="text-v5-sm text-admin-muted">
      <summary className="cursor-pointer select-none">{t('errorState.details')}</summary>
      <p className="mt-1 break-all font-mono">{message}</p>
    </details>
  )
}
