import { X, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

import { cn } from '@/lib/cn'

import { focusInitialInPanel, registerModalLayer } from './modalLayer'

/** 系统管理增删改共用的浮层。普通弹窗点遮罩或按 Esc 关闭；危险确认必须显式选择。 */
export function FormDialog({
  title,
  description,
  closeLabel,
  onClose,
  wide = false,
  size,
  placement = 'center',
  danger = false,
  children,
}: {
  title: string
  description?: string
  closeLabel: string
  onClose: () => void
  wide?: boolean
  size?: 's' | 'm' | 'l'
  placement?: 'center' | 'end'
  danger?: boolean
  children: ReactNode
}) {
  const resolvedSize = size ?? (wide ? 'l' : 'm')
  const titleId = useId()
  const descriptionId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)
  // 页面受控表单每次按键都会重渲染并换掉 onClose 引用；用 ref 持有最新回调，
  // 避免弹层因回调换引用而反复注销/重登记（重登记会把焦点拉回标题，输入框失焦）。
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    previouslyFocused.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    // 危险确认：Esc 由栈顶吞掉且不关闭，避免绕过显式确认；嵌套时只处理最上层。
    const release = registerModalLayer({
      panel,
      onEscape: danger ? null : () => onCloseRef.current(),
    })
    const focusTimer = window.setTimeout(() => {
      if (panel) focusInitialInPanel(panel, titleRef.current)
    }, 0)
    return () => {
      window.clearTimeout(focusTimer)
      release()
      const restore = previouslyFocused.current
      if (restore && document.contains(restore)) {
        restore.focus?.()
      }
    }
  }, [danger])

  const widthClass =
    placement === 'end'
      ? 'h-full w-full max-w-[560px]'
      : resolvedSize === 's'
        ? 'max-w-[400px]'
        : resolvedSize === 'l'
          ? 'max-w-[720px]'
          : 'max-w-[560px]'

  function requestClose() {
    if (danger) return
    onCloseRef.current()
  }

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex',
        placement === 'end' ? 'justify-end' : 'items-center justify-center p-4',
      )}
    >
      <button
        type="button"
        className="admin-overlay absolute inset-0"
        aria-label={closeLabel}
        tabIndex={-1}
        onClick={danger ? undefined : requestClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cn(
          'shadow-admin-overlay relative z-10 flex w-full flex-col border border-admin bg-admin-surface outline-none motion-safe:transition-transform',
          placement === 'end' ? 'h-full border-y-0 border-r-0' : 'max-h-[min(90vh,48rem)] overflow-hidden rounded-xl',
          widthClass,
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-admin px-5">
          <div className="flex min-w-0 items-center gap-3">
            {danger ? (
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-admin-danger-muted text-admin-danger">
                <TriangleAlert className="h-5 w-5" aria-hidden />
              </span>
            ) : null}
            <div className="min-w-0">
              <h2
                id={titleId}
                ref={titleRef}
                tabIndex={-1}
                className="truncate text-base font-semibold text-admin outline-none"
              >
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="truncate text-sm text-admin-muted">
                  {description}
                </p>
              ) : null}
            </div>
          </div>
          {danger ? null : (
            <button
              type="button"
              onClick={requestClose}
              className="admin-icon-button admin-focus-ring inline-flex"
              aria-label={closeLabel}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
      </div>
    </div>
  )
}
