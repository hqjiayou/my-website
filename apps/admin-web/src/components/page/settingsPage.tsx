import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { AdminPageHeader } from '@/components/admin/adminPageHeader'
import { Spinner } from '@/components/admin/spinner'
import { v5GhostButtonClass, v5PrimaryButtonClass } from '@/components/admin/v5Controls'
import { useUnsavedChangesGuard, useUnsavedDirtyKey } from '@/hooks/useUnsavedChangesGuard'
import { cn } from '@/lib/cn'

/**
 * V5 设置模板（DESIGN_SYSTEM v5 §11.7）：
 * - 单列、最大宽 720px、居中；页头复用 AdminPageHeader；
 * - 分区用 SettingsSection（标题 + 说明 + 内容），不再各页手写卡片；
 * - 有改动时底部吸附 SettingsSaveBar：放弃 / 保存，⌘S（Ctrl+S）保存；
 * - 未保存时离开（路由跳转 / 刷新 / 关页）由 useUnsavedChangesGuard 拦截确认。
 */
export function SettingsPage(props: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  const { dialog } = useUnsavedChangesGuard()
  return (
    <section className={cn('admin-content-settings', props.className)} data-testid="settings-page">
      <AdminPageHeader title={props.title} description={props.description} action={props.actions} />
      <div className="space-y-4">{props.children}</div>
      {dialog}
    </section>
  )
}

export function SettingsSection(props: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  testId?: string
  className?: string
}) {
  return (
    <article
      data-testid={props.testId}
      className={cn('space-y-3 rounded-v5-md border border-v5-border bg-v5-bg p-5', props.className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-v5-section font-semibold text-v5-text">{props.title}</h2>
          {props.description ? (
            <div className="mt-1 text-v5-sm text-v5-secondary">{props.description}</div>
          ) : null}
        </div>
        {props.actions ? <div className="flex shrink-0 items-center gap-2">{props.actions}</div> : null}
      </div>
      {props.children}
    </article>
  )
}

/**
 * 吸底保存栏（§11.6）：dirty 时出现，高 52、贴内容区底部、发丝线分隔；在文档流里占位，
 * 并通过 .admin-main 的 scroll-padding-bottom 保证聚焦滚动不会被它盖住。登记到未保存 store，配合页级离开守卫。
 * ⌘S / Ctrl+S 仅在 dirty 且未在保存中时触发 onSave，并阻止浏览器“另存为”。
 */
export function SettingsSaveBar(props: {
  id: string
  dirty: boolean
  saving?: boolean
  canSave?: boolean
  onSave: () => void
  onDiscard: () => void
}) {
  const { t } = useTranslation('common')
  const { id, dirty, saving = false, canSave = true } = props
  useUnsavedDirtyKey(id, dirty && canSave)
  const saveRef = useRef(props.onSave)
  useEffect(() => {
    saveRef.current = props.onSave
  })

  useEffect(() => {
    if (!dirty || !canSave) return
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!saving) saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dirty, canSave, saving])

  if (!dirty || !canSave) return null
  return (
    <div
      role="region"
      aria-label={t('unsavedChanges.bar')}
      data-testid="settings-save-bar"
      className="sticky bottom-0 z-10 mt-4 flex h-13 items-center gap-2 border-t border-v5-border bg-v5-bg px-4"
    >
      <span className="min-w-0 flex-1 truncate text-v5-sm text-v5-secondary">{t('unsavedChanges.bar')}</span>
      <kbd className="hidden text-v5-label text-v5-tertiary sm:inline">{t('unsavedChanges.shortcut')}</kbd>
      <button type="button" className={v5GhostButtonClass} disabled={saving} onClick={props.onDiscard}>
        {t('unsavedChanges.discard')}
      </button>
      <button
        type="button"
        data-testid="settings-save"
        className={v5PrimaryButtonClass}
        disabled={saving}
        onClick={() => props.onSave()}
      >
        {saving ? <Spinner /> : null}
        {saving ? t('unsavedChanges.saving') : t('unsavedChanges.save')}
      </button>
    </div>
  )
}
