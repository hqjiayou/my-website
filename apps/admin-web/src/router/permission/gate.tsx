import type { ReactNode } from 'react'

import { useHasPermission, usePermissions, useRoles } from './hooks'
import { hasPermission } from './utils'

interface PermissionGateProps {
  code: string
  children: ReactNode
}

export function PermissionGate({ code, children }: PermissionGateProps) {
  const allowed = useHasPermission(code)
  if (!allowed) return null
  return children
}

interface CanAccessProps {
  code?: string
  anyOf?: string[]
  allOf?: string[]
  fallback?: ReactNode
  children: ReactNode
}

/** 按钮/区块级权限门控；支持单码、任一、全部（含 super_admin 短路）。 */
export function CanAccess({ code, anyOf, allOf, fallback = null, children }: CanAccessProps) {
  const permissions = usePermissions()
  const roles = useRoles()

  let allowed = true
  if (code) {
    allowed = hasPermission(permissions, code, roles)
  } else if (anyOf?.length) {
    allowed = anyOf.some((item) => hasPermission(permissions, item, roles))
  } else if (allOf?.length) {
    allowed = allOf.every((item) => hasPermission(permissions, item, roles))
  }

  if (!allowed) return fallback
  return children
}
