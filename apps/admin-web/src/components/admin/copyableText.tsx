import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { cn } from '@/lib/cn'

interface CopyableTextProps {
  value: string
  /** 顯示值與複製值不同時（如顯示短 model id、複製完整 modelSpec 含協議前綴）。 */
  copyValue?: string
  className?: string
}

export function CopyableText({ value, copyValue, className }: CopyableTextProps) {
  const copiedValue = copyValue ?? value
  const { t } = useTranslation('common')
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(copiedValue)
      setCopied(true)
      toast.success(t('actions.copied'))
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error(t('error.unknown'))
    }
  }

  return (
    <button
      type="button"
      onClick={(event) => {
        // 表格行 onRowClick 等父级点击处理器不应抢走复制。
        event.stopPropagation()
        void handleCopy()
      }}
      className={cn(
        'admin-focus-ring inline-flex max-w-full items-center gap-1.5 rounded-md text-left text-v5-base text-admin transition hover:bg-admin-surface-muted',
        className,
      )}
      title={t('actions.copy')}
      aria-label={`${t('actions.copy')} ${copiedValue}`}
    >
      <span className="min-w-0 break-all font-medium">{value}</span>
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-admin-success" />
      ) : (
        <Copy className="h-3.5 w-3.5 shrink-0 text-admin-muted" />
      )}
    </button>
  )
}
