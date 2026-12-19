import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'

import { agentApi, aiApi } from '@/api'
import {
  DataTable,
  DataTableColumnMenu,
  DataTableRowActions,
  StatusTag,
  useColumnVisibility,
  type DataTableColumn,
  type TableRowAction,
} from '@/components/admin'
import { v5PrimaryButtonClass } from '@/components/admin/v5Controls'
import { ListPage, ListToolbar } from '@/components/page'
import { useListUrlState } from '@/hooks/useListUrlState'
import { ROUTES } from '@/router/config/routePaths'
import { PermissionGate, useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'
import {
  AGENT_KIND_VALUES,
  AGENT_PURPOSE_PRESETS,
  SITE_STATUS_VALUES,
  normalizeAgentPurpose,
  type AgentKind,
  type AgentListItem,
} from '@/types/site'

import { AgentPulse, AgentSpine } from '@/components/ai/agentIdentity'
import { agentHue } from '@/lib/agentHue'
import { cn } from '@/lib/cn'
import { buildSelfReport } from '@/lib/selfReport'
import { queryKeys } from '@/utils/http/queryKeys'
import { useInboxAccess } from '@/pages/inbox/inboxAccess'

import { firstAgentConfigPath } from './agentConfigNav'
import { AgentCreateDialog } from './agentCreateDialog'
import { Select } from '@/components/admin/select'

const PAGE_SIZE_OPTIONS = [10, 20, 50]
const AGENT_LIST_KEYS = ['q', 'status', 'type'] as const

/**
 * Agent 列表（V5 列表模板，DESIGN_SYSTEM §11.7）：页头放新建 → 工具栏（状态 / 类型立即生效，同步 URL；列管理在右）→ 表格（行 36）→ 分页（页码 / 每页同步 URL）。
 * 名称为真实链接；行点击 / Enter 进 Studio；次要动作收进 ⋯。
 */
export function AgentsPage() {
  const { t } = useTranslation('sites')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.agentUpdate)
  const canPrompt = useHasPermission(PERMISSION_CODES.aiPromptRead)
  const canModel = useHasPermission(PERMISSION_CODES.aiModelRead)
  const canKnowledge = useHasPermission(PERMISSION_CODES.aiKbList)
  const canConfig = canPrompt || canModel || canKnowledge
  const [createOpen, setCreateOpen] = useState(false)
  // V5 列表模板（§11.7）：状态 / 类型 / 页码 / 每页同步 URL（服务端分页）
  const list = useListUrlState(AGENT_LIST_KEYS)
  const { q, status: statusFilter, type: rawTypeFilter } = list.values
  // 旧链接 ?type=PERSONAL 等归一到新用途；后端筛选再以 IN（新值＋旧值）归组同查。
  const agentTypeFilter = rawTypeFilter ? normalizeAgentPurpose(rawTypeFilter) : rawTypeFilter
  const pageNum = list.page
  const pageSize = list.pageSize

  const sitesQuery = useQuery({
    queryKey: ['sites', { pageNum, pageSize, status: statusFilter, agentType: agentTypeFilter, keyword: q }],
    queryFn: () =>
      agentApi.listSites({
        pageNum,
        pageSize,
        status: statusFilter || undefined,
        keyword: q.trim() || undefined,
        agentType: agentTypeFilter || undefined,
      }),
  })
  const invalidateSites = () => {
    void queryClient.invalidateQueries({ queryKey: ['sites'] })
  }

  const kindMutation = useMutation({
    mutationFn: (input: { id: number; kind: AgentKind; version: number }) =>
      agentApi.updateAgentKind(input.id, { kind: input.kind, version: input.version }),
    onSuccess: () => {
      toast.success(t('list.messages.kindUpdated'))
      invalidateSites()
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : t('list.messages.kindUpdateFailed'))
      invalidateSites()
    },
  })

  const records = sitesQuery.data?.records ?? []
  // V6 身份样张：自述行与收件箱/侧栏共用同一查询缓存，不重复扇出
  const { t: tInbox } = useTranslation('inbox')
  const inboxAccess = useInboxAccess()
  const inboxQuery = useQuery({
    queryKey: inboxAccess.queryKey,
    queryFn: inboxAccess.queryFn,
    enabled: inboxAccess.canEnter,
    staleTime: 30_000,
  })
  const factsByAgent = useMemo(
    () => new Map((inboxQuery.data?.facts ?? []).map((f) => [f.agentId, f])),
    [inboxQuery.data],
  )
  // 主用模型摘要（#299 G3-C）：列表 DTO 只有鏈成員計數，主用/備名稱用既有
  // getAgentChain + 模型目錄解析；只對已配鏈的行扇出，queryKey 與 Build 共用。
  // 無權限/失敗顯示未知，不回填默認模型、不拿計數冒充名稱。
  const canChain = canPrompt || canModel
  const chainedRecords = records.filter((row) => row.chainKeyCount > 0 || row.chainCliCount > 0)
  const chainQueries = useQueries({
    queries: chainedRecords.map((row) => ({
      queryKey: queryKeys.sites.ai.chain(row.id),
      queryFn: () => aiApi.getAgentChain(row.id),
      enabled: canChain,
      staleTime: 30_000,
    })),
  })
  const chainByAgent = useMemo(
    () => new Map(chainedRecords.map((row, index) => [row.id, chainQueries[index]])),
    [chainedRecords, chainQueries],
  )
  const modelEntriesQuery = useQuery({
    queryKey: queryKeys.ai.modelEntries,
    queryFn: () => aiApi.listModelEntries(),
    enabled: canChain && chainedRecords.length > 0,
    staleTime: 30_000,
  })
  const entryById = useMemo(
    () => new Map((modelEntriesQuery.data ?? []).map((entry) => [entry.id, entry])),
    [modelEntriesQuery.data],
  )
  const total = sitesQuery.data?.total ?? 0
  const filteredEmpty =
    !sitesQuery.isPending && !sitesQuery.isError && records.length === 0 && list.hasFilters

  const allColumns = useMemo<DataTableColumn<AgentListItem>[]>(
    () => [
      {
        id: 'identity',
        header: t('list.columns.agentNameCode'),
        hideable: false,
        className: 'w-[24%] min-w-0',
        headerClassName: 'w-[24%]',
        cell: (row) => {
          const fact = factsByAgent.get(row.id)
          const report = fact ? buildSelfReport(fact) : null
          return (
            <div
              className="flex min-w-0 items-stretch gap-2.5 py-2"
              data-testid={`agent-identity-${row.id}`}
              title={report ? tInbox(report.key, report.params) : undefined}
            >
              <AgentSpine
                agentId={row.id}
                state={report?.tone === 'blocked' ? 'error' : row.status === 'ACTIVE' ? 'live' : 'disabled'}
              />
              <span
                aria-hidden
                className="flex size-7 flex-none items-center justify-center self-center rounded-v5-sm text-v5-sm font-semibold text-white"
                style={{ backgroundColor: `oklch(0.55 0.13 ${agentHue(row.id)})` }}
              >
                {row.agentName.trim().charAt(0) || '?'}
              </span>
              <div className="min-w-0 flex-1 self-center">
                <div className="flex min-w-0 items-center gap-2">
                  <AgentPulse
                    agentId={row.id}
                    state={
                      // 无实时运行证据不呼吸（#298 UoW-4）。
                      report?.tone === 'blocked'
                        ? 'error'
                        : report?.tone === 'attention'
                          ? 'awaiting'
                          : 'idle'
                    }
                  />
                  <Link
                    to={ROUTES.apps.agent(row.id)}
                    title={row.agentName}
                    className="admin-focus-ring min-w-0 truncate font-medium text-v5-text hover:underline"
                  >
                    {row.agentName}
                  </Link>
                </div>
                <p className="mt-0.5 truncate font-mono text-v5-sm text-v5-tertiary" title={row.agentCode}>
                  {row.agentCode}
                  <span className="font-sans"> · {t(`list.kind.${row.agentKind}`)}</span>
                </p>
              </div>
            </div>
          )
        },
      },
      {
        id: 'status',
        header: t('list.columns.status'),
        hideable: false,
        className: 'w-[9%]',
        headerClassName: 'w-[9%]',
        cell: (row) => (
          <StatusTag status={row.status} label={t(`status.${row.status}`, { defaultValue: row.status })} />
        ),
      },
      {
        id: 'liveVersion',
        header: t('list.columns.liveVersion'),
        className: 'w-[8%] min-w-0',
        headerClassName: 'w-[8%]',
        cell: (row) => {
          const fact = factsByAgent.get(row.id)
          if (!fact || fact.liveRevisionNo === undefined) {
            return (
              <span className="text-v5-secondary" data-testid={`agent-live-${row.id}`} data-state="unknown">
                {t('list.live.unknown')}
              </span>
            )
          }
          if (fact.liveRevisionNo === null || fact.liveRevisionNo === 0) {
            return (
              <span
                className="rounded border border-warning/40 bg-warning-muted px-1.5 py-px text-v5-sm text-warning-emphasis"
                data-testid={`agent-live-${row.id}`}
                data-state="unpublished"
              >
                {t('list.live.unpublished')}
              </span>
            )
          }
          return (
            <span
              className="font-mono text-v5-base text-v5-text"
              data-testid={`agent-live-${row.id}`}
              data-state="live"
            >
              r{fact.liveRevisionNo}
            </span>
          )
        },
      },
      {
        id: 'chain',
        header: t('list.columns.chain'),
        className: 'w-[23%] min-w-0',
        headerClassName: 'w-[23%]',
        cell: (row) => {
          const hasChain = row.chainKeyCount > 0 || row.chainCliCount > 0
          if (!hasChain) {
            return (
              <span className="block truncate text-v5-secondary" data-testid={`agent-chain-${row.id}`}>
                {t('list.associations.chainNone')}
              </span>
            )
          }
          if (!canChain) {
            return (
              <span className="block truncate text-v5-secondary" data-testid={`agent-chain-${row.id}`}>
                {t('list.chainSummary.unknown')}
              </span>
            )
          }
          const chainQuery = chainByAgent.get(row.id)
          if (!chainQuery || chainQuery.isPending || modelEntriesQuery.isPending) {
            return (
              <span className="block truncate text-v5-secondary" data-testid={`agent-chain-${row.id}`}>
                {t('list.chainSummary.loading')}
              </span>
            )
          }
          if (chainQuery.isError || modelEntriesQuery.isError || !chainQuery.data) {
            return (
              <span className="block truncate text-v5-secondary" data-testid={`agent-chain-${row.id}`}>
                {t('list.chainSummary.unknown')}
              </span>
            )
          }
          const nameOf = (id: number) => {
            const entry = entryById.get(id)
            if (!entry) return t('list.chainSummary.unknownEntry', { id })
            return entry.enabled
              ? entry.displayName
              : `${entry.displayName}（${t('list.chainSummary.disabled')}）`
          }
          const modeLine = (mode: 'CLI' | 'KEY', ids: number[]) => {
            if (ids.length === 0) return `${mode} · ${t('list.chainSummary.notConfigured')}`
            const backup =
              ids.length > 1
                ? ` → ${nameOf(ids[1])}（${t('list.chainSummary.backup')}）${ids.length > 2 ? ` +${ids.length - 2}` : ''}`
                : ''
            return `${mode} · ${nameOf(ids[0])}${backup}`
          }
          const cliLine = modeLine('CLI', chainQuery.data.cliEntryIds)
          const keyLine = modeLine('KEY', chainQuery.data.keyEntryIds)
          return (
            <div className="min-w-0 py-1" data-testid={`agent-chain-${row.id}`} title={`${keyLine}\n${cliLine}`}>
              <p className="truncate text-v5-base text-v5-text">{keyLine}</p>
              <p className="mt-0.5 truncate text-v5-sm text-v5-secondary">{cliLine}</p>
            </div>
          )
        },
      },
      {
        id: 'capabilities',
        header: t('list.columns.capabilities'),
        className: 'w-[17%] min-w-0',
        headerClassName: 'w-[17%]',
        cell: (row) => {
          const promptText =
            row.promptTemplateName ??
            (row.promptConfigured ? t('list.associations.promptLocal') : t('list.associations.none'))
          const skillsText = t('list.associations.skillsKnowledge', {
            skills: row.defaultSkillCount,
            spaces: row.subscriptionCount,
          })
          return (
            <div className="min-w-0 py-1" title={`${promptText} · ${skillsText}`}>
              <p className="truncate text-v5-base text-v5-text">{skillsText}</p>
              <p className="mt-0.5 truncate text-v5-sm text-v5-tertiary">{promptText}</p>
            </div>
          )
        },
      },
      {
        id: 'attention',
        header: t('list.columns.attention'),
        className: 'w-[11%] min-w-0',
        headerClassName: 'w-[11%]',
        cell: (row) => {
          const fact = factsByAgent.get(row.id)
          if (!fact) {
            return (
              <span className="text-v5-secondary" data-testid={`agent-attention-${row.id}`}>
                {t('list.attention.unknown')}
              </span>
            )
          }
          const tags: Array<{ key: string; label: string; className: string }> = []
          if ((fact.failedTurns24h ?? 0) > 0) {
            tags.push({
              key: 'failed',
              label: t('list.attention.failed', { count: fact.failedTurns24h ?? 0 }),
              className: 'border-danger/35 bg-danger-muted text-danger-emphasis',
            })
          }
          if ((fact.pendingLessons ?? 0) > 0) {
            tags.push({
              key: 'pending',
              label: t('list.attention.pendingLessons', { count: fact.pendingLessons ?? 0 }),
              className: 'border-warning/40 bg-warning-muted text-warning-emphasis',
            })
          }
          if (fact.configComplete === false) {
            tags.push({
              key: 'config',
              label: t('list.attention.configIncomplete'),
              className: 'border-warning/40 bg-warning-muted text-warning-emphasis',
            })
          }
          if ((fact.unknownSources?.length ?? 0) > 0 || fact.failedTurns24h == null || fact.pendingLessons == null) {
            tags.push({
              key: 'unknown',
              label: t('list.attention.unknown'),
              className: 'border-admin text-v5-secondary',
            })
          }
          if (tags.length === 0) {
            return (
              <span className="text-v5-tertiary" data-testid={`agent-attention-${row.id}`}>
                {t('list.attention.none')}
              </span>
            )
          }
          return (
            <div className="flex flex-wrap gap-1 py-1" data-testid={`agent-attention-${row.id}`}>
              {tags.map((tag) => (
                <span key={tag.key} className={cn('rounded border px-1.5 py-px text-v5-sm', tag.className)}>
                  {tag.label}
                </span>
              ))}
            </div>
          )
        },
      },
      {
        id: 'code',
        header: t('list.columns.agentCode'),
        className: 'w-[12%] min-w-0',
        headerClassName: 'w-[12%]',
        cell: (row) => (
          <span className="block truncate font-mono text-v5-sm text-admin-muted" title={row.agentCode}>
            {row.agentCode}
          </span>
        ),
      },
      {
        id: 'kind',
        header: t('list.columns.agentKind'),
        className: 'w-[10%]',
        headerClassName: 'w-[10%]',
        cell: (row) => <span className="text-v5-base text-admin">{t(`list.kind.${row.agentKind}`)}</span>,
      },
      {
        id: 'agentType',
        header: t('list.columns.agentType'),
        className: 'w-[10%]',
        headerClassName: 'w-[10%]',
        // 存量旧值（PERSONAL 等）按新用途显示；自订标签原样。
        cell: (row) => (
          <span className="text-v5-base text-admin">
            {t(`agentType.${normalizeAgentPurpose(row.agentType)}`, { defaultValue: row.agentType })}
          </span>
        ),
      },
      {
        id: 'prompt',
        header: t('list.columns.prompt'),
        className: 'w-[14%] min-w-0',
        headerClassName: 'w-[14%]',
        cell: (row) => {
          const text =
            row.promptTemplateName ??
            (row.promptConfigured ? t('list.associations.promptLocal') : t('list.associations.none'))
          return (
            <span className="block truncate text-v5-sm text-admin-muted" title={text}>
              {text}
            </span>
          )
        },
      },
      {
        id: 'skillsKnowledge',
        header: t('list.columns.skillsKnowledge'),
        className: 'w-[12%] min-w-0',
        headerClassName: 'w-[12%]',
        cell: (row) => {
          const text = t('list.associations.skillsKnowledge', {
            skills: row.defaultSkillCount,
            spaces: row.subscriptionCount,
          })
          return (
            <span className="block truncate text-v5-sm text-admin-muted" title={text}>
              {text}
            </span>
          )
        },
      },
      {
        id: 'updatedAt',
        header: t('list.columns.updatedAt'),
        className: 'w-[10%]',
        headerClassName: 'w-[10%]',
        cell: (row) => (
          <span className="whitespace-nowrap font-variant-numeric tabular-nums text-v5-sm text-admin-muted">
            {new Date(row.updatedAt).toLocaleString()}
          </span>
        ),
      },
      {
        id: 'actions',
        header: <span className="sr-only">{t('list.columns.actions')}</span>,
        hideable: false,
        className: 'w-12',
        headerClassName: 'w-12',
        cell: (row) => {
          const configPath = canConfig
            ? firstAgentConfigPath(row.id, { canModel, canPrompt, canKnowledge })
            : null
          const moreActions: Array<TableRowAction<AgentListItem>> = []
          if (configPath) {
            const path = configPath
            moreActions.push({
              id: 'configure',
              label: t('list.actions.configure'),
              onSelect: () => navigate(path),
            })
          }
          if (canUpdate) {
            for (const kind of AGENT_KIND_VALUES) {
              if (kind === row.agentKind) continue
              moreActions.push({
                id: `kind-${kind}`,
                label: `${t('list.actions.setKindPrefix')}: ${t(`list.kind.${kind}`)}`,
                onSelect: (item) =>
                  kindMutation.mutate({
                    id: item.id,
                    kind,
                    version: item.version,
                  }),
              })
            }
          }
          // V5：打开 Studio 由名称链接 / 行点击 / Enter 承担，行内只留 ⋯
          if (moreActions.length === 0) return null
          return (
            <div className="flex justify-end">
              <DataTableRowActions
                row={row}
                actions={moreActions}
                label={t('list.actions.moreFor', { name: row.agentName })}
              />
            </div>
          )
        },
      },
    ],
    [canChain, canConfig, canKnowledge, canModel, canPrompt, canUpdate, chainByAgent, entryById, factsByAgent, kindMutation, modelEntriesQuery.isError, modelEntriesQuery.isPending, navigate, t, tInbox],
  )

  const columnVisibility = useColumnVisibility(allColumns, {
    storageKey: 'admin-web.agents-table.columns.v5',
    defaultHiddenIds: ['code', 'kind', 'agentType', 'prompt', 'skillsKnowledge', 'updatedAt'],
  })
  const visibleColumns = columnVisibility.visibleColumns as DataTableColumn<AgentListItem>[]

  const columnMenu = (
    <DataTableColumnMenu
      columns={allColumns.map((column) => ({
        id: column.id,
        label: column.id === 'actions' ? t('list.columns.actions') : column.header,
        hideable: column.hideable,
        visible: columnVisibility.isVisible(column.id),
      }))}
      onToggle={columnVisibility.toggle}
      onReset={columnVisibility.reset}
    />
  )

  return (
    <ListPage
      testId="agents-list"
      title={t('list.title')}
      description={t('list.description')}
      actions={
        <PermissionGate code={PERMISSION_CODES.agentCreate}>
          <button type="button" onClick={() => setCreateOpen(true)} className={v5PrimaryButtonClass}>
            <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
            {t('list.createSite')}
          </button>
        </PermissionGate>
      }
      toolbar={
        <ListToolbar
          search={{ value: q, onChange: (v) => list.setValue('q', v), placeholder: t('list.filters.searchPlaceholder') }}
          filters={
            <>
              <Select
                className="w-32"
                aria-label={t('list.columns.status')}
                value={statusFilter}
                onChange={(event) => list.setValue('status', event.target.value)}
              >
                <option value="">{t('list.filters.allStatus')}</option>
                {SITE_STATUS_VALUES.map((status) => (
                  <option key={status} value={status}>
                    {t(`status.${status}`)}
                  </option>
                ))}
              </Select>
              <Select
                className="w-36"
                aria-label={t('list.filters.agentType')}
                value={agentTypeFilter}
                onChange={(event) => list.setValue('type', event.target.value)}
              >
                <option value="">{t('list.filters.allAgentType')}</option>
                {agentTypeFilter && !AGENT_PURPOSE_PRESETS.includes(agentTypeFilter) ? (
                  <option value={agentTypeFilter}>{agentTypeFilter}</option>
                ) : null}
                {AGENT_PURPOSE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {t(`agentType.${preset}`, { defaultValue: preset })}
                  </option>
                ))}
              </Select>
            </>
          }
          canReset={list.hasFilters}
          onReset={list.reset}
          onRefresh={() => void sitesQuery.refetch()}
          refreshing={sitesQuery.isFetching && !sitesQuery.isPending}
          end={columnMenu}
        />
      }
    >
      <DataTable
        density="default"
        tableClassName="table-fixed"
        columns={visibleColumns}
        data={records}
        rowKey={(row) => row.id}
        isLoading={sitesQuery.isPending}
        isError={sitesQuery.isError}
        errorMessage={sitesQuery.error instanceof Error ? sitesQuery.error.message : undefined}
        onRetry={() => void sitesQuery.refetch()}
        emptyMessage={filteredEmpty ? t('list.emptyFiltered') : t('list.empty')}
        emptyDescription={filteredEmpty ? undefined : t('list.emptyDescription')}
        emptyKind={filteredEmpty ? 'filtered' : 'empty'}
        emptyAction={
          filteredEmpty ? undefined : (
            <PermissionGate code={PERMISSION_CODES.agentCreate}>
              <button type="button" onClick={() => setCreateOpen(true)} className={v5PrimaryButtonClass}>
                <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                {t('list.emptyAction')}
              </button>
            </PermissionGate>
          )
        }
        onClearFilters={filteredEmpty ? list.reset : undefined}
        onRowClick={(row) => navigate(ROUTES.apps.agent(row.id))}
        pagination={{
          page: pageNum,
          pageSize,
          total,
          onPageChange: list.setPage,
          pageSizeOptions: PAGE_SIZE_OPTIONS,
          onPageSizeChange: list.setPageSize,
        }}
      />

      {createOpen ? <AgentCreateDialog onClose={() => setCreateOpen(false)} /> : null}
    </ListPage>
  )
}
