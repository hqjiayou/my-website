import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'

import { rbacApi } from '@/api/rbacApi'
import { useReportFormDialogDirty } from '@/hooks/useFormDialogDirty'
import { v5FormActionsClass, v5PrimaryButtonClass, v5SecondaryButtonClass } from '@/components/admin/v5Controls'
import { AdminPageHeader, Spinner } from '@/components/admin'
import { cn } from '@/lib/cn'
import { isSuperAdminRole, useHasPermission } from '@/router/permission'
import { ROUTES } from '@/router/config/routePaths'
import { useAuthStore } from '@/stores/authStore'
import { PERMISSION_CODES, USER_STATUS, type RoleDto } from '@/types/rbac'

export function UserRolePage({
  userId: userIdProp,
  onClose,
}: {
  userId?: string
  onClose?: () => void
} = {}) {
  const { t } = useTranslation('users')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const params = useParams()
  const userId = userIdProp ?? params.userId
  const parsedUserId = Number(userId)
  const close = onClose ?? (() => navigate(ROUTES.system.users))
  const canSave = useHasPermission(PERMISSION_CODES.userRoleUpdate)
  const authUser = useAuthStore((state) => state.user)
  const meUserCode = authUser?.userCode

  const {
    data: allRoles = [],
    isPending: isRolesPending,
    isError: isRolesError,
    error: rolesError,
    refetch: refetchRoles,
  } = useQuery({
    queryKey: ['roles'],
    queryFn: () => rbacApi.listRoles(),
  })

  const {
    data: user,
    isPending: isUserPending,
    isError: isUserError,
    error: userError,
    refetch: refetchUser,
  } = useQuery({
    queryKey: ['users', parsedUserId],
    queryFn: () => rbacApi.getUser(parsedUserId),
    enabled: Number.isFinite(parsedUserId),
  })

  const {
    data: userRoles,
    isPending: isUserRolesPending,
    isError: isUserRolesError,
    error: userRolesError,
    refetch: refetchUserRoles,
  } = useQuery({
    queryKey: ['users', parsedUserId, 'roles'],
    queryFn: () => rbacApi.getUserRoles(parsedUserId),
    enabled: Number.isFinite(parsedUserId),
  })

  const assignableRoles = useMemo(
    () => allRoles.filter((role) => !isSuperAdminRole(role.roleCode) && role.status === USER_STATUS.ACTIVE),
    [allRoles],
  )

  // self / 保护态消费详情字段，不用角色 binding 推导
  const isSelf = Boolean(meUserCode && user?.userCode && meUserCode === user.userCode)
  const protectedUser = user?.protectedUser === true
  const readOnly = isSelf || protectedUser

  if (!Number.isFinite(parsedUserId)) {
    return <p className="text-v5-base text-muted-foreground">{t('roles.invalidId')}</p>
  }

  if (isRolesError || isUserError || isUserRolesError) {
    return (
      <div className="rounded-lg border border-danger/35 bg-danger-muted px-4 py-3 text-v5-base text-danger-emphasis">
        <p>
          {(rolesError instanceof Error && rolesError.message) ||
            (userError instanceof Error && userError.message) ||
            (userRolesError instanceof Error && userRolesError.message) ||
            t('roles.loadError')}
        </p>
        <button
          type="button"
          onClick={() => {
            void refetchRoles()
            void refetchUser()
            void refetchUserRoles()
          }}
          className="mt-2 underline"
        >
          {t('roles.retry')}
        </button>
      </div>
    )
  }

  if (isRolesPending || isUserPending || isUserRolesPending || !user || !userRoles) {
    return <p className="text-v5-base text-muted-foreground">{t('roles.loading')}</p>
  }

  return (
    <UserRoleEditor
      key={userRoles.roles.map((role) => role.roleCode).join('\0')}
      username={user.username}
      userCode={user.userCode}
      assignableRoles={assignableRoles}
      initialCodes={userRoles.roles.map((role) => role.roleCode).filter((code) => !isSuperAdminRole(code))}
      readOnly={readOnly}
      restrictionHint={
        isSelf ? t('roles.messages.restrictedSelf') : protectedUser ? t('roles.messages.restrictedProtected') : null
      }
      canSave={canSave}
      parsedUserId={parsedUserId}
      queryClient={queryClient}
      onClose={close}
      embedded={onClose != null}
    />
  )
}

