import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Layers } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'

import { listAllSitesForAggregation } from '@/api/operation/aggregateSites'
import { ResourcePickerDrawer } from '@/components/admin'
import { adminSecondaryButtonSmClass } from '@/components/admin/controls'
import { cn } from '@/lib/cn'
import { queryKeys } from '@/utils/http/queryKeys'

export function AiAgentScope({ children }: { children: (agentId: number) => ReactNode }) {
  const { t } = useTranslation('aiAdmin')
  // 阶段 2.1：所选 Agent 进 URL（?agent=），刷新 / 分享链接保留；切换 Agent 时清掉该 Agent 下的页码与选中项。
  const [params, setParams] = useSearchParams()
  const selectedAgentId = params.get('agent') ?? ''
  const setSelectedAgentId = (id: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('agent', id)
        for (const key of ['page', 'id', 'view']) next.delete(key)
        return next
      },
      { replace: true },
    )
  const [pickerOpen, setPickerOpen] = useState(false)
  const sitesQuery = useQuery({
    queryKey: queryKeys.sites.list({ scope: 'aggregation' }),
    queryFn: () => listAllSitesForAggregation(),
  })
  const sites = useMemo(() => sitesQuery.data ?? [], [sitesQuery.data])
  const activeAgentId = selectedAgentId || (sites[0] ? String(sites[0].id) : '')
  const numericAgentId = Number(activeAgentId)
  const selectedSite = useMemo(
    () => sites.find((site) => String(site.id) === activeAgentId) ?? null,
    [activeAgentId, sites],
  )

  if (sitesQuery.isPending) {
    return (
      <div
        className="flex flex-wrap items-center gap-3 rounded-xl border border-admin bg-admin-surface px-4 py-3"
        aria-hidden
      >
        <div className="admin-skeleton h-4 w-16" />
        <div className="admin-skeleton h-9 w-64" />
      </div>
    )
  }
  if (sitesQuery.isError) {
    return (
      <div className="flex items-center gap-2.5 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3">
        <AlertCircle className="h-4.5 w-4.5 shrink-0 text-danger-emphasis" aria-hidden />
        <p className="min-w-0 flex-1 text-v5-base text-danger-emphasis">
          {sitesQuery.error instanceof Error ? sitesQuery.error.message : t('error')}
        </p>
        <button
          type="button"
          className={cn(adminSecondaryButtonSmClass, 'shrink-0')}
          onClick={() => void sitesQuery.refetch()}
        >
          {t('retry')}
        </button>
      </div>
    )
  }
  if (sites.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-admin bg-admin-surface px-4 py-8 text-center">
        <span className="admin-empty-mark">
          <Layers className="h-6 w-6" aria-hidden />
        </span>
        <p className="text-v5-base font-medium text-admin">{t('noSites')}</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-admin bg-admin-surface px-4 py-3">
        <span className="text-v5-base font-semibold text-admin">{t('agentLabel')}</span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="min-w-0 truncate text-v5-base text-admin">
            {selectedSite?.agentName ?? t('pickAgent')}
          </span>
          <button
            type="button"
            className={cn(adminSecondaryButtonSmClass, 'shrink-0')}
            onClick={() => setPickerOpen(true)}
          >
            {t('pickAgent')}
          </button>
        </div>
      </div>
      {Number.isFinite(numericAgentId) && numericAgentId > 0 ? children(numericAgentId) : null}

      <ResourcePickerDrawer
        open={pickerOpen}
        title={t('agentLabel')}
        mode="single"
        items={sites}
        getId={(site) => String(site.id)}
        getAccessibleName={(site) => site.agentName}
        initialSelectedIds={activeAgentId ? [activeAgentId] : []}
        searchPlaceholder={t('agentSearchPlaceholder')}
        searchText={(site) => `${site.agentName} ${site.agentCode} ${site.id}`}
        emptyMessage={t('noSites')}
        isLoading={sitesQuery.isPending}
        isError={sitesQuery.isError}
        errorMessage={t('error')}
        onRetry={() => void sitesQuery.refetch()}
        columns={[
          {
            id: 'name',
            header: t('agentLabel'),
            cell: (site) => (
              <div>
                <div className="font-medium text-admin">{site.agentName}</div>
                <div className="text-v5-sm text-admin-muted">{site.agentCode}</div>
              </div>
            ),
          },
        ]}
        confirmLabel={t('pickAgent')}
        onConfirm={(ids) => {
          if (ids[0]) setSelectedAgentId(ids[0])
          setPickerOpen(false)
        }}
        onClose={() => setPickerOpen(false)}
      />
    </div>
  )
}
