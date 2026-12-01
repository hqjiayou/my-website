import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

import { clearAllUnsavedDirtyKeys } from '@/hooks/unsavedDirtyStore'
import { useAuthStore } from '@/stores/authStore'
import { setSessionExpiredHandler } from '@/utils/http/axios'
import {
  clearAppQueryClientOnIdentityEnd,
  shouldClearQueryOnAuthExit,
} from '@/utils/http/queryClient'

import { ROUTES } from './config/routePaths'
import { AppRoutes } from './routes/appRoutes'

/** 将 HTTP 401 会话过期与路由登出打通；身份终止时清空 React Query 缓存。 */
function SessionBridge() {
  const navigate = useNavigate()
  const clearAuth = useAuthStore((state) => state.clearAuth)

  useEffect(() => {
    setSessionExpiredHandler(() => {
      // 先清草稿再 navigate，避免未保存守卫永久挡住强制退出。
      clearAllUnsavedDirtyKeys()
      clearAuth()
      navigate(ROUTES.login, { replace: true })
    })
    return () => setSessionExpiredHandler(null)
  }, [clearAuth, navigate])

  useEffect(() => {
    let previousStatus = useAuthStore.getState().status
    return useAuthStore.subscribe((state) => {
      const previous = previousStatus
      previousStatus = state.status
      if (!shouldClearQueryOnAuthExit(previous, state.status)) return
      clearAppQueryClientOnIdentityEnd()
    })
  }, [])

  return null
}

/** 应用路由入口（仅挂载；路径/权限从子路径按需 import，勿 barrel re-export）。 */
export function AppRouter() {
  return (
    <>
      <SessionBridge />
      <AppRoutes />
    </>
  )
}
