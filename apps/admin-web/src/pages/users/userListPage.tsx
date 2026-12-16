import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { rbacApi } from '@/api/rbacApi'
import { DataTable, DataTableRowActions, FormDialog, StatusTag, type TableRowAction } from '@/components/admin'
import { v5FieldClass, v5GhostButtonClass, v5PrimaryButtonClass } from '@/components/admin/v5Controls'
import { ConfirmDialog, ListPage, ListToolbar } from '@/components/page'
import { paginate, useListUrlState } from '@/hooks/useListUrlState'
import { PermissionGate, useHasPermission } from '@/router/permission'
import { Select } from '@/components/admin/select'
import { useAuthStore } from '@/stores/authStore'
import { PERMISSION_CODES, USER_STATUS, type UserDto } from '@/types/rbac'

import { UserEditPage } from './userEditPage'
import { UserRolePage } from './userRolePage'

export function UserListPage() {
  const { t } = useTranslation('users')
  const { t: tc } = useTranslation('common')
  const queryClient = useQueryClient()
  const authUser = useAuthStore((state) => state.user)
  const meUserCode = authUser?.userCode

  const canUpdate = useHasPermission(PERMISSION_CODES.userUpdate)
  const canDelete = useHasPermission(PERMISSION_CODES.userDelete)
  const canStatus = useHasPermission(PERMISSION_CODES.userStatus)
  const canAssign = useHasPermission(PERMISSION_CODES.userRoleView)

  // V5 列表模板：搜索 / 状态 / 分页同步 URL，筛选立即生效（§11.7）
  const list = useListUrlState(USER_LIST_KEYS)
  const { q, status } = list.values
  const [selectedKeys, setSelectedKeys] = useState<Array<string | number>>([])
  const [dialog, setDialog] = useState<
    { kind: 'create' } | { kind: 'edit'; id: number } | { kind: 'roles'; id: number } | null
  >(null)
  const [confirm, setConfirm] = useState<
    | { kind: 'delete'; id: number; username: string }
    | { kind: 'bulk'; action: 'enable' | 'disable' | 'delete'; ids: number[] }
    | null
  >(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['users', { status }],
    queryFn: () => rbacApi.listUsers(status ? { status } : {}),
  })

  const filtered = useMemo(() => {
    const keyword = q.trim().toLowerCase()
    const all = data ?? []
    if (!keyword) return all
    return all.filter((user) =>
      [user.username, user.displayName, user.email].some((v) => v?.toLowerCase().includes(keyword)),
    )
  }, [data, q])
  const pageData = paginate(filtered, list.page, list.pageSize)

  const isLocked = (user: UserDto) =>
    Boolean(user.protectedUser || (meUserCode && user.userCode && meUserCode === user.userCode))

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ['users'] })

  const statusMutation = useMutation({
    mutationFn: ({ id, status: next }: { id: number; status: string }) => rbacApi.updateUserStatus(id, { status: next }),
    onSuccess: () => {
      toast.success(t('list.messages.statusUpdated'))
      invalidate()
    },
  })

  const confirmMutation = useMutation({
    mutationFn: async (target: NonNullable<typeof confirm>) => {
      if (target.kind === 'delete') {
        await rbacApi.deleteUser(target.id)
        return { ok: 1, failed: 0 }
      }
      const results = await Promise.allSettled(
        target.ids.map((id) =>
          target.action === 'delete'
            ? rbacApi.deleteUser(id)
            : rbacApi.updateUserStatus(id, {
                status: target.action === 'enable' ? USER_STATUS.ACTIVE : USER_STATUS.DISABLED,
              }),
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

  function toggleStatus(id: number, current: string) {
    const nextStatus = current === USER_STATUS.ACTIVE ? USER_STATUS.DISABLED : USER_STATUS.ACTIVE
    statusMutation.mutate({ id, status: nextStatus })
  }

  const selectedIds = selectedKeys.map(Number)
  const openBulk = (action: 'enable' | 'disable' | 'delete') => {
    setConfirmError(null)
    setConfirm({ kind: 'bulk', action, ids: selectedIds })
  }

  return (
    <ListPage
      testId="users-list"
      title={t('list.title')}
      description={t('list.description')}
      actions={
        <PermissionGate code={PERMISSION_CODES.userCreate}>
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
              className={`${v5FieldClass} w-32`}
              aria-label={t('list.columns.status')}
              value={status}
              onChange={(event) => list.setValue('status', event.target.value)}
            >
              <option value="">{t('list.filters.allStatus')}</option>
              <option value={USER_STATUS.ACTIVE}>{tc('enum.status.ACTIVE')}</option>
              <option value={USER_STATUS.DISABLED}>{tc('enum.status.DISABLED')}</option>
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
              {canStatus ? (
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
            id: 'username',
            header: t('list.columns.username'),
            cell: (user) => <UserNameCell user={user} meUserCode={meUserCode} selfLabel={t('list.badges.self')} protectedLabel={t('list.badges.protected')} />,
          },
          { id: 'displayName', header: t('list.columns.displayName'), cell: (user) => user.displayName || '—' },
          { id: 'email', header: t('list.columns.email'), cell: (user) => user.email || '—' },
          { id: 'phone', header: t('list.columns.phone'), cell: (user) => user.phone || '—' },
          { id: 'status', header: t('list.columns.status'), cell: (user) => <StatusTag status={user.status} /> },
          {
            id: 'actions',
            header: <span className="sr-only">{t('list.columns.actions')}</span>,
            className: 'w-12',
            cell: (user) => (
              <UserRowActions
                user={user}
                meUserCode={meUserCode}
                canUpdate={canUpdate}
                canStatus={canStatus}
                canAssign={canAssign}
                canDelete={canDelete}
                statusPending={statusMutation.isPending}
                onEdit={() => setDialog({ kind: 'edit', id: user.id })}
                onRoles={() => setDialog({ kind: 'roles', id: user.id })}
                onToggleStatus={() => toggleStatus(user.id, user.status)}
                onDelete={() => {
                  setConfirmError(null)
                  setConfirm({ kind: 'delete', id: user.id, username: user.username })
                }}
              />
            ),
          },
        ]}
        data={pageData.items}
        rowKey={(user) => user.id}
        isLoading={isPending}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : t('list.error')}
        emptyKind={list.hasFilters ? 'filtered' : 'empty'}
        emptyMessage={list.hasFilters ? undefined : t('list.empty')}
        onClearFilters={list.hasFilters ? list.reset : undefined}
        onRetry={() => void refetch()}
        onRowClick={canUpdate ? (user) => setDialog({ kind: 'edit', id: user.id }) : undefined}
        selection={
          canStatus || canDelete
            ? { selectedKeys, onChange: setSelectedKeys, isRowSelectable: (user) => !isLocked(user) }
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
          <UserEditPage userId="new" onClose={() => setDialog(null)} />
        </FormDialog>
      ) : null}
      {dialog?.kind === 'edit' ? (
        <FormDialog title={t('edit.editTitle')} closeLabel={t('edit.actions.cancel')} onClose={() => setDialog(null)}>
          <UserEditPage userId={String(dialog.id)} onClose={() => setDialog(null)} />
        </FormDialog>
      ) : null}
      {dialog?.kind === 'roles' ? (
        <FormDialog title={t('roles.title')} closeLabel={t('roles.cancel')} onClose={() => setDialog(null)} wide>
          <UserRolePage userId={String(dialog.id)} onClose={() => setDialog(null)} />
        </FormDialog>
      ) : null}
      {confirm ? (
        <ConfirmDialog
          danger={confirm.kind === 'delete' || confirm.action !== 'enable'}
          title={
            confirm.kind === 'delete'
              ? t('list.messages.deleteConfirmTitle')
              : t(`list.bulk.${confirm.action}Title`, { count: confirm.ids.length })
          }
          description={
            confirm.kind === 'delete'
              ? t('list.messages.confirmDelete', { username: confirm.username })
              : t(`list.bulk.${confirm.action}Body`, { count: confirm.ids.length })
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

const USER_LIST_KEYS = ['q', 'status'] as const

function UserNameCell({
  user,
  meUserCode,
  selfLabel,
  protectedLabel,
}: {
  user: UserDto
  meUserCode?: string
  selfLabel: string
  protectedLabel: string
}) {
  const isSelf = Boolean(meUserCode && user.userCode && meUserCode === user.userCode)
  const badge = 'rounded-v5-xs border px-1.5 text-v5-label leading-4 whitespace-nowrap'
  return (
    <div className="flex items-center gap-1.5 font-medium whitespace-nowrap text-v5-text">
      <span>{user.username}</span>
      {isSelf ? <span className={`${badge} border-v5-info/35 text-v5-info`}>{selfLabel}</span> : null}
      {user.protectedUser ? (
        <span className={`${badge} border-v5-warning/35 text-v5-warning`}>{protectedLabel}</span>
      ) : null}
    </div>
  )
}

/** V5：行内只留溢出菜单（共享 DataTableRowActions），编辑由行点击 / Enter 触发（§11.7）。 */
function UserRowActions({
  user,
  meUserCode,
  canUpdate,
  canStatus,
  canAssign,
  canDelete,
  statusPending,
  onEdit,
  onRoles,
  onToggleStatus,
  onDelete,
}: {
  user: UserDto
  meUserCode?: string
  canUpdate: boolean
  canStatus: boolean
  canAssign: boolean
  canDelete: boolean
  statusPending: boolean
  onEdit: () => void
  onRoles: () => void
  onToggleStatus: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation('users')
  const isSelf = Boolean(meUserCode && user.userCode && meUserCode === user.userCode)
  const dangerLocked = isSelf || user.protectedUser
  const lockedReason = isSelf ? t('list.messages.restrictedSelf') : t('list.messages.restrictedProtected')
  const actions: Array<TableRowAction<UserDto>> = []
  if (canUpdate) actions.push({ id: 'edit', label: t('list.actions.edit'), onSelect: onEdit })
  if (canAssign) actions.push({ id: 'roles', label: t('list.actions.assignRoles'), onSelect: onRoles })
  if (canStatus)
    actions.push({
      id: 'status',
      label: user.status === USER_STATUS.ACTIVE ? t('list.actions.disable') : t('list.actions.enable'),
      onSelect: onToggleStatus,
      disabled: dangerLocked || statusPending,
      disabledReason: dangerLocked ? lockedReason : undefined,
    })
  if (canDelete)
    actions.push({
      id: 'delete',
      label: t('list.actions.delete'),
      danger: true,
      onSelect: onDelete,
      disabled: dangerLocked,
      disabledReason: dangerLocked ? lockedReason : undefined,
    })
  if (actions.length === 0) return null
  return (
    <div className="flex justify-end">
      <DataTableRowActions row={user} actions={actions} label={t('list.columns.actions')} />
    </div>
  )
}
