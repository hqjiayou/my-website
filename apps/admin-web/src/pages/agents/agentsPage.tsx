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
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { PermissionGate, useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'
import { AGENT_KIND_VALUES, SITE_STATUS_VALUES, SITE_TYPE_PRESETS, type AgentKind, type AgentListItem } from '@/types/site'

import { AgentCreateDialog } from './agentCreateDialog'

const PAGE_SIZE_OPTIONS = [10, 20, 50]

/**
 * 智能体列表：发现 / 筛选 / 进入工作区 / 新建。
 * 紧凑资源管理表；筛选仅服务端 status/agentType（UI 明示，不上假全库搜索）。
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
        id: 'name',
        header: t('list.columns.agentName'),
        hideable: false,
        className: 'w-[16%]',
        headerClassName: 'w-[16%]',
        cell: (row) => (
          <div className="min-w-0 py-0.5">
            {/* 真实 Link：可新标签打开 / 键盘进入；行点击捷径不替代本链接。 */}
            <Link
              to={ROUTES.apps.agent(row.id)}
              className="admin-focus-ring block truncate text-sm font-medium text-admin hover:underline"
            >
              {row.agentName}
            </Link>
          </div>
        ),
      },
      {
        id: 'code',
        header: t('list.columns.agentCode'),
        className: 'w-[12%]',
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
        cell: (row) =>
          canUpdate ? (
            <div onClick={(event) => event.stopPropagation()}>
              <select
                className={cn(adminFilterFieldClass, 'w-full max-w-[7.5rem]')}
                aria-label={t('list.columns.agentKind')}
                value={row.agentKind}
                disabled={kindMutation.isPending && kindMutation.variables?.id === row.id}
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
            </div>
          ) : (
            <span className="text-sm text-admin">{t(`list.kind.${row.agentKind}`)}</span>
          ),
      },
      {
        id: 'status',
        header: t('list.columns.status'),
        hideable: false,
        className: 'w-[8%] text-center',
        headerClassName: 'w-[8%] text-center',
        cell: (row) => (
          <StatusTag status={row.status} label={t(`status.${row.status}`, { defaultValue: row.status })} />
        ),
      },
      {
        id: 'chain',
        header: t('list.columns.chain'),
        className: 'w-[12%]',
        headerClassName: 'w-[12%]',
        cell: (row) => {
          const text =
            row.chainKeyCount === 0 && row.chainCliCount === 0
              ? t('list.associations.chainNone')
              : `KEY ${row.chainKeyCount} / CLI ${row.chainCliCount}`
          return (
            <span className="truncate text-xs text-admin-muted" title={text}>
              {text}
            </span>
          )
        },
      },
      {
        id: 'prompt',
        header: t('list.columns.prompt'),
        className: 'w-[14%]',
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
        className: 'w-[12%]',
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
        className: 'w-[10%] text-right',
        headerClassName: 'w-[10%] text-right',
        cell: (row) => {
          const moreActions: Array<TableRowAction<AgentListItem>> = []
          if (canPrompt) {
            moreActions.push({
              id: 'debug',
              label: t('workspace.actions.debug'),
              onSelect: (item) => navigate(ROUTES.apps.agentDebug(item.id)),
            })
          }
          return (
            <div className="inline-flex items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
              <button
                type="button"
                className={adminSecondaryButtonSmClass}
                onClick={() => navigate(ROUTES.apps.agent(row.id))}
              >
                {t('list.actions.openWorkspace')}
              </button>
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
    [canPrompt, canUpdate, kindMutation, navigate, t],
  )

  const columnVisibility = useColumnVisibility(allColumns, {
    storageKey: 'admin-web.agents-table.columns.v3',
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
        className="mb-3"
        title={t('list.title')}
        description={t('list.description')}
      />

      <div className="admin-table-shell">
        <div className="admin-table-toolbar space-y-2">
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
              <>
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
                <PermissionGate code={PERMISSION_CODES.agentCreate}>
                  <button type="button" onClick={() => setCreateOpen(true)} className={adminPrimaryButtonClass}>
                    <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                    {t('list.createSite')}
                  </button>
                </PermissionGate>
              </>
            }
          />
          <p className="text-xs text-admin-muted">{t('list.filters.serverOnlyHint')}</p>
        </div>

        <DataTable
          className="rounded-none border-0 border-t-0"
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
      </div>

      {createOpen ? <AgentCreateDialog onClose={() => setCreateOpen(false)} /> : null}
    </section>
  )
}
