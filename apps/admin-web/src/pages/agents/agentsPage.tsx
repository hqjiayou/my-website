import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bot, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'

import { agentApi } from '@/api'
import {
  AdminPageHeader,
  DataTable,
  DataTableColumnMenu,
  DataTableRowActions,
  DataTableToolbar,
  StatusTag,
  useColumnVisibility,
  type DataTableColumn,
  type TableRowAction,
} from '@/components/admin'
import {
  adminFilterFieldClass,
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { ROUTES } from '@/router/config/routePaths'
import { PermissionGate, useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'
import { AGENT_KIND_VALUES, SITE_STATUS_VALUES, SITE_TYPE_PRESETS, type AgentKind, type AgentListItem } from '@/types/site'

import { firstAgentConfigPath } from './agentConfigNav'
import { AgentCreateDialog } from './agentCreateDialog'

const PAGE_SIZE_OPTIONS = [10, 20, 50]

/**
 * Agent 列表（V3 标杆）：Page Header → Toolbar → Table → Pagination。
 * 默认五列：身份 / 状态 / 模型链 / 能力配置 / 操作。无假统计卡、无健康度指标。
 * 列表由 `.admin-main` 滚动（不挂 `.admin-page-fill`）。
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
  const [pageNum, setPageNum] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [statusFilter, setStatusFilter] = useState('')
  const [agentTypeFilter, setAgentTypeFilter] = useState('')

  const sitesQuery = useQuery({
    queryKey: ['sites', { pageNum, pageSize, status: statusFilter, agentType: agentTypeFilter }],
    queryFn: () =>
      agentApi.listSites({
        pageNum,
        pageSize,
        status: statusFilter || undefined,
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
  const total = sitesQuery.data?.total ?? 0
  const filteredEmpty =
    !sitesQuery.isPending && !sitesQuery.isError && records.length === 0 && Boolean(statusFilter || agentTypeFilter)

  const allColumns = useMemo<DataTableColumn<AgentListItem>[]>(
    () => [
      {
        id: 'identity',
        header: t('list.columns.agentNameCode'),
        hideable: false,
        className: 'w-[30%] min-w-0',
        headerClassName: 'w-[30%]',
        cell: (row) => (
          <div className="flex min-w-0 items-center gap-2.5 py-0.5">
            <span
              className="inline-grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg border border-admin bg-[rgb(var(--accent-muted))] text-primary"
              aria-hidden
            >
              <Bot className="h-4 w-4" strokeWidth={1.5} />
            </span>
            <div className="min-w-0">
              <Link
                to={ROUTES.apps.agent(row.id)}
                className="admin-focus-ring block truncate text-sm font-semibold text-admin hover:underline"
              >
                {row.agentName}
              </Link>
              <p className="mt-0.5 truncate font-mono text-xs text-admin-muted">
                {row.agentCode}
                <span className="mx-1 text-admin-muted/70">·</span>
                {t(`list.kind.${row.agentKind}`)}
              </p>
            </div>
          </div>
        ),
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
            return <p className="truncate text-xs text-admin-muted">{t('list.associations.chainNone')}</p>
          }
          const counts = `CLI ${row.chainCliCount} · KEY ${row.chainKeyCount}`
          return (
            <div className="min-w-0">
              <p className="truncate font-mono text-xs text-admin" title={counts}>
                {counts}
              </p>
              <p className="mt-0.5 truncate text-xs text-admin-muted">{t('list.associations.chainConfigured')}</p>
            </div>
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
            <div className="min-w-0">
              <p className="truncate text-sm text-admin" title={promptText}>
                {promptText}
              </p>
              <p className="mt-0.5 truncate text-xs text-admin-muted" title={skillsText}>
                {skillsText}
              </p>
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
          <span className="block truncate font-mono text-xs text-admin-muted" title={row.agentCode}>
            {row.agentCode}
          </span>
        ),
      },
      {
        id: 'kind',
        header: t('list.columns.agentKind'),
        className: 'w-[10%]',
        headerClassName: 'w-[10%]',
        cell: (row) => <span className="text-sm text-admin">{t(`list.kind.${row.agentKind}`)}</span>,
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
            <span className="block truncate text-xs text-admin-muted" title={text}>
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
            <span className="block truncate text-xs text-admin-muted" title={text}>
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
          <span className="whitespace-nowrap font-variant-numeric tabular-nums text-xs text-admin-muted">
            {new Date(row.updatedAt).toLocaleString()}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t('list.columns.actions'),
        hideable: false,
        className: 'w-[15%] whitespace-nowrap',
        headerClassName: 'w-[15%] whitespace-nowrap',
        cell: (row) => {
          const moreActions: Array<TableRowAction<AgentListItem>> = []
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
          const configPath = canConfig
            ? firstAgentConfigPath(row.id, { canModel, canPrompt, canKnowledge })
            : null
          return (
            <div
              className="inline-flex flex-nowrap items-center gap-1.5 whitespace-nowrap"
              onClick={(event) => event.stopPropagation()}
            >
              {configPath ? (
                <button
                  type="button"
                  className={adminSecondaryButtonSmClass}
                  onClick={() => navigate(configPath)}
                >
                  {t('list.actions.configure')}
                </button>
              ) : null}
              {canPrompt ? (
                <button
                  type="button"
                  className={adminGhostButtonClass}
                  onClick={() => navigate(ROUTES.apps.agentDebug(row.id))}
                >
                  {t('list.actions.debug')}
                </button>
              ) : null}
              {moreActions.length > 0 ? (
                <DataTableRowActions
                  row={row}
                  actions={moreActions}
                  label={t('list.actions.moreFor', { name: row.agentName })}
                />
              ) : null}
            </div>
          )
        },
      },
    ],
    [canConfig, canKnowledge, canModel, canPrompt, canUpdate, kindMutation, navigate, t],
  )

  const columnVisibility = useColumnVisibility(allColumns, {
    storageKey: 'admin-web.agents-table.columns.v4',
    defaultHiddenIds: ['code', 'kind', 'prompt', 'skillsKnowledge', 'updatedAt'],
  })
  const visibleColumns = columnVisibility.visibleColumns as DataTableColumn<AgentListItem>[]

  function resetFilters() {
    setStatusFilter('')
    setAgentTypeFilter('')
    setPageNum(1)
  }

  return (
    <section className="admin-content-data">
      <AdminPageHeader
        className="mb-[18px]"
        title={t('list.title')}
        description={t('list.description')}
        action={
          <PermissionGate code={PERMISSION_CODES.agentCreate}>
            <button type="button" onClick={() => setCreateOpen(true)} className={adminPrimaryButtonClass}>
              <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              {t('list.createSite')}
            </button>
          </PermissionGate>
        }
      />

      <div className="admin-table-toolbar">
        <DataTableToolbar
          layout="list"
          value=""
          onChange={() => undefined}
          onReset={resetFilters}
          onRefresh={() => void sitesQuery.refetch()}
          isRefreshing={sitesQuery.isFetching && !sitesQuery.isPending}
          showSearch={false}
          filters={
            <>
              <select
                className={adminFilterFieldClass}
                aria-label={t('list.columns.status')}
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value)
                  setPageNum(1)
                }}
              >
                <option value="">{t('list.filters.allStatus')}</option>
                {SITE_STATUS_VALUES.map((status) => (
                  <option key={status} value={status}>
                    {t(`status.${status}`)}
                  </option>
                ))}
              </select>
              <select
                className={adminFilterFieldClass}
                aria-label={t('list.filters.agentType')}
                value={agentTypeFilter}
                onChange={(event) => {
                  setAgentTypeFilter(event.target.value)
                  setPageNum(1)
                }}
              >
                <option value="">{t('list.filters.allAgentType')}</option>
                {SITE_TYPE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {t(`agentType.${preset}`, { defaultValue: preset })}
                  </option>
                ))}
              </select>
            </>
          }
          trailing={
            <DataTableColumnMenu
              columns={allColumns.map((column) => ({
                id: column.id,
                label: column.header,
                hideable: column.hideable,
                visible: columnVisibility.isVisible(column.id),
              }))}
              onToggle={columnVisibility.toggle}
              onReset={columnVisibility.reset}
            />
          }
        />
      </div>

      <DataTable
        className="rounded-none border-0"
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
              <button type="button" onClick={() => setCreateOpen(true)} className={adminPrimaryButtonClass}>
                <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                {t('list.emptyAction')}
              </button>
            </PermissionGate>
          )
        }
        onClearFilters={filteredEmpty ? resetFilters : undefined}
        onRowClick={(row) => navigate(ROUTES.apps.agent(row.id))}
        pagination={{
          page: pageNum,
          pageSize,
          total,
          onPageChange: setPageNum,
          pageSizeOptions: PAGE_SIZE_OPTIONS,
          onPageSizeChange: (next) => {
            setPageSize(next)
            setPageNum(1)
          },
        }}
      />

      {createOpen ? <AgentCreateDialog onClose={() => setCreateOpen(false)} /> : null}
    </section>
  )
}
