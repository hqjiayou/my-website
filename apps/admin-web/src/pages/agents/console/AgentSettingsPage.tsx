import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { toast } from 'sonner'

import { agentApi, SITE_STATUS } from '@/api'
import { FormDialog, Spinner } from '@/components/admin'
import {
  adminDangerButtonMdClass,
  adminFormActionsClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
} from '@/components/admin/controls'
import { ROUTES } from '@/router/config/routePaths'
import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import { AgentAccessPage } from '../agentAccessPage'
import { AgentBasicPage } from '../agentBasicPage'
import type { AgentWorkspaceOutletContext } from '../agentWorkspaceLayout'

/**
 * 设置：基本信息 → 只读 Access → 站点外观入口与启停/删除。
 * Access 禁止恢复平台 defaultEntry 写；旧 `/access` redirect 到本页后可见本块。
 */
export function AgentSettingsPage() {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const canStatus = useHasPermission(PERMISSION_CODES.agentStatus)
  const canDelete = useHasPermission(PERMISSION_CODES.agentDelete)
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const active = site.status === SITE_STATUS.ACTIVE
  const nextStatusLabel = active ? t('list.actions.disable') : t('list.actions.enable')

  const statusMutation = useMutation({
    mutationFn: () =>
      agentApi.updateAgentStatus(site.id, {
        status: active ? SITE_STATUS.DISABLED : SITE_STATUS.ACTIVE,
        version: site.version,
      }),
    onSuccess: () => {
      toast.success(t('list.messages.statusUpdated'))
      void queryClient.invalidateQueries({ queryKey: ['sites'] })
      setStatusConfirmOpen(false)
    },
    onError: (err: Error) => {
      toast.error(err.message)
      void queryClient.invalidateQueries({ queryKey: ['sites'] })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => agentApi.deleteSite(site.id),
    onSuccess: () => {
      toast.success(t('list.messages.deleted'))
      void queryClient.invalidateQueries({ queryKey: ['sites'] })
      navigate(ROUTES.apps.sites)
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const advanced = [
    { key: 'theme', to: ROUTES.apps.agentTheme(site.id), labelKey: 'workspace.nav.theme' },
    { key: 'contents', to: ROUTES.apps.agentContents(site.id), labelKey: 'workspace.nav.contents' },
    { key: 'files', to: ROUTES.apps.agentFiles(site.id), labelKey: 'workspace.nav.files' },
  ] as const

  return (
    <div className="admin-content-form grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="min-w-0 space-y-4">
        {/* key：切换 Agent 时重挂载，避免表单草稿串 Agent */}
        <AgentBasicPage key={site.id} />

        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-admin">{t('workspace.settings.accessSection')}</h2>
            <p className="mt-0.5 text-xs text-admin-muted">{t('workspace.settings.accessHint')}</p>
          </div>
          <AgentAccessPage embedded />
        </section>
      </div>

      <div className="space-y-4">
        <section className="rounded-xl border border-admin bg-admin-surface px-4 py-3">
          <h2 className="text-sm font-semibold text-admin">{t('workspace.settings.advancedSection')}</h2>
          <ul className="mt-1 divide-y divide-border">
            {advanced.map((item) => (
              <li key={item.key}>
                <Link
                  to={item.to}
                  className="admin-focus-ring flex items-center justify-between gap-3 rounded-md py-2.5 text-sm font-medium text-admin transition hover:text-primary"
                >
                  <span>{t(item.labelKey)}</span>
                  <ChevronRight className="h-4 w-4 text-admin-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {canStatus || canDelete ? (
          <section className="space-y-3 rounded-xl border border-admin bg-admin-surface px-4 py-3">
            {canStatus ? (
              <div>
                <h2 className="text-sm font-semibold text-admin">{t('workspace.settings.statusSection')}</h2>
                <p className="mt-0.5 text-xs text-admin-muted">
                  {t(active ? 'workspace.settings.statusActiveHint' : 'workspace.settings.statusDisabledHint')}
                </p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2 border-t border-admin pt-3">
              {canStatus ? (
                <button
                  type="button"
                  className={adminSecondaryButtonClass}
                  disabled={statusMutation.isPending}
                  onClick={() => setStatusConfirmOpen(true)}
                >
                  {nextStatusLabel}
                </button>
              ) : null}
              {canDelete ? (
                <button
                  type="button"
                  className={adminDangerButtonMdClass}
                  onClick={() => setDeleteOpen(true)}
                >
                  {t('list.actions.delete')}
                </button>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>

      {statusConfirmOpen ? (
        <FormDialog
          title={nextStatusLabel}
          closeLabel={t('list.actions.cancel')}
          onClose={() => setStatusConfirmOpen(false)}
          size="s"
          danger={active}
        >
          <p className="text-sm text-admin">
            {t(active ? 'list.messages.confirmDisable' : 'list.messages.confirmEnable', { name: site.agentName })}
          </p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setStatusConfirmOpen(false)}>
              {t('list.actions.cancel')}
            </button>
            <button
              type="button"
              className={active ? adminDangerButtonMdClass : adminPrimaryButtonClass}
              disabled={statusMutation.isPending}
              onClick={() => statusMutation.mutate()}
            >
              {statusMutation.isPending ? <Spinner /> : null}
              {nextStatusLabel}
            </button>
          </div>
        </FormDialog>
      ) : null}
      {deleteOpen ? (
        <FormDialog
          title={t('list.messages.deleteConfirmTitle')}
          closeLabel={t('list.actions.cancel')}
          onClose={() => setDeleteOpen(false)}
          size="s"
          danger
        >
          <p className="text-sm text-admin">{t('list.messages.confirmDelete', { name: site.agentName })}</p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setDeleteOpen(false)}>
              {t('list.actions.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? <Spinner /> : null}
              {t('list.actions.delete')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}
