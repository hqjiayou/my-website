import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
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
  adminPrimaryButtonClass,
} from '@/components/admin/controls'
import { ROUTES } from '@/router/config/routePaths'
import { PermissionGate, useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'
import { AGENT_KIND_VALUES, SITE_STATUS_VALUES, SITE_TYPE_PRESETS, type AgentKind, type AgentListItem } from '@/types/site'

import { AgentCreateDialog } from './agentCreateDialog'

const PAGE_SIZE_OPTIONS = [10, 20, 50]

const inlineSelectClass =
  'max-w-44 rounded-lg border border-admin bg-admin-surface px-2 py-1 text-xs text-admin disabled:opacity-50'

/**
 * 智能体列表：职责是发现 / 筛选 / 进入工作区 / 新建。
 * 知识订阅、Prompt、模型链的配置在工作区完成，不在本表行内弹层改。
 */
export function AgentsPage() {
  const { t } = useTranslation('sites')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.agentUpdate)
  const canPrompt = useHasPermission(PERMISSION_CODES.aiPromptRead)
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
      toast.error(error instanceof Error ? error.message : t('list.messages.kindUpdated'))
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
        id: 'name',
        header: t('list.columns.agentName'),
        hideable: false,
        cell: (row) => (
          <div className="min-w-0">
            <Link
              to={ROUTES.apps.agent(row.id)}
              className="admin-focus-ring block truncate font-semibold text-admin hover:underline"
              onClick={(event) => event.stopPropagation()}
            >
              {row.agentName}
            </Link>
            <div className="truncate font-mono text-xs text-admin-muted">{row.agentCode}</div>
          </div>
        ),
      },
      {
        id: 'kind',
        header: t('list.columns.agentKind'),
        cell: (row) => (
          <div onClick={(event) => event.stopPropagation()}>
            <select
              className={`${inlineSelectClass} font-medium`}
              aria-label={t('list.columns.agentKind')}
              value={row.agentKind}
              disabled={!canUpdate || (kindMutation.isPending && kindMutation.variables?.id === row.id)}
              onChange={(event) =>
                kindMutation.mutate({
                  id: row.id,
                  kind: event.target.value as AgentKind,
                  version: row.version,
                })
              }
            >
              {AGENT_KIND_VALUES.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`list.kind.${kind}`)}
                </option>
              ))}
            </select>
            <div className="mt-1 text-xs text-admin-muted">
              {t(`agentType.${row.agentType}`, { defaultValue: row.agentType })}
            </div>
          </div>
        ),
      },
      {
        id: 'status',
        header: t('list.columns.status'),
        hideable: false,
        cell: (row) => (
          <StatusTag status={row.status} label={t(`status.${row.status}`, { defaultValue: row.status })} />
        ),
      },
      {
        id: 'summary',
        header: t('list.columns.summary'),
        cell: (row) => {
          const chain =
            row.chainKeyCount === 0 && row.chainCliCount === 0
              ? t('list.associations.chainNone')
              : `KEY ${row.chainKeyCount} / CLI ${row.chainCliCount}`
          const prompt =
            row.promptTemplateName ??
            (row.promptConfigured ? t('list.associations.promptLocal') : t('list.associations.none'))
          return (
            <div className="space-y-0.5 text-xs text-admin-muted">
              <div>
                {t('list.associations.chainPreset')} · {chain}
              </div>
              <div>
                {t('list.associations.prompt')} · {prompt}
                {row.defaultSkillCount > 0
                  ? ` · ${t('list.associations.promptSkills', { count: row.defaultSkillCount })}`
                  : ''}
              </div>
              <div>
                {t('list.associations.subscriptions')} · {row.subscriptionCount}
              </div>
            </div>
          )
        },
      },
      {
        id: 'updatedAt',
        header: t('list.columns.updatedAt'),
        cell: (row) => (
          <span className="whitespace-nowrap text-xs text-admin-muted">
            {new Date(row.updatedAt).toLocaleString()}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t('list.columns.actions'),
        hideable: false,
        className: 'w-12 text-right',
        headerClassName: 'text-right',
        cell: (row) => {
          const actions: Array<TableRowAction<AgentListItem>> = [
            {
              id: 'open',
              label: t('list.actions.openWorkspace'),
              onSelect: (item) => navigate(ROUTES.apps.agent(item.id)),
            },
          ]
          if (canPrompt) {
            actions.push({
              id: 'debug',
              label: t('workspace.actions.debug'),
              onSelect: (item) => navigate(ROUTES.apps.agentDebug(item.id)),
            })
          }
          return (
            <div onClick={(event) => event.stopPropagation()}>
              <DataTableRowActions row={row} actions={actions} />
            </div>
          )
        },
      },
    ],
    [canPrompt, canUpdate, kindMutation, navigate, t],
  )

  const columnVisibility = useColumnVisibility(allColumns, {
    storageKey: 'admin-web.agents-table.columns.v2',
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
        title={t('list.title')}
        action={
          <PermissionGate code={PERMISSION_CODES.agentCreate}>
            <button type="button" onClick={() => setCreateOpen(true)} className={adminPrimaryButtonClass}>
              <Plus className="h-4 w-4" />
              {t('list.createSite')}
            </button>
          </PermissionGate>
        }
      />

      <div className="mb-3">
        <DataTableToolbar
          value=""
          onChange={() => undefined}
          onReset={resetFilters}
          onRefresh={() => void sitesQuery.refetch()}
          isRefreshing={sitesQuery.isFetching}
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
                aria-label={t('list.columns.agentType')}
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
        columns={visibleColumns}
        data={records}
        rowKey={(row) => row.id}
        isLoading={sitesQuery.isPending}
        isError={sitesQuery.isError}
        errorMessage={sitesQuery.error instanceof Error ? sitesQuery.error.message : undefined}
        onRetry={() => void sitesQuery.refetch()}
        emptyMessage={filteredEmpty ? undefined : t('list.empty')}
        emptyKind={filteredEmpty ? 'filtered' : 'empty'}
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
