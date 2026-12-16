import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { FormDialog } from '@/components/admin/formDialog'
import { Spinner } from '@/components/admin/spinner'
import { v5DangerButtonClass, v5PrimaryButtonClass, v5SecondaryButtonClass } from '@/components/admin/v5Controls'

export interface ConfirmDialogProps {
  title: string
  description: string
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  pending?: boolean
  /** 执行失败时的内联错误（对话框保留，§11.4）。 */
  error?: string | null
  onConfirm: () => void
  onCancel: () => void
}

/**
 * V5 确认框（DESIGN_SYSTEM v5 §11.4）：sm 480；标题写清对象，正文写后果；
 * 危险按钮在右，默认焦点在「取消」；非危险确认 Esc 关闭，危险确认 Esc 被吞掉（沿用 FormDialog 约定，避免绕过显式确认）；
 * 关闭后焦点还给触发元素（FormDialog 负责）；执行中禁止重复提交。
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel,
  danger = false,
  pending = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useTranslation('common')
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => cancelRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [])
  const cancel = cancelLabel ?? t('confirmDialog.cancel')
  return (
    <FormDialog title={title} closeLabel={cancel} onClose={onCancel} size="s" danger={danger}>
      <div data-testid="confirm-dialog">
        <p className="text-v5-base text-v5-secondary">{description}</p>
        {error ? (
          <p role="alert" className="mt-3 text-v5-sm text-v5-danger">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button ref={cancelRef} type="button" className={v5SecondaryButtonClass} onClick={onCancel}>
            {cancel}
          </button>
          <button
            type="button"
            data-testid="confirm-dialog-confirm"
            className={danger ? v5DangerButtonClass : v5PrimaryButtonClass}
            disabled={pending}
            onClick={onConfirm}
          >
            {pending ? <Spinner /> : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    </FormDialog>
  )
}
