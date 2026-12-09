import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Bot, ChevronsUpDown } from 'lucide-react'
import { Suspense, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, Outlet, useLocation, useParams } from 'react-router-dom'

import { agentApi, type Site } from '@/api'
import { listAllSitesForAggregation } from '@/api/operation/aggregateSites'
import { ResourcePickerDrawer, StatusTag } from '@/components/admin'
import { adminGhostButtonClass } from '@/components/admin/controls'
import { RouteFallback } from '@/components/page'
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useHasPermission } from '@/router/permission'
import type { AgentListItem } from '@/types/site'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'

import { firstAgentConfigPath } from './agentConfigNav'

export interface AgentWorkspaceOutletContext {
  site: Site
}

const headerControlClass =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium leading-none transition admin-focus-ring disabled:opacity-60'

function formatUpdatedAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** 列表缺当前站时补一条展示用项，保证切换器总能看到当前智能体。 */
function ensureCurrentAgent(list: AgentListItem[], site: Site): AgentListItem[] {
  if (list.some((item) => item.id === site.id)) return list
  return [
    {
      id: site.id,
      agentCode: site.agentCode,
      agentName: site.agentName,
      agentType: site.agentType,
      status: site.status,
      defaultDomain: site.defaultDomain,
      version: site.version,
      createdAt: site.createdAt,
      updatedAt: site.updatedAt,
      agentKind: site.agentKind,
      subscriptionCount: 0,
      chainKeyCount: 0,
      chainCliCount: 0,
      promptTemplateId: site.promptTemplateId,
      promptTemplateName: null,
      promptConfigured: false,
      defaultSkillCount: 0,
    },
    ...list,
  ]
}

type WorkspaceTabKey = 'overview' | 'config' | 'debug' | 'runs' | 'settings'

function resolveActiveTab(pathname: string): WorkspaceTabKey {
  if (/\/agent\/[^/]+\/agent\/config(?:\/|$)/.test(pathname)) return 'config'
  if (/\/agent\/[^/]+\/agent\/debug(?:\/|$)/.test(pathname)) return 'debug'
  if (/\/agent\/[^/]+\/agent\/runs(?:\/|$)/.test(pathname)) return 'runs'
  if (/\/agent\/[^/]+\/agent\/settings(?:\/|$)/.test(pathname)) return 'settings'
  if (/\/agent\/[^/]+\/(?:basic|access|theme|contents|files)(?:\/|$)/.test(pathname)) return 'settings'
  return 'overview'
}

