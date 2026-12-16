import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  FileText,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { listAllSitesForAggregation } from '@/api/operation/aggregateSites'
import { queryKeys } from '@/utils/http/queryKeys'
import {
  AdminPageHeader,
  DataTable,
  FilterTabs,
  FormDialog,
  ResourcePickerDrawer,
  Spinner,
  StatusTag,
  type DataTableColumn,
} from '@/components/admin'
import {
  adminDangerButtonMdClass,
  adminFieldClass,
  adminFormActionsClass,
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { v5PrimaryButtonClass, v5SecondaryButtonClass } from '@/components/admin/v5Controls'
import { cn } from '@/lib/cn'
import { AgentAiKnowledgePanel } from '@/components/ai/agentAiKnowledgePanel'
import { PermissionGate, useHasPermission } from '@/router/permission'
import type {
  AiKnowledgeAgentStat,
  AiKnowledgeBase,
  AiKnowledgeReembedConflict,
  AiKnowledgeReembedResult,
} from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { isApiError } from '@/utils/http/apiError'

import { EmbeddingRegistrationCard } from './embeddingRegistrationCard'
import { Select } from '@/components/admin/select'

type DetailPanel = 'docs' | 'links' | 'embedding'

const PANEL_KEYS: DetailPanel[] = ['docs', 'links', 'embedding']

function parseBaseId(raw: string | null): number | null {
  if (raw == null || raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : null
}

function parsePanel(raw: string | null): DetailPanel {
  if (raw === 'links' || raw === 'embedding' || raw === 'docs') return raw
  return 'docs'
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * 平台知识空间页：主从布局（左目录 / 右详情），文档·关联·嵌入三分区。
 * 去掉「先选站点再选空间」叠层；智能体工作区仍用自己的关联页维护订阅。
 */
export function AiKnowledgeBasesPage() {
  const { t } = useTranslation('aiAdmin')
  const canCreate = useHasPermission(PERMISSION_CODES.aiKbCreate)
  const canUpdate = useHasPermission(PERMISSION_CODES.aiKbUpdate)
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [creating, setCreating] = useState(false)
  const [createName, setCreateName] = useState('')
  const [createOwnerId, setCreateOwnerId] = useState('')
  const [ownerPickerOpen, setOwnerPickerOpen] = useState(false)
  const [confirmingReembed, setConfirmingReembed] = useState(false)
  const [result, setResult] = useState<AiKnowledgeReembedResult | null>(null)
  const [conflicts, setConflicts] = useState<AiKnowledgeReembedConflict[] | null>(null)
  const [overviewOpen, setOverviewOpen] = useState(false)
  const [failuresOpen, setFailuresOpen] = useState(true)

  const selectedBaseId = parseBaseId(searchParams.get('base'))
  // V5 列表模板（§11.7）：空间搜索同步 URL（q），与 base / panel 一起可分享、刷新保留
  const spaceQuery = searchParams.get('q') ?? ''
  const setSpaceQuery = (value: string) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set('q', value)
        else next.delete('q')
        return next
      },
      { replace: true },
    )
  const panel = parsePanel(searchParams.get('panel'))

  const basesQuery = useQuery({
    queryKey: queryKeys.ai.knowledgeBases,
    queryFn: () => aiApi.listAllKnowledgeBases(),
  })
  const sitesQuery = useQuery({
    queryKey: queryKeys.sites.list({ scope: 'aggregation' }),
    queryFn: () => listAllSitesForAggregation(),
  })
  const overviewQuery = useQuery({
    queryKey: queryKeys.ai.knowledgeOverview,
    queryFn: () => aiApi.getKnowledgeOverview(),
  })

  const bases = useMemo(
    () => [...(basesQuery.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [basesQuery.data],
  )
  const sites = sitesQuery.data ?? []
  const selectedOwner = sites.find((site) => String(site.id) === createOwnerId) ?? null
  const overview = overviewQuery.data

  const filteredBases = useMemo(() => {
    const q = spaceQuery.trim().toLowerCase()
    if (!q) return bases
    return bases.filter((base) => {
      const hay = `${base.name} ${base.ownerAgentName ?? ''} ${base.agentId}`.toLowerCase()
      return hay.includes(q)
    })
  }, [bases, spaceQuery])

  const resolvedBase =
    (selectedBaseId != null ? bases.find((base) => base.id === selectedBaseId) : null) ??
    bases[0] ??
    null

  const selectBase = (baseId: number | null, nextPanel?: DetailPanel) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (baseId == null) next.delete('base')
        else next.set('base', String(baseId))
        const panelValue = nextPanel ?? parsePanel(next.get('panel'))
        if (panelValue === 'docs') next.delete('panel')
        else next.set('panel', panelValue)
        return next
      },
      { replace: true },
    )
  }

  const setPanel = (nextPanel: DetailPanel) => {
    if (resolvedBase == null) return
    selectBase(resolvedBase.id, nextPanel)
  }

  useEffect(() => {
    // URL 无 base 或指向已删空间时，落回目录第一项
    if (bases.length === 0) return
    if (selectedBaseId == null || !bases.some((base) => base.id === selectedBaseId)) {
      selectBase(bases[0].id, panel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在目录与 URL 失配时纠偏
  }, [bases, selectedBaseId, panel])

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ai.knowledgeBases })
    void queryClient.invalidateQueries({ queryKey: queryKeys.ai.knowledgeOverview })
  }

  const [deletingBase, setDeletingBase] = useState<AiKnowledgeBase | null>(null)

  const createMutation = useMutation({
    mutationFn: (input: { ownerId: number; name: string }) =>
      aiApi.createKnowledgeBase(input.ownerId, input.name),
    onSuccess: (base) => {
      toast.success(t('knowledgeBases.create.done'))
      setCreating(false)
      setOwnerPickerOpen(false)
      setCreateName('')
      setCreateOwnerId('')
      invalidate()
      selectBase(base.id, 'docs')
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const deleteMutation = useMutation({
    mutationFn: (base: AiKnowledgeBase) => aiApi.deleteKnowledgeBase(base.agentId, base.id),
    onSuccess: () => {
      toast.success(t('knowledgeBases.delete.done'))
      setDeletingBase(null)
      invalidate()
      selectBase(null)
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const reembedMutation = useMutation({
    mutationFn: () => aiApi.reembedKnowledge(),
    onSuccess: (next) => {
      setConfirmingReembed(false)
      setResult(next)
      setConflicts(null)
      if (next.status === 'PARTIAL') {
        toast.error(t('knowledgeBases.reembed.partial'))
        return
      }
      toast.success(t('knowledgeBases.reembed.done'))
      invalidate()
    },
    onError: (error: Error) => {
      setResult(null)
      setConflicts(isApiError(error) && error.conflicts?.length ? error.conflicts : null)
    },
  })

  const retryMutation = useMutation({
    mutationFn: () => aiApi.reindexFailedKnowledge(),
    onSuccess: (res) => {
      toast.success(`${t('knowledgeBases.overview.retryDone')} ${res.succeeded}/${res.attempted}`)
      void queryClient.invalidateQueries({ queryKey: queryKeys.ai.knowledgeOverview })
    },
    onError: (error: Error) => toast.error(error.message),
  })
  const [confirmingRetry, setConfirmingRetry] = useState(false)

  const stats = overview
    ? [
        {
          key: 'total',
          label: t('knowledgeBases.overview.total'),
          value: overview.totalDocuments,
          valueClassName: 'text-admin',
        },
        {
          key: 'indexed',
          label: t('knowledgeBases.overview.indexed'),
          value: overview.indexedDocuments,
          valueClassName: 'text-success-emphasis',
        },
        {
          key: 'failed',
          label: t('knowledgeBases.overview.failed'),
          value: overview.failedDocuments,
          valueClassName: overview.failedDocuments > 0 ? 'text-danger-emphasis' : 'text-admin',
        },
        {
          key: 'stale',
          label: t('knowledgeBases.overview.stale'),
          value: overview.staleDocuments,
          valueClassName: overview.staleDocuments > 0 ? 'text-warning-emphasis' : 'text-admin',
        },
        {
          key: 'spaces',
          label: t('knowledgeBases.overview.spaces'),
          value: bases.length,
          valueClassName: 'text-admin',
        },
      ]
    : null

  const overviewColumns = useMemo<DataTableColumn<AiKnowledgeAgentStat>[]>(
    () => [
      {
        id: 'site',
        header: t('knowledgeBases.overview.site'),
        cell: (site) => (
          <span className="font-semibold">{site.agentName ?? `#${site.agentId}`}</span>
        ),
      },
      {
        id: 'total',
        header: t('knowledgeBases.overview.total'),
        className: 'tabular-nums',
        cell: (site) => site.totalDocuments,
      },
      {
        id: 'indexed',
        header: t('knowledgeBases.overview.indexed'),
        className: 'tabular-nums font-semibold text-success-emphasis',
        cell: (site) => site.indexedDocuments,
      },
      {
        id: 'failed',
        header: t('knowledgeBases.overview.failed'),
        className: 'tabular-nums',
        cell: (site) => (
          <span
            className={cn(
              'font-semibold',
              site.failedDocuments > 0 ? 'text-danger-emphasis' : 'text-admin',
            )}
          >
            {site.failedDocuments}
          </span>
        ),
      },
      {
        id: 'storage',
        header: t('knowledgeBases.overview.storage'),
        className: 'tabular-nums',
        cell: (site) => formatBytes(site.originalBytes),
      },
    ],
    [t],
  )

  const panelTabs = [
    {
      key: 'docs',
      label: t('knowledgeBases.panel.docs'),
      count: resolvedBase?.documentCount,
    },
    {
      key: 'links',
      label: t('knowledgeBases.panel.links'),
      count: resolvedBase?.linkedAgentIds.length,
    },
    {
      key: 'embedding',
      label: t('knowledgeBases.panel.embedding'),
    },
  ]

  const closeCreate = () => {
    setCreating(false)
    setOwnerPickerOpen(false)
    setCreateName('')
    setCreateOwnerId('')
  }

  const openCreate = () => {
    setCreateName('')
    setCreateOwnerId('')
    setOwnerPickerOpen(false)
    setCreating(true)
  }

  return (
    <section className="admin-content-data @container/knowledge">
      <AdminPageHeader
        className="mb-3"
        title={t('knowledgeBases.title')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canUpdate ? (
              <button
                type="button"
                className={v5SecondaryButtonClass}
                disabled={reembedMutation.isPending}
                onClick={() => setConfirmingReembed(true)}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                {reembedMutation.isPending
                  ? t('knowledgeBases.reembed.working')
                  : t('knowledgeBases.reembed.action')}
              </button>
            ) : null}
            {canCreate ? (
              <button type="button" className={v5PrimaryButtonClass} onClick={openCreate}>
                <Plus className="h-3.5 w-3.5" aria-hidden />
                {t('knowledgeBases.create.action')}
              </button>
            ) : null}
          </div>
        }
      />

      {conflicts ? (
        <div className="mb-4 rounded-lg border border-warning/35 bg-warning-muted px-4 py-3 text-sm text-warning-emphasis">
          <p>{t('knowledgeBases.reembed.conflicts')}</p>
          <ul className="mt-2 list-disc pl-5">
            {conflicts.map((conflict) => (
              <li key={conflict.agentId}>
                {conflict.agentId}: {conflict.dimensions}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {result ? (
        <div className="mb-4 rounded-lg border border-admin bg-admin-surface px-4 py-3 text-sm text-admin">
          <p>{t('knowledgeBases.reembed.usage')}</p>
          <p className="mt-2">
            {t('knowledgeBases.reembed.sites')} {result.sites}
            {' · '}
            {t('knowledgeBases.reembed.documents')} {result.documents}
            {' · '}
            {t('knowledgeBases.reembed.dimensions')} {result.dimensions ?? '—'}
            {' · '}
            {result.recreatedSchema
              ? t('knowledgeBases.reembed.recreated')
              : t('knowledgeBases.reembed.notRecreated')}
          </p>
          {result.failed.length > 0 ? (
            <div className="mt-2">
              <p>{t('knowledgeBases.reembed.failed')}</p>
              <ul className="mt-1 list-disc pl-5">
                {result.failed.map((failure) => (
                  <li key={`${failure.agentId}-${failure.sourceId}`}>
                    {failure.agentId} / {failure.sourceId}: {failure.error}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {stats ? (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {stats.map((stat) => (
            <div key={stat.key} className="rounded-xl border border-admin bg-admin-surface px-4 py-3">
              <div className={cn('text-2xl font-bold leading-none tabular-nums', stat.valueClassName)}>
                {stat.value}
              </div>
              <div className="mt-1 text-xs text-admin-muted">{stat.label}</div>
            </div>
          ))}
        </div>
      ) : overviewQuery.isPending ? (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-hidden>
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="admin-skeleton h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : null}

      {overview && overview.recentFailures.length > 0 ? (
        <article className="mb-4 overflow-hidden rounded-xl border border-danger/30 bg-admin-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-admin px-4 py-3">
            <button
              type="button"
              className="flex items-center gap-2 text-sm font-semibold text-danger-emphasis"
              onClick={() => setFailuresOpen((open) => !open)}
            >
              {failuresOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              <span className="h-2 w-2 rounded-full bg-danger" aria-hidden />
              {t('knowledgeBases.overview.recentFailures')}
              <span className="text-xs font-normal text-admin-muted tabular-nums">
                {overview.recentFailures.length}
              </span>
            </button>
            <PermissionGate code={PERMISSION_CODES.aiKbUpdate}>
              <button
                type="button"
                className={adminSecondaryButtonSmClass}
                disabled={retryMutation.isPending}
                onClick={() => setConfirmingRetry(true)}
              >
                {retryMutation.isPending
                  ? t('knowledgeBases.overview.retrying')
                  : t('knowledgeBases.overview.retryAll')}
              </button>
            </PermissionGate>
          </div>
          {failuresOpen ? (
            <div>
              {overview.recentFailures.map((failure) => (
                <div
                  key={failure.documentId}
                  className="flex items-center gap-3 border-b border-admin px-4 py-3 last:border-b-0"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger-muted text-danger-emphasis">
                    <FileText className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-admin">{failure.title}</div>
                    {failure.indexError ? (
                      <div className="truncate text-xs text-danger-emphasis" title={failure.indexError}>
                        {failure.indexError}
                      </div>
                    ) : null}
                  </div>
                  <span className="shrink-0 rounded-full bg-admin-surface-muted px-2 py-0.5 text-xs text-admin-muted">
                    {failure.agentName ?? `#${failure.agentId}`}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </article>
      ) : null}

      {overview && overview.sites.length > 0 ? (
        <div className="mb-4">
          <button
            type="button"
            className="flex items-center gap-1 text-xs font-medium text-admin-muted transition hover:text-admin"
            onClick={() => setOverviewOpen((open) => !open)}
          >
            {overviewOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            {t('knowledgeBases.overview.byAgent')}
            <span className="tabular-nums">
              · {t('knowledgeBases.overview.storage')} {formatBytes(overview.originalBytes)}
            </span>
          </button>
          {overviewOpen ? (
            <article className="mt-2 overflow-hidden rounded-xl border border-admin bg-admin-surface">
              <DataTable
                className="rounded-none border-0"
                columns={overviewColumns}
                data={overview.sites}
                rowKey={(site) => site.agentId}
              />
            </article>
          ) : null}
        </div>
      ) : null}

      <div className="grid items-start gap-4 @[56rem]:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="rounded-xl border border-admin bg-admin-surface p-2">
          <div className="space-y-2 p-2">
            <label className="relative block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-v5-tertiary" />
              <input
                className="admin-field-chrome h-[var(--admin-control-height)] w-full rounded-v5-sm border border-v5-border-input bg-transparent pr-3 pl-8 text-v5-base text-v5-text outline-none placeholder:text-v5-tertiary"
                value={spaceQuery}
                onChange={(event) => setSpaceQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && spaceQuery) {
                    event.preventDefault()
                    setSpaceQuery('')
                  }
                }}
                data-testid="kb-space-search"
                placeholder={t('knowledgeBases.searchPlaceholder')}
                aria-label={t('knowledgeBases.searchPlaceholder')}
              />
            </label>
          </div>
          {basesQuery.isPending ? (
            <div className="space-y-2 p-2" aria-hidden>
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="admin-skeleton h-12 w-full" />
              ))}
            </div>
          ) : basesQuery.isError ? (
            <div className="m-2 flex items-start gap-2 rounded-lg border border-danger/35 bg-danger-muted px-3 py-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger-emphasis" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-danger-emphasis">
                  {basesQuery.error instanceof Error
                    ? basesQuery.error.message
                    : t('knowledgeBases.loadFailed')}
                </p>
                <button
                  type="button"
                  className={cn(adminSecondaryButtonSmClass, 'mt-2')}
                  onClick={() => void basesQuery.refetch()}
                >
                  {t('retry')}
                </button>
              </div>
            </div>
          ) : filteredBases.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-admin-muted">
              {bases.length === 0 ? t('knowledgeBases.empty') : t('knowledgeBases.searchEmpty')}
            </p>
          ) : (
            <nav className="space-y-1" aria-label={t('knowledgeBases.navLabel')}>
              {filteredBases.map((base) => {
                const selected = resolvedBase?.id === base.id
                return (
                  <button
                    key={base.id}
                    type="button"
                    onClick={() => selectBase(base.id, panel)}
                    className={cn(
                      'admin-focus-ring flex w-full items-start gap-2 rounded-lg px-3 py-2.5 text-left transition',
                      selected
                        ? 'bg-primary/[0.12] text-primary'
                        : 'text-admin hover:bg-admin-surface-muted',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                        selected ? 'bg-primary/15 text-primary' : 'bg-info-muted text-info-emphasis',
                      )}
                    >
                      <BookOpen className="h-4 w-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{base.name}</span>
                        {base.isDefault ? (
                          <StatusTag
                            status="DEFAULT"
                            tone="neutral"
                            label={t('knowledgeBases.bases.defaultBadge')}
                          />
                        ) : null}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-admin-muted">
                        {base.ownerAgentName ?? `#${base.agentId}`}
                        {' · '}
                        {t('knowledgeBases.bases.documents')} {base.documentCount}
                        {' · '}
                        {t('knowledgeBases.bases.sharedWith')} {base.linkedAgentIds.length}
                      </span>
                    </span>
                  </button>
                )
              })}
            </nav>
          )}
        </aside>

        <div className="min-w-0">
          {basesQuery.isPending ? (
            <div className="space-y-4" aria-hidden>
              <div className="admin-skeleton h-24 w-full" />
              <div className="admin-skeleton h-64 w-full" />
            </div>
          ) : resolvedBase == null ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-admin px-4 py-12 text-center">
              <span className="admin-empty-mark">
                <BookOpen className="h-6 w-6" aria-hidden />
              </span>
              <p className="text-sm font-medium text-admin">{t('knowledgeBases.noSelection')}</p>
              <p className="text-xs text-admin-muted">{t('knowledgeBases.noSelectionHint')}</p>
              {canCreate ? (
                <button type="button" className={cn(adminPrimaryButtonClass, 'mt-2')} onClick={openCreate}>
                  <Plus className="h-4 w-4" aria-hidden />
                  {t('knowledgeBases.create.action')}
                </button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-admin bg-admin-surface px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-base font-semibold text-admin">{resolvedBase.name}</h2>
                      {resolvedBase.isDefault ? (
                        <StatusTag
                          status="DEFAULT"
                          tone="neutral"
                          label={t('knowledgeBases.bases.defaultBadge')}
                        />
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-admin-muted">
                      {t('knowledgeBases.bases.owner')}{' '}
                      {resolvedBase.ownerAgentName ?? `#${resolvedBase.agentId}`}
                      {' · '}
                      {t('knowledgeBases.bases.documents')} {resolvedBase.documentCount}
                      {' · '}
                      {t('knowledgeBases.bases.sharedWith')} {resolvedBase.linkedAgentIds.length}
                    </p>
                  </div>
                  {!resolvedBase.isDefault && canUpdate ? (
                    <PermissionGate code={PERMISSION_CODES.aiKbDelete}>
                      <button
                        type="button"
                        className={adminGhostButtonClass}
                        onClick={() => setDeletingBase(resolvedBase)}
                      >
                        {t('knowledgeBases.delete.action')}
                      </button>
                    </PermissionGate>
                  ) : null}
                </div>
                <div className="mt-3">
                  <FilterTabs
                    tabs={panelTabs}
                    activeKey={panel}
                    onChange={(key) => {
                      if (PANEL_KEYS.includes(key as DetailPanel)) setPanel(key as DetailPanel)
                    }}
                  />
                </div>
              </div>

              {panel === 'docs' ? (
                <div className="rounded-xl border border-admin bg-admin-surface p-4">
                  <AgentAiKnowledgePanel
                    key={`${resolvedBase.agentId}-${resolvedBase.id}`}
                    agentId={resolvedBase.agentId}
                    lockedBaseId={resolvedBase.id}
                  />
                </div>
              ) : null}

              {panel === 'links' ? (
                <SpaceLinksPanel
                  base={resolvedBase}
                  sites={sites}
                  agentName={(id) => sites.find((site) => site.id === id)?.agentName ?? `#${id}`}
                  onChanged={invalidate}
                />
              ) : null}

              {panel === 'embedding' ? (
                <div className="rounded-xl border border-admin bg-admin-surface p-4">
                  <EmbeddingRegistrationCard key={resolvedBase.id} baseId={resolvedBase.id} />
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {creating ? (
        <FormDialog
          title={t('knowledgeBases.create.title')}
          closeLabel={t('knowledgeBases.cancel')}
          onClose={closeCreate}
          size="s"
        >
          <p className="mb-3 text-sm text-admin-muted">{t('knowledgeBases.create.hint')}</p>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-admin-muted">{t('knowledgeBases.create.name')}</span>
            <input
              className={adminFieldClass}
              value={createName}
              onChange={(event) => setCreateName(event.target.value)}
              placeholder={t('knowledgeBases.create.namePlaceholder')}
              autoFocus
            />
          </label>
          <div className="mt-3 space-y-1.5">
            <span className="text-xs font-medium text-admin-muted">{t('knowledgeBases.create.owner')}</span>
            {sitesQuery.isPending ? (
              <div className="flex items-center gap-2 rounded-lg border border-admin px-3 py-2.5 text-sm text-admin-muted">
                <Spinner />
              </div>
            ) : sitesQuery.isError ? (
              <div className="flex items-start gap-2 rounded-lg border border-danger/35 bg-danger-muted px-3 py-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger-emphasis" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-danger-emphasis">{t('knowledgeBases.create.ownerLoadFailed')}</p>
                  <button
                    type="button"
                    className={cn(adminSecondaryButtonSmClass, 'mt-2')}
                    onClick={() => void sitesQuery.refetch()}
                  >
                    {t('knowledgeBases.create.ownerRetry')}
                  </button>
                </div>
              </div>
            ) : sites.length === 0 ? (
              <p className="rounded-lg border border-dashed border-admin px-3 py-2.5 text-sm text-admin-muted">
                {t('knowledgeBases.create.noOwners')}
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-admin px-3 py-2.5">
                <span className="min-w-0 flex-1 truncate text-sm text-admin">
                  {selectedOwner
                    ? selectedOwner.agentName
                    : t('knowledgeBases.create.pickOwner')}
                </span>
                <button
                  type="button"
                  className={adminSecondaryButtonSmClass}
                  onClick={() => setOwnerPickerOpen(true)}
                >
                  {t('knowledgeBases.create.pickOwner')}
                </button>
              </div>
            )}
          </div>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={closeCreate}>
              {t('knowledgeBases.cancel')}
            </button>
            <button
              type="button"
              className={adminPrimaryButtonClass}
              disabled={
                createMutation.isPending || !createName.trim() || !createOwnerId || selectedOwner == null
              }
              onClick={() =>
                createMutation.mutate({
                  ownerId: Number(createOwnerId),
                  name: createName.trim(),
                })
              }
            >
              {createMutation.isPending ? <Spinner /> : null}
              {t('knowledgeBases.create.submit')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      <ResourcePickerDrawer
        open={ownerPickerOpen}
        title={t('knowledgeBases.create.owner')}
        mode="single"
        items={sites}
        getId={(site) => String(site.id)}
        getAccessibleName={(site) => site.agentName}
        initialSelectedIds={createOwnerId ? [createOwnerId] : []}
        searchPlaceholder={t('knowledgeBases.create.ownerSearchPlaceholder')}
        searchText={(site) => `${site.agentName} ${site.agentCode} ${site.id}`}
        emptyMessage={t('knowledgeBases.create.noOwners')}
        isLoading={sitesQuery.isPending}
        isError={sitesQuery.isError}
        errorMessage={t('knowledgeBases.create.ownerLoadFailed')}
        onRetry={() => void sitesQuery.refetch()}
        columns={[
          {
            id: 'name',
            header: t('knowledgeBases.create.owner'),
            cell: (site) => (
              <div>
                <div className="font-medium text-admin">{site.agentName}</div>
                <div className="text-xs text-admin-muted">{site.agentCode}</div>
              </div>
            ),
          },
        ]}
        confirmLabel={t('knowledgeBases.create.pickOwner')}
        onConfirm={(ids) => {
          setCreateOwnerId(ids[0] ?? '')
          setOwnerPickerOpen(false)
        }}
        onClose={() => setOwnerPickerOpen(false)}
      />

      {deletingBase ? (
        <FormDialog
          title={t('knowledgeBases.delete.title')}
          closeLabel={t('knowledgeBases.cancel')}
          onClose={() => setDeletingBase(null)}
          size="s"
          danger
        >
          <p className="text-sm text-admin">
            {t('knowledgeBases.delete.confirm', { name: deletingBase.name })}
          </p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setDeletingBase(null)}>
              {t('knowledgeBases.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(deletingBase)}
            >
              {deleteMutation.isPending ? <Spinner /> : null}
              {t('knowledgeBases.delete.action')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      {confirmingReembed ? (
        <FormDialog
          title={t('knowledgeBases.reembed.confirmTitle')}
          closeLabel={t('knowledgeBases.cancel')}
          onClose={() => setConfirmingReembed(false)}
          size="s"
          danger
        >
          <p className="text-sm text-admin">{t('knowledgeBases.reembed.confirm')}</p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              onClick={() => setConfirmingReembed(false)}
            >
              {t('knowledgeBases.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={reembedMutation.isPending}
              onClick={() => reembedMutation.mutate()}
            >
              {reembedMutation.isPending ? <Spinner /> : null}
              {t('knowledgeBases.reembed.action')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      {confirmingRetry ? (
        <FormDialog
          title={t('knowledgeBases.overview.retryConfirmTitle')}
          closeLabel={t('knowledgeBases.cancel')}
          onClose={() => setConfirmingRetry(false)}
          size="s"
          danger
        >
          <p className="text-sm text-admin">{t('knowledgeBases.overview.retryConfirm')}</p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              onClick={() => setConfirmingRetry(false)}
            >
              {t('knowledgeBases.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={retryMutation.isPending}
              onClick={() => {
                setConfirmingRetry(false)
                retryMutation.mutate()
              }}
            >
              {retryMutation.isPending ? <Spinner /> : null}
              {t('knowledgeBases.overview.retryAll')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </section>
  )
}

function SpaceLinksPanel({
  base,
  sites,
  agentName,
  onChanged,
}: {
  base: AiKnowledgeBase
  sites: Array<{ id: number; agentName: string }>
  agentName: (id: number) => string
  onChanged: () => void
}) {
  const { t } = useTranslation('aiAdmin')
  const canUpdate = useHasPermission(PERMISSION_CODES.aiKbUpdate)
  const [linkTarget, setLinkTarget] = useState('')
  const [unlinkTarget, setUnlinkTarget] = useState<{ id: number; name: string } | null>(null)

  const candidates = sites.filter(
    (site) => site.id !== base.agentId && !base.linkedAgentIds.includes(site.id),
  )
  const chosen = linkTarget || (candidates[0] ? String(candidates[0].id) : '')

  const linkMutation = useMutation({
    mutationFn: (targetAgentId: number) => aiApi.linkKnowledgeBase(base.id, targetAgentId),
    onSuccess: () => {
      toast.success(t('knowledgeBases.bases.linked'))
      setLinkTarget('')
      onChanged()
    },
    onError: (error: Error) => toast.error(error.message),
  })
  const unlinkMutation = useMutation({
    mutationFn: (targetAgentId: number) => aiApi.unlinkKnowledgeBase(base.id, targetAgentId),
    onSuccess: () => {
      setUnlinkTarget(null)
      toast.success(t('knowledgeBases.bases.unlinked'))
      onChanged()
    },
    onError: (error: Error) => toast.error(error.message),
  })

  return (
    <div className="rounded-xl border border-admin bg-admin-surface p-4">
      <p className="text-xs text-admin-muted">{t('knowledgeBases.bases.hint')}</p>
      <div className="mt-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-admin px-3 py-2.5">
          <span className="text-xs font-medium text-admin-muted">{t('knowledgeBases.bases.owner')}</span>
          <span className="text-sm text-admin">{base.ownerAgentName ?? `#${base.agentId}`}</span>
          <StatusTag status="info" tone="info" label={t('knowledgeBases.bases.ownerBadge')} />
        </div>
        {base.linkedAgentIds.length === 0 ? (
          <p className="px-1 py-2 text-sm text-admin-muted">{t('knowledgeBases.bases.noneLinked')}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-admin">
            {base.linkedAgentIds.map((linkedAgentId) => (
              <li
                key={linkedAgentId}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-admin">{agentName(linkedAgentId)}</div>
                  <div className="text-xs text-admin-muted">{t('knowledgeBases.bases.subscriber')}</div>
                </div>
                {canUpdate ? (
                  <button
                    type="button"
                    className={adminGhostButtonClass}
                    disabled={unlinkMutation.isPending}
                    onClick={() =>
                      setUnlinkTarget({ id: linkedAgentId, name: agentName(linkedAgentId) })
                    }
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                    {t('knowledgeBases.bases.unlink')}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      {canUpdate && candidates.length > 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-admin pt-4">
          <Select
            className={cn(adminFieldClass, 'w-56')}
            value={chosen}
            onChange={(event) => setLinkTarget(event.target.value)}
            aria-label={t('knowledgeBases.bases.linkPick')}
          >
            {candidates.map((site) => (
              <option key={site.id} value={site.id}>
                {site.agentName}
              </option>
            ))}
          </Select>
          <button
            type="button"
            className={adminSecondaryButtonClass}
            disabled={linkMutation.isPending || !chosen}
            onClick={() => linkMutation.mutate(Number(chosen))}
          >
            {linkMutation.isPending ? <Spinner /> : null}
            <Plus className="h-4 w-4" aria-hidden />
            {t('knowledgeBases.bases.link')}
          </button>
        </div>
      ) : null}

      {unlinkTarget ? (
        <FormDialog
          title={t('knowledgeBases.bases.unlinkConfirmTitle')}
          closeLabel={t('knowledgeBases.cancel')}
          onClose={() => setUnlinkTarget(null)}
          size="s"
          danger
        >
          <p className="text-sm text-admin">
            {t('knowledgeBases.bases.unlinkConfirm', {
              name: unlinkTarget.name,
              base: base.name,
            })}
          </p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              onClick={() => setUnlinkTarget(null)}
            >
              {t('knowledgeBases.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={unlinkMutation.isPending}
              onClick={() => unlinkMutation.mutate(unlinkTarget.id)}
            >
              {unlinkMutation.isPending ? <Spinner /> : null}
              {t('knowledgeBases.bases.unlink')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}