function UserRoleEditor({
  username,
  userCode,
  assignableRoles,
  initialCodes,
  readOnly,
  restrictionHint,
  canSave,
  parsedUserId,
  queryClient,
  onClose,
  embedded,
}: {
  username: string
  userCode: string
  assignableRoles: RoleDto[]
  initialCodes: string[]
  readOnly: boolean
  restrictionHint: string | null
  canSave: boolean
  parsedUserId: number
  queryClient: ReturnType<typeof useQueryClient>
  onClose: () => void
  embedded: boolean
}) {
  const { t } = useTranslation('users')
  const [selectedCodes, setSelectedCodes] = useState(() => new Set(initialCodes))
  const [localError, setLocalError] = useState<string | null>(null)

  const saveMutation = useMutation({
    mutationFn: () =>
      rbacApi.replaceUserRoles(parsedUserId, {
        roleCodes: [...selectedCodes],
      }),
    onSuccess: () => {
      toast.success(t('roles.messages.saved'))
      void queryClient.invalidateQueries({ queryKey: ['users', parsedUserId, 'roles'] })
      void queryClient.invalidateQueries({ queryKey: ['users'] })
      void queryClient.invalidateQueries({ queryKey: ['users', parsedUserId] })
      if (embedded) onClose()
    },
  })

  // V5 复审 N1：勾选与初始角色不同即视为未保存。
  const initial = new Set(initialCodes)
  const rolesDirty =
    selectedCodes.size !== initial.size || [...selectedCodes].some((code) => !initial.has(code))
  useReportFormDialogDirty(embedded && !saveMutation.isSuccess && rolesDirty)

  function toggleCode(code: string) {
    if (readOnly || isSuperAdminRole(code)) return
    setLocalError(null)
    setSelectedCodes((prev) => {
      const next = new Set(prev)
      if (next.has(code)) next.delete(code)
      else next.add(code)
      return next
    })
  }

  function toggleAll(checked: boolean) {
    if (readOnly) return
    setLocalError(null)
    setSelectedCodes(() => {
      if (!checked) return new Set()
      return new Set(assignableRoles.map((role) => role.roleCode))
    })
  }

  function handleSave() {
    if (selectedCodes.size === 0) {
      setLocalError(t('roles.atLeastOne'))
      return
    }
    saveMutation.mutate()
  }

  const allSelected =
    assignableRoles.length > 0 && assignableRoles.every((role) => selectedCodes.has(role.roleCode))

  return (
    <section className="admin-content-form">
      {embedded ? null : (
        <AdminPageHeader
          title={t('roles.title')}
          description={t('roles.description', { username, userCode })}
          action={
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border px-3 py-2 text-v5-base text-foreground hover:bg-card-muted"
            >
              {t('roles.back')}
            </button>
          }
        />
      )}

      {restrictionHint ? (
        <div className="mb-4 rounded-lg border border-warning/35 bg-warning-muted px-4 py-3 text-v5-base text-warning-emphasis">
          {restrictionHint}
        </div>
      ) : null}
      <p className="mb-4 text-v5-base text-admin-muted">{t('roles.cannotAssignSuperAdmin')}</p>

      <div>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          {embedded ? (
            <p className="text-v5-base text-admin-muted">
              {username ? t('roles.description', { username, userCode }) : t('roles.descriptionFallback')}
            </p>
          ) : (
            <div>
              <h2 className="text-v5-section font-semibold text-admin">{t('roles.title')}</h2>
              <p className="mt-1 text-v5-base text-admin-muted">{t('roles.descriptionFallback')}</p>
            </div>
          )}
          {!readOnly && assignableRoles.length > 0 ? (
            <button
              type="button"
              onClick={() => toggleAll(!allSelected)}
              className="text-v5-base text-admin underline-offset-2 hover:underline"
            >
              {allSelected ? t('roles.clearAll') : t('roles.selectAll')}
            </button>
          ) : null}
        </div>

        {assignableRoles.length === 0 ? (
          <p className="text-v5-base text-admin-muted">{t('roles.emptyRoles')}</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {assignableRoles.map((role) => (
              <label
                key={role.id}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 transition',
                  selectedCodes.has(role.roleCode)
                    ? 'border-[rgb(var(--primary))] bg-admin-surface-muted'
                    : 'border-admin bg-admin-surface hover:bg-admin-surface-muted',
                  readOnly && 'cursor-not-allowed opacity-60',
                )}
              >
                <input
                  type="checkbox"
                  className="admin-v4-checkbox mt-1"
                  checked={selectedCodes.has(role.roleCode)}
                  disabled={readOnly}
                  onChange={() => toggleCode(role.roleCode)}
                />
                <span>
                  <span className="block text-v5-base font-medium text-admin">{role.roleName}</span>
                  <span className="mt-0.5 block text-v5-sm text-admin-muted">{role.roleCode}</span>
                </span>
              </label>
            ))}
          </div>
        )}
        {localError ? <p className="mt-3 text-v5-sm text-danger-emphasis">{localError}</p> : null}
      </div>

      <div className={v5FormActionsClass}>
        <button type="button" onClick={onClose} className={v5SecondaryButtonClass}>
          {t('roles.cancel')}
        </button>
        {canSave && !readOnly ? (
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={handleSave}
            className={v5PrimaryButtonClass}
          >
            {saveMutation.isPending ? <Spinner /> : null}
            {saveMutation.isPending ? t('roles.saving') : t('roles.save')}
          </button>
        ) : null}
      </div>
    </section>
  )
}