export function AgentWorkspaceLayout() {
  const { t } = useTranslation('sites')
  const location = useLocation()
  const { tryNavigate, dialog: unsavedDialog } = useUnsavedChangesGuard()
  const { agentId } = useParams()
  const parsedId = Number(agentId)
  const [pickerOpen, setPickerOpen] = useState(false)
  const canList = useHasPermission(PERMISSION_CODES.agentList)
  const canPrompt = useHasPermission(PERMISSION_CODES.aiPromptRead)
  const canKnowledge = useHasPermission(PERMISSION_CODES.aiKbList)
  const canConversations = useHasPermission(PERMISSION_CODES.aiConversationList)
  const canModel = useHasPermission(PERMISSION_CODES.aiModelRead)
  const canConfig = canPrompt || canKnowledge || canModel
  const canAi = canPrompt || canKnowledge || canConversations

  const { data: site, isPending, isError, error } = useQuery({
    queryKey: queryKeys.sites.detail(parsedId),
    queryFn: () => agentApi.getSite(parsedId),
    enabled: Number.isFinite(parsedId),
  })
  const agentsQuery = useQuery({
    queryKey: queryKeys.sites.list({ scope: 'aggregation' }),
    queryFn: () => listAllSitesForAggregation(),
    enabled: canList,
  })
  const agents = useMemo(
    () => (site ? ensureCurrentAgent(agentsQuery.data ?? [], site) : (agentsQuery.data ?? [])),
    [agentsQuery.data, site],
  )
  const activeTab = resolveActiveTab(location.pathname)

  const tabs = useMemo(() => {
    if (!site) return []
    // 无任一配置权限时不造假 models 入口；有权限则按 firstAgentConfigPath 顺序。
    const configTo = firstAgentConfigPath(site.id, { canModel, canPrompt, canKnowledge })
    const items: Array<{ key: WorkspaceTabKey; to: string; end?: boolean; visible: boolean }> = [
      { key: 'overview', to: ROUTES.apps.agent(site.id), end: true, visible: canAi },
      {
        key: 'config',
        to: configTo ?? ROUTES.apps.agent(site.id),
        visible: canConfig && configTo != null,
      },
      { key: 'debug', to: ROUTES.apps.agentDebug(site.id), visible: canPrompt },
      { key: 'runs', to: ROUTES.apps.agentRuns(site.id), visible: canConversations },
      { key: 'settings', to: ROUTES.apps.agentSettings(site.id), visible: true },
    ]
    return items.filter((item) => item.visible)
  }, [canAi, canConfig, canConversations, canKnowledge, canModel, canPrompt, site])

  if (!Number.isFinite(parsedId) || isError || (!isPending && !site)) {
    return (
      <p className="text-sm text-danger-emphasis">
        {error instanceof Error ? error.message : t('workspace.notFound.title')}
      </p>
    )
  }

  if (isPending || !site) {
    return <p className="text-sm text-admin-muted">{t('workspace.loading')}</p>
  }

  // Debug/Runs：固定为视口剩余高度，列表/消息在内部滚动；其它页保持自然高度。
  const fillViewport = activeTab === 'debug' || activeTab === 'runs' || activeTab === 'config'
  return (
    <>
    <section
      className={cn(
        fillViewport
          ? 'grid h-[calc(100dvh-52px-var(--admin-workspace-margin)*2-2*var(--admin-page-padding))] min-h-[32rem] grid-rows-[auto_minmax(0,1fr)]'
          : 'space-y-0',
        'admin-content-data',
      )}
    >
      {/* 身份带 + Tabs：弱边框连续工作面，对齐 V3 reference */}
      <div className="border-b border-admin-subtle">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-[18px]">
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <Link to={ROUTES.apps.sites} className={cn(adminGhostButtonClass, 'mt-1 shrink-0 gap-1.5')}>
              <ArrowLeft className="h-4 w-4" aria-hidden />
              <span className="sr-only sm:not-sr-only">{t('workspace.backToList')}</span>
            </Link>
            <span className="inline-grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg border border-admin bg-[rgb(var(--accent-muted))] text-primary">
              <Bot className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold leading-8 tracking-[-0.5px] text-admin">{site.agentName}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-sm text-admin-muted">
                <span className="font-mono text-xs">{site.agentCode}</span>
                <span aria-hidden>·</span>
                <StatusTag status={site.status} label={t(`status.${site.status}`, { defaultValue: site.status })} />
                {site.updatedAt ? (
                  <span className="hidden text-xs sm:inline">
                    <span className="mx-0.5" aria-hidden>
                      ·
                    </span>
                    {formatUpdatedAt(site.updatedAt)}
                  </span>
                ) : null}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canList && agents.length > 1 ? (
              <button
                type="button"
                className={cn(headerControlClass, 'max-w-[14rem] border-admin bg-admin-surface text-admin')}
                aria-label={t('workspace.actions.switchAgent')}
                onClick={() => setPickerOpen(true)}
              >
                <span className="min-w-0 truncate">{site.agentName}</span>
                <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-admin-muted" aria-hidden />
              </button>
            ) : null}
            {canPrompt && activeTab !== 'debug' ? (
              <Link to={ROUTES.apps.agentDebug(site.id)} className={adminGhostButtonClass}>
                {t('workspace.actions.debug')} ↗
              </Link>
            ) : null}
          </div>
        </div>

        <nav className="-mb-px flex gap-[23px] overflow-x-auto" aria-label={t('workspace.title')}>
          {tabs.map((tab) => {
            const selected = activeTab === tab.key
            return (
              <NavLink
                key={tab.key}
                to={tab.to}
                end={tab.end}
                aria-current={selected ? 'page' : undefined}
                className={cn(
                  'admin-focus-ring shrink-0 border-b-2 border-transparent py-[11px] text-sm font-medium text-admin-muted transition hover:text-admin',
                  selected && 'border-primary font-semibold text-admin',
                )}
              >
                {t(`workspace.tabs.${tab.key}`)}
              </NavLink>
            )
          })}
        </nav>
      </div>

      <div className={cn('flex min-h-0 min-w-0 flex-col', fillViewport && 'h-full')}>
        <Suspense fallback={<RouteFallback />}>
          {/* key：切换 Agent 时整棵子树重挂载，配合 useUnsavedChangesGuard 与面板级 key */}
          <Outlet key={site.id} context={{ site } satisfies AgentWorkspaceOutletContext} />
        </Suspense>
      </div>
    </section>

      <ResourcePickerDrawer
        open={pickerOpen}
        title={t('workspace.actions.switchAgent')}
        mode="single"
        items={agents}
        getId={(item) => String(item.id)}
        getAccessibleName={(item) => item.agentName}
        initialSelectedIds={[String(site.id)]}
        searchPlaceholder={t('workspace.actions.agentSearchPlaceholder')}
        searchText={(item) => `${item.agentName} ${item.agentCode} ${item.id}`}
        emptyMessage={t('workspace.actions.noAgents')}
        isLoading={agentsQuery.isPending}
        isError={agentsQuery.isError}
        errorMessage={
          agentsQuery.error instanceof Error
            ? agentsQuery.error.message
            : t('workspace.actions.agentsLoadFailed')
        }
        onRetry={() => void agentsQuery.refetch()}
        columns={[
          {
            id: 'name',
            header: t('workspace.actions.switchAgent'),
            cell: (item) => (
              <div>
                <div className="font-medium text-admin">{item.agentName}</div>
                <div className="text-xs text-admin-muted">{item.agentCode}</div>
              </div>
            ),
          },
        ]}
        confirmLabel={t('workspace.actions.switchAgent')}
        onConfirm={(ids) => {
          const nextId = ids[0]
          setPickerOpen(false)
          if (nextId && Number(nextId) !== site.id) {
            tryNavigate(ROUTES.apps.agent(nextId))
          }
        }}
        onClose={() => setPickerOpen(false)}
      />

      {unsavedDialog}
    </>
  )
}
