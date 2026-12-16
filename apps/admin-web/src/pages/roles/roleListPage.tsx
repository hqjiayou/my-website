import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { rbacApi } from '@/api/rbacApi'
import { DataTable, DataTableRowActions, FormDialog, StatusTag, type TableRowAction } from '@/components/admin'
import { Select } from '@/components/admin/select'
import { v5GhostButtonClass, v5PrimaryButtonClass } from '@/components/admin/v5Controls'
import { ConfirmDialog, ListPage, ListToolbar } from '@/components/page'
import { paginate, useListUrlState } from '@/hooks/useListUrlState'
import { isSuperAdminRole, PermissionGate, useHasPermission } from '@/router/permission'
import { PERMISSION_CODES, ROLE_STATUS, type RoleDto } from '@/types/rbac'

import { RoleEditPage } from './roleEditPage'
import { RolePermissionPage } from './rolePermissionPage'

const ROLE_LIST_KEYS = ['q', 'status'] as const

type BulkAction = 'enable' | 'disable' | 'delete'

/** V5 列表模板（DESIGN_SYSTEM §11.7）：搜索 / 状态 / 分页同步 URL，立即生效；行点击编辑；批量操作先确认。 */
export function RoleListPage() {
  const { t } = useTranslation('roles')
  const { t: tc } = useTranslation('common')
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.roleUpdate)
  const canDelete = useHasPermission(PERMISSION_CODES.roleDelete)
  const canAssign = useHasPermission(PERMISSION_CODES.rolePermissionView)

  const list = useListUrlState(ROLE_LIST_KEYS)
  const { q, status } = list.values
  const [selectedKeys, setSelectedKeys] = useState<Array<string | number>>([])
  const [dialog, setDialog] = useState<
    { kind: 'create' } | { kind: 'edit'; id: number } | { kind: 'permissions'; id: number } | null
  >(null)
  const [confirm, setConfirm] = useState<
    { kind: 'delete'; role: RoleDto } | { kind: 'bulk'; action: BulkAction; roles: RoleDto[] } | null
  >(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['roles', { status }],
    queryFn: () => rbacApi.listRoles(status ? { status } : {}),
  })

  const filtered = useMemo(() => {
    const keyword = q.trim().toLowerCase()
    const all = data ?? []
    if (!keyword) return all
    return all.filter((role) =>
      [role.roleCode, role.roleName, role.description].some((v) => v?.toLowerCase().includes(keyword)),
    )
  }, [data, q])
  const pageData = paginate(filtered, list.page, list.pageSize)
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['roles'] })

  const setStatus = (role: RoleDto, next: string) =>
    rbacApi.updateRole(role.id, { roleName: role.roleName, description: role.description ?? undefined, status: next })

  const statusMutation = useMutation({
    mutationFn: (role: RoleDto) =>
      setStatus(role, role.status === ROLE_STATUS.ACTIVE ? ROLE_STATUS.DISABLED : ROLE_STATUS.ACTIVE),
    onSuccess: () => {
      toast.success(t('list.messages.statusUpdated'))
      invalidate()
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const confirmMutation = useMutation({
    mutationFn: async (target: NonNullable<typeof confirm>) => {
      if (target.kind === 'delete') {
        await rbacApi.deleteRole(target.role.id)
        return { ok: 1, failed: 0 }
      }
      const results = await Promise.allSettled(
        target.roles.map((role) =>
          target.action === 'delete'
            ? rbacApi.deleteRole(role.id)
            : setStatus(role, target.action === 'enable' ? ROLE_STATUS.ACTIVE : ROLE_STATUS.DISABLED),
        ),
      )
      return {
        ok: results.filter((r) => r.status === 'fulfilled').length,
        failed: results.filter((r) => r.status === 'rejected').length,
      }
    },
    onSuccess: (result, target) => {
      setConfirm(null)
      setConfirmError(null)
      setSelectedKeys([])
      if (target.kind === 'delete') toast.success(t('list.messages.deleted'))
      else if (result.failed > 0) toast.error(t('list.bulk.partial', result))
      else toast.success(t('list.bulk.done', { count: result.ok }))
      invalidate()
    },
    onError: (err) => setConfirmError(err instanceof Error ? err.message : tc('error.unknown')),
  })

  const openBulk = (action: BulkAction) => {
    const roles = (data ?? []).filter((role) => selectedKeys.includes(role.id))
    setConfirmError(null)
    setConfirm({ kind: 'bulk', action, roles })
  }

  return (
    <ListPage
      testId="roles-list"
      title={t('list.title')}
      description={t('list.description')}
      actions={
        <PermissionGate code={PERMISSION_CODES.roleCreate}>
          <button type="button" onClick={() => setDialog({ kind: 'create' })} className={v5PrimaryButtonClass}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            {t('list.create')}
          </button>
        </PermissionGate>
      }
      toolbar={
        <ListToolbar
          search={{ value: q, onChange: (v) => list.setValue('q', v), placeholder: t('list.filters.searchPlaceholder') }}
          filters={
            <Select
              className="w-32"
              aria-label={t('list.columns.status')}
              value={status}
              onChange={(event) => list.setValue('status', event.target.value)}
            >
              <option value="">{t('list.filters.allStatus')}</option>
              <option value={ROLE_STATUS.ACTIVE}>{tc('enum.status.ACTIVE')}</option>
              <option value={ROLE_STATUS.DISABLED}>{tc('enum.status.DISABLED')}</option>
            </Select>
          }
          canReset={list.hasFilters}
          onReset={list.reset}
          onRefresh={() => void refetch()}
          refreshing={isFetching && !isPending}
          selectedCount={selectedKeys.length}
          onClearSelection={() => setSelectedKeys([])}
          bulkActions={
            <>
              {canUpdate ? (
                <>
                  <button type="button" className={v5GhostButtonClass} onClick={() => openBulk('enable')}>
                    {t('list.actions.enable')}
                  </button>
                  <button type="button" className={v5GhostButtonClass} onClick={() => openBulk('disable')}>
                    {t('list.actions.disable')}
                  </button>
                </>
              ) : null}
              {canDelete ? (
                <button type="button" className={`${v5GhostButtonClass} text-v5-danger`} onClick={() => openBulk('delete')}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  {t('list.actions.delete')}
                </button>
              ) : null}
            </>
          }
        />
      }
    >
      <DataTable
        density="default"
        columns={[
          {
            id: 'roleCode',
            header: t('list.columns.roleCode'),
            cell: (role) => (
              <span className="flex items-center gap-1.5 font-medium text-v5-text">
                <span className="font-mono">{role.roleCode}</span>
                {isSuperAdminRole(role.roleCode) ? (
                  <span className="rounded-v5-xs border border-v5-warning/35 px-1.5 text-v5-label leading-4 whitespace-nowrap text-v5-warning">
                    {t('list.badges.protected')}
                  </span>
                ) : null}
              </span>
            ),
          },
          { id: 'roleName', header: t('list.columns.roleName'), cell: (role) => role.roleName },
          { id: 'status', header: t('list.columns.status'), cell: (role) => <StatusTag status={role.status} /> },
          {
            id: 'description',
            header: t('list.columns.description'),
            cell: (role) => <span className="text-v5-secondary">{role.description || '—'}</span>,
          },
          {
            id: 'actions',
            header: <span className="sr-only">{t('list.columns.actions')}</span>,
            className: 'w-12',
            cell: (role) => (
              <RoleRowActions
                role={role}
                canUpdate={canUpdate}
                canAssign={canAssign}
                canDelete={canDelete}
                statusPending={statusMutation.isPending}
                onEdit={() => setDialog({ kind: 'edit', id: role.id })}
                onPermissions={() => setDialog({ kind: 'permissions', id: role.id })}
                onToggleStatus={() => statusMutation.mutate(role)}
                onDelete={() => {
                  setConfirmError(null)
                  setConfirm({ kind: 'delete', role })
                }}
              />
            ),
          },
        ]}
        data={pageData.items}
        rowKey={(role) => role.id}
        isLoading={isPending}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : t('list.error')}
        emptyKind={list.hasFilters ? 'filtered' : 'empty'}
        emptyMessage={list.hasFilters ? undefined : t('list.empty')}
        onClearFilters={list.hasFilters ? list.reset : undefined}
        onRetry={() => void refetch()}
        onRowClick={
          canUpdate
            ? (role) => {
                if (!isSuperAdminRole(role.roleCode)) setDialog({ kind: 'edit', id: role.id })
              }
            : undefined
        }
        selection={
          canUpdate || canDelete
            ? { selectedKeys, onChange: setSelectedKeys, isRowSelectable: (role) => !isSuperAdminRole(role.roleCode) }
            : undefined
        }
        pagination={{
          page: pageData.page,
          pageSize: list.pageSize,
          total: pageData.total,
          onPageChange: list.setPage,
          pageSizeOptions: [20, 50, 100],
          onPageSizeChange: list.setPageSize,
        }}
      />

      {dialog?.kind === 'create' ? (
        <FormDialog
          title={t('edit.createTitle')}
          description={t('edit.createDescription')}
          closeLabel={t('edit.actions.cancel')}
          onClose={() => setDialog(null)}
        >
          <RoleEditPage roleId="new" onClose={() => setDialog(null)} />
        </FormDialog>
      ) : null}
      {dialog?.kind === 'edit' ? (
        <FormDialog title={t('edit.editTitle')} closeLabel={t('edit.actions.cancel')} onClose={() => setDialog(null)}>
          <RoleEditPage roleId={String(dialog.id)} onClose={() => setDialog(null)} />
        </FormDialog>
      ) : null}
      {dialog?.kind === 'permissions' ? (
        <FormDialog title={t('permissions.title')} closeLabel={t('permissions.actions.cancel')} onClose={() => setDialog(null)} wide>
          <RolePermissionPage roleId={String(dialog.id)} onClose={() => setDialog(null)} />
        </FormDialog>
      ) : null}
      {confirm ? (
        <ConfirmDialog
          danger={confirm.kind === 'delete' || confirm.action !== 'enable'}
          title={
            confirm.kind === 'delete'
              ? t('list.messages.deleteConfirmTitle')
              : t(`list.bulk.${confirm.action}Title`, { count: confirm.roles.length })
          }
          description={
            confirm.kind === 'delete'
              ? t('list.messages.confirmDelete', { roleCode: confirm.role.roleCode })
              : t(`list.bulk.${confirm.action}Body`, { count: confirm.roles.length })
          }
          confirmLabel={
            confirm.kind === 'delete' || confirm.action === 'delete'
              ? t('list.actions.delete')
              : t(`list.actions.${confirm.action}`)
          }
          cancelLabel={t('list.actions.cancel')}
          pending={confirmMutation.isPending}
          error={confirmError}
          onCancel={() => setConfirm(null)}
          onConfirm={() => confirmMutation.mutate(confirm)}
        />
      ) : null}
    </ListPage>
  )
}

/** V5：行内只留共享溢出菜单；超级管理员角色的危险操作禁用并说明原因。 */
function RoleRowActions({
  role,
  canUpdate,
  canAssign,
  canDelete,
  statusPending,
  onEdit,
  onPermissions,
  onToggleStatus,
  onDelete,
}: {
  role: RoleDto
  canUpdate: boolean
  canAssign: boolean
  canDelete: boolean
  statusPending: boolean
  onEdit: () => void
  onPermissions: () => void
  onToggleStatus: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation('roles')
  const locked = isSuperAdminRole(role.roleCode)
  const reason = locked ? t('list.badges.protected') : undefined
  const actions: Array<TableRowAction<RoleDto>> = []
  if (canUpdate) actions.push({ id: 'edit', label: t('list.actions.edit'), onSelect: onEdit, disabled: locked, disabledReason: reason })
  if (canAssign) actions.push({ id: 'permissions', label: t('list.actions.assignPermissions'), onSelect: onPermissions, disabled: locked, disabledReason: reason })
  if (canUpdate)
    actions.push({
      id: 'status',
      label: role.status === ROLE_STATUS.ACTIVE ? t('list.actions.disable') : t('list.actions.enable'),
      onSelect: onToggleStatus,
      disabled: locked || statusPending,
      disabledReason: reason,
    })
  if (canDelete)
    actions.push({ id: 'delete', label: t('list.actions.delete'), danger: true, onSelect: onDelete, disabled: locked, disabledReason: reason })
  if (actions.length === 0) return null
  return (
    <div className="flex justify-end">
      <DataTableRowActions row={role} actions={actions} label={t('list.columns.actions')} />
    </div>
  )
}
