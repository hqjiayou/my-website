import { X, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { setUnsavedDirtyKey } from '@/hooks/unsavedDirtyStore'
import { FormDialogDirtyContext, FormDialogIsDirtyContext } from '@/hooks/useFormDialogDirty'
import { cn } from '@/lib/cn'

import { adminFormActionsClass, adminPrimaryButtonClass, adminSecondaryButtonClass } from './controls'

import { focusInitialInPanel, registerModalLayer } from './modalLayer'

/**
 * 系统管理增删改共用的浮层。普通弹窗点遮罩或按 Esc 关闭；危险确认必须显式选择。
 * `dirty`（V4 FE-4d）：有未保存草稿时登记 dirty store（Studio 离开守卫 / 退出登录确认可见），
 * 遮罩、Esc、右上角关闭先弹"未保存"确认；调用方保存成功后直接调 onClose 不经确认。
 */
export function FormDialog({
  title,
  description,
  closeLabel,
  onClose,
  wide = false,
  size,
  placement = 'center',
  danger = false,
  dirty = false,
  onCloseAutoFocus,
  children,
}: {
  title: string
  description?: string
  closeLabel: string
  onClose: () => void
  wide?: boolean
  size?: 's' | 'm' | 'l'
  /** placement=end + wide：加宽到 880（Prompt 专用编辑抽屉）。 */
  placement?: 'center' | 'end'
  danger?: boolean
  dirty?: boolean
  /** 关闭卸载时的焦点落点覆盖；调用 event.preventDefault() 则跳过默认还原到打开前焦点。 */
  onCloseAutoFocus?: (event: { preventDefault: () => void }) => void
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
  const onCloseAutoFocusRef = useRef(onCloseAutoFocus)

  const { t } = useTranslation('common')
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  // 子组件上报的草稿修改（见 useReportFormDialogDirty）。用字符串数组而不是 Set 存。
  const [reportedDirty, setReportedDirty] = useState<readonly string[]>([])
  // 同步写入 ref：子组件的上报 effect 在本次提交后才执行，紧接着的 Esc 也要看到最新值。
  const reportedRef = useRef<readonly string[]>([])
  const reportDirty = useCallback((key: string, value: boolean) => {
    const prev = reportedRef.current
    if (prev.includes(key) !== value) {
      reportedRef.current = value ? [...prev, key] : prev.filter((item) => item !== key)
    }
    setReportedDirty((prev) => {
      if (prev.includes(key) === value) return prev
      return value ? [...prev, key] : prev.filter((item) => item !== key)
    })
  }, [])
  const effectiveDirty = dirty || reportedDirty.length > 0

  const dirtyRef = useRef(effectiveDirty)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    onCloseAutoFocusRef.current = onCloseAutoFocus
  }, [onCloseAutoFocus])

  useEffect(() => {
    dirtyRef.current = effectiveDirty
  }, [effectiveDirty])

  // 每个弹窗实例一个 key；卸载（保存成功 / 放弃）即清除，避免残留标记卡住导航。
  const dirtyKey = `form-dialog:${titleId}`
  useEffect(() => {
    setUnsavedDirtyKey(dirtyKey, effectiveDirty)
    return () => setUnsavedDirtyKey(dirtyKey, false)
  }, [dirtyKey, effectiveDirty])

  // Esc 经弹层栈回调进来，同样走 requestClose（读 ref，免得登记随 dirty 变化重做）。
  const requestCloseRef = useRef<() => void>(() => {})

  useEffect(() => {
    previouslyFocused.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    // V5 §11.2：Esc 关闭最上层（危险确认也关——取消是安全操作，同 Linear）；点遮罩对危险确认仍不关，防误触。
    const release = registerModalLayer({
      panel,
      onEscape: () => (danger ? onCloseRef.current() : requestCloseRef.current()),
    })
    const focusTimer = window.setTimeout(() => {
      if (!panel) return
      // V5 §11.2：表单弹窗初始焦点落在第一个可编辑字段；无字段（或危险确认）时落标题，读屏先读到上下文。
      // 危险确认默认焦点在「取消」（§11.4），即页脚第一个按钮。
      const firstField = danger
        ? panel.querySelector<HTMLElement>('.admin-form-actions button:not([disabled])')
        : panel.querySelector<HTMLElement>(
            'input:not([type="hidden"]):not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), select:not([disabled])',
          )
      focusInitialInPanel(panel, firstField ?? titleRef.current)
    }, 0)
    return () => {
      window.clearTimeout(focusTimer)
      release()
      let prevented = false
      onCloseAutoFocusRef.current?.({
        preventDefault: () => {
          prevented = true
        },
      })
      if (!prevented) {
        const restore = previouslyFocused.current
        if (restore && document.contains(restore)) {
          restore.focus?.()
        }
      }
    }
  }, [danger])

  const widthClass =
    placement === 'end'
      ? wide
        ? 'h-full w-full max-w-[880px]'
        : 'h-full w-full max-w-[560px]'
      : resolvedSize === 's'
        ? 'max-w-[480px]'
        : resolvedSize === 'l'
          ? 'max-w-[640px]'
          : 'max-w-[480px]'

  function requestClose() {
    // dirtyRef 由 effect 同步 effectiveDirty；子组件上报另存 reportedRef，上报后立刻生效
    dirtyRef.current = dirtyRef.current || reportedRef.current.length > 0
    if (danger) return
    if (dirtyRef.current) {
      setConfirmingDiscard(true)
      return
    }
    onCloseRef.current()
  }

  useEffect(() => {
    requestCloseRef.current = requestClose
  })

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
          'admin-dialog-panel relative z-10 flex w-full flex-col border border-v5-border bg-v5-elevated shadow-v5-pop outline-none motion-safe:transition-transform',
          placement === 'end' ? 'h-full border-y-0 border-r-0' : 'max-h-[min(90vh,48rem)] overflow-hidden rounded-v5-lg',
          widthClass,
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-v5-border px-5">
          <div className="flex min-w-0 items-center gap-3">
            {danger ? (
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-v5-md bg-admin-danger-muted text-v5-danger">
                <TriangleAlert className="h-5 w-5" aria-hidden />
              </span>
            ) : null}
            <div className="min-w-0">
              <h2
                id={titleId}
                ref={titleRef}
                tabIndex={-1}
                className="truncate text-v5-section font-semibold text-v5-text outline-none"
              >
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="truncate text-v5-sm text-v5-secondary">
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
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          <FormDialogDirtyContext.Provider value={reportDirty}><FormDialogIsDirtyContext.Provider value={effectiveDirty}>{children}</FormDialogIsDirtyContext.Provider></FormDialogDirtyContext.Provider>
        </div>
      </div>
      {/* 草稿在确认期间被清空（如异步保存完成）则不再显示确认 */}
      {confirmingDiscard && effectiveDirty ? (
        <FormDialog
          title={t('unsavedChanges.title')}
          closeLabel={t('unsavedChanges.stay')}
          onClose={() => setConfirmingDiscard(false)}
          size="s"
          danger
        >
          <p className="text-v5-base text-v5-text">{t('unsavedChanges.body')}</p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setConfirmingDiscard(false)}>
              {t('unsavedChanges.stay')}
            </button>
            <button
              type="button"
              className={adminPrimaryButtonClass}
              onClick={() => {
                setConfirmingDiscard(false)
                onCloseRef.current()
              }}
            >
              {t('unsavedChanges.leave')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}
