import { useAuthStore } from '@/stores/authStore'

import { hasPermission } from './utils'

export function usePermissions() {
  return useAuthStore((state) => state.permissions)
}

export function useRoles() {
  return useAuthStore((state) => state.roles)
}

export function useHasPermission(code: string) {
  const permissions = usePermissions()
  const roles = useRoles()
  return hasPermission(permissions, code, roles)
}
