import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useOutletContext } from 'react-router-dom'
import { toast } from 'sonner'

import { agentApi, normalizeAgentPurpose } from '@/api'
import { Spinner } from '@/components/admin'
import { adminFieldClass, adminPrimaryButtonClass } from '@/components/admin/controls'
import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import type { AgentWorkspaceOutletContext } from './agentWorkspaceLayout'

function formatDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

export function AgentBasicPage() {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.agentUpdate)

  const [agentName, setAgentName] = useState(site.agentName)
  const [defaultDomain, setDefaultDomain] = useState(site.defaultDomain ?? '')
  const [description, setDescription] = useState(site.description ?? '')

  const dirty =
    agentName.trim() !== site.agentName ||
    defaultDomain.trim() !== (site.defaultDomain ?? '') ||
    description.trim() !== (site.description ?? '')

  const updateMutation = useMutation({
    mutationFn: () =>
      agentApi.updateSite(site.id, {
        agentName: agentName.trim(),
        agentType: site.agentType,
        defaultDomain: defaultDomain.trim() || undefined,
        description: description.trim() || undefined,
        version: site.version,
      }),
    onSuccess: async () => {
      toast.success(t('basic.messages.saved'))
      await queryClient.invalidateQueries({ queryKey: ['sites'] })
      await queryClient.invalidateQueries({ queryKey: ['sites', site.id] })
    },
    onError: (error: Error) => {
      toast.error(error.message)
      void queryClient.invalidateQueries({ queryKey: ['sites'] })
      void queryClient.invalidateQueries({ queryKey: ['sites', site.id] })
    },
  })

  function handleSave() {
    if (!canUpdate || !dirty) return
    if (!agentName.trim()) {
      toast.warning(t('create.messages.requiredFields'))
      return
    }
    if (updateMutation.isPending) return
    updateMutation.mutate()
  }

  return (
    <section className="w-full min-w-0">
      <article className="rounded-xl border border-admin bg-admin-surface p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-admin pb-3">
          <h2 className="text-v5-base font-semibold text-admin">{t('workspace.settings.basicSection')}</h2>
          <span className="text-v5-sm text-admin-muted">
            <span className="font-mono">#{site.id}</span>
            {' · '}
            {t('basic.versionLabel')} {site.version}
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1.5 text-v5-base">
            <span className="text-v5-sm font-medium text-admin-muted">{t('list.columns.agentName')}</span>
            <input
              value={agentName}
              onChange={(event) => setAgentName(event.target.value)}
              disabled={!canUpdate}
              className={adminFieldClass}
            />
          </label>

          <label className="space-y-1.5 text-v5-base">
            <span className="text-v5-sm font-medium text-admin-muted">{t('create.fields.agentCode')}</span>
            <input value={site.agentCode} disabled className={adminFieldClass} />
          </label>

          <label className="space-y-1.5 text-v5-base">
            <span className="text-v5-sm font-medium text-admin-muted">{t('create.fields.agentType')}</span>
            {/* 存量旧值按新用途显示；保存仍原样回传 agentType，不做数据迁移。 */}
            <input
              value={t(`agentType.${normalizeAgentPurpose(site.agentType)}`, { defaultValue: site.agentType })}
              disabled
              className={adminFieldClass}
            />
          </label>

          <label className="space-y-1.5 text-v5-base md:col-span-2">
            <span className="text-v5-sm font-medium text-admin-muted">{t('create.fields.defaultDomain')}</span>
            <input
              value={defaultDomain}
              onChange={(event) => setDefaultDomain(event.target.value)}
              disabled={!canUpdate}
              placeholder={t('create.placeholders.domain')}
              className={adminFieldClass}
            />
          </label>

          <label className="space-y-1.5 text-v5-base md:col-span-2">
            <span className="text-v5-sm font-medium text-admin-muted">{t('create.fields.agentDescription')}</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={!canUpdate}
              rows={5}
              className={adminFieldClass}
            />
          </label>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-admin pt-4">
          <p className="text-v5-sm text-admin-muted">
            {t('basic.info.createdAt')} {formatDateTime(site.createdAt)}
          </p>
          {canUpdate ? (
            <button
              type="button"
              onClick={handleSave}
              disabled={!dirty || updateMutation.isPending}
              className={adminPrimaryButtonClass}
            >
              {updateMutation.isPending ? <Spinner /> : null}
              {updateMutation.isPending ? t('basic.actions.saving') : t('basic.actions.save')}
            </button>
          ) : (
            <p className="text-v5-sm text-admin-muted">{t('basic.noPermission')}</p>
          )}
        </div>
      </article>
    </section>
  )
}
