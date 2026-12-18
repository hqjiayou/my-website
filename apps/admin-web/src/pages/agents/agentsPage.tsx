import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'

import { agentApi } from '@/api'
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
import { AGENT_KIND_VALUES, SITE_STATUS_VALUES, SITE_TYPE_PRESETS, type AgentKind, type AgentListItem } from '@/types/site'

import { AgentPulse, AgentSpine } from '@/components/ai/agentIdentity'
import { buildSelfReport } from '@/lib/selfReport'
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
  const { q, status: statusFilter, type: agentTypeFilter } = list.values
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
  const total = sitesQuery.data?.total ?? 0
  const filteredEmpty =
    !sitesQuery.isPending && !sitesQuery.isError && records.length === 0 && list.hasFilters

  const allColumns = useMemo<DataTableColumn<AgentListItem>[]>(
    () => [
      {
        id: 'identity',
        header: t('list.columns.agentNameCode'),
        hideable: false,
        className: 'w-[30%] min-w-0',
        headerClassName: 'w-[30%]',
        cell: (row) => {
          const fact = factsByAgent.get(row.id)
          const report = fact ? buildSelfReport(fact) : null
          return (
            <div className="flex min-w-0 items-stretch gap-2.5">
              <AgentSpine
                agentId={row.id}
                state={report?.tone === 'blocked' ? 'error' : row.status === 'ACTIVE' ? 'live' : 'disabled'}
              />
              <div className="min-w-0 flex-1 py-0.5">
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
                    className="admin-focus-ring min-w-0 truncate font-medium text-v5-text hover:underline"
                  >
                    {row.agentName}
                  </Link>
                  <span className="min-w-0 truncate font-mono text-v5-sm text-v5-tertiary">{row.agentCode}</span>
                </div>
                {report ? (
                  <p className="mt-0.5 truncate text-v5-sm text-v5-secondary">
                    {tInbox(report.key, report.params)}
                  </p>
                ) : null}
              </div>
            </div>
          )
        },
      },
      {
        id: 'status',
        header: t('list.columns.status'),
        hideable: false,
        className: 'w-[12%]',
        headerClassName: 'w-[12%]',
        cell: (row) => (
          <StatusTag status={row.status} label={t(`status.${row.status}`, { defaultValue: row.status })} />
        ),
      },
      {
        id: 'chain',
        header: t('list.columns.chain'),
        className: 'w-[20%] min-w-0',
        headerClassName: 'w-[20%]',
        cell: (row) => {
          const hasChain = row.chainKeyCount > 0 || row.chainCliCount > 0
          if (!hasChain) {
            return <span className="block truncate text-v5-secondary">{t('list.associations.chainNone')}</span>
          }
          const counts = `CLI ${row.chainCliCount} · KEY ${row.chainKeyCount}`
          return (
            <span className="block truncate font-mono text-v5-sm text-v5-text" title={t('list.associations.chainConfigured')}>
              {counts}
            </span>
          )
        },
      },
      {
        id: 'capabilities',
        header: t('list.columns.capabilities'),
        className: 'w-[23%] min-w-0',
        headerClassName: 'w-[23%]',
        cell: (row) => {
          const promptText =
            row.promptTemplateName ??
            (row.promptConfigured ? t('list.associations.promptLocal') : t('list.associations.none'))
          const skillsText = t('list.associations.skillsKnowledge', {
            skills: row.defaultSkillCount,
            spaces: row.subscriptionCount,
          })
          return (
            <span className="block truncate" title={`${promptText} · ${skillsText}`}>
              <span className="text-v5-text">{promptText}</span>
              <span className="text-v5-tertiary"> · {skillsText}</span>
            </span>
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
    [canConfig, canKnowledge, canModel, canPrompt, canUpdate, factsByAgent, kindMutation, navigate, t, tInbox],
  )

  const columnVisibility = useColumnVisibility(allColumns, {
    storageKey: 'admin-web.agents-table.columns.v4',
    defaultHiddenIds: ['code', 'kind', 'prompt', 'skillsKnowledge', 'updatedAt'],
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
                {SITE_TYPE_PRESETS.map((preset) => (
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
