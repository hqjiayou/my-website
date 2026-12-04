import { Outlet, useLocation } from 'react-router-dom'

import { ForbiddenPage } from '@/pages/forbidden/forbiddenPage'

import { hasAllPermissions, resolveRoutePermissions, usePermissions, useRoles } from '../permission'

/** 路由权限守卫：按路径校验 RBAC（allOf），无权限展示 403 页。 */
export function PermissionGuard() {
  const location = useLocation()
  const permissions = usePermissions()
  const roles = useRoles()

  const required = resolveRoutePermissions(location.pathname)
  if (required && !hasAllPermissions(permissions, required, roles)) {
    return <ForbiddenPage />
  }

  return <Outlet />
}
