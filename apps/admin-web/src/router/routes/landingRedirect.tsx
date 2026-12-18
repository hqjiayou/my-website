import { Navigate } from 'react-router-dom'

import { hasPermission, usePermissions, useRoles } from '@/router/permission'
import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'
import { PERMISSION_CODES } from '@/types/rbac'

import { ROUTES } from '../config/routePaths'

/**
 * V6 值班台：登录落点按偏好（inbox＝需要你处置队列 / agents＝旧列表落点）。
 * #299 批三 C：偏好落点無權限時落有權限的既有首頁，不把人送進 403/多源報錯頁。
 */
export function LandingRedirect() {
  const landing = useAdminPreferencesStore((state) => state.preferences.landing)
  const permissions = usePermissions()
  const roles = useRoles()
  const can = (code: string) => hasPermission(permissions, code, roles)

  const preferred = can(PERMISSION_CODES.agentList)
    ? landing === 'agents'
      ? ROUTES.apps.sites
      : ROUTES.inbox
    : null
  if (preferred) return <Navigate to={preferred} replace />

  const fallbacks: Array<[string, string]> = [
    [PERMISSION_CODES.agentList, ROUTES.apps.sites],
    [PERMISSION_CODES.aiModelRead, ROUTES.ai.settings],
    [PERMISSION_CODES.aiConversationList, ROUTES.ai.conversations],
    [PERMISSION_CODES.aiKbList, ROUTES.ai.knowledgeBases],
    [PERMISSION_CODES.aiPromptRead, ROUTES.ai.promptTemplates],
    [PERMISSION_CODES.mediaList, ROUTES.operation.files],
    [PERMISSION_CODES.userList, ROUTES.system.users],
    [PERMISSION_CODES.roleList, ROUTES.system.roles],
    [PERMISSION_CODES.menuList, ROUTES.system.menus],
  ]
  const target = fallbacks.find(([code]) => can(code))?.[1] ?? ROUTES.forbidden
  return <Navigate to={target} replace />
}
