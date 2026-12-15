import { create } from 'zustand'

import { authApi } from '@/api/authApi'
import type { AgentAuthMe, AgentAuthUser } from '@/types/api'
import { refreshAccessToken } from '@/utils/http/axios'
import { clearAccessToken, getAccessToken, setAccessToken, subscribeAccessToken } from '@/utils/token'

export type AuthStatus = 'idle' | 'loading' | 'authenticated' | 'unauthenticated'

type SessionSite = NonNullable<AgentAuthMe['site']>

interface AuthState {
  accessToken: string | null
  user: AgentAuthUser | null
  site: SessionSite | null
  status: AuthStatus
  /** 远端退出登录失败时的一次性提示；本地态已清除，不表示服务器已成功注销 */
  logoutNotice: string | null
  bootstrap: () => Promise<void>
  establishSession: (accessToken: string) => Promise<boolean>
  clearAuth: () => void
  logout: () => Promise<void>
}

const REMOTE_LOGOUT_NOTICE = '远端退出登录可能失败，本地登录状态已清除'

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: null,
  user: null,
  site: null,
  status: 'idle',
  logoutNotice: null,

  bootstrap: async () => {
    const status = get().status
    if (status === 'loading' || status === 'authenticated') return
    set({ status: 'loading' })
    try {
      const token = await refreshAccessToken()
      const me = await authApi.me()
      set({ accessToken: token, user: me.user, site: me.site ?? null, status: 'authenticated', logoutNotice: null })
    } catch {
      get().clearAuth()
    }
  },

  establishSession: async (accessToken) => {
    setAccessToken(accessToken)
    set({ accessToken, status: 'loading' })
    try {
      const me = await authApi.me()
      set({ user: me.user, site: me.site ?? null, status: 'authenticated', logoutNotice: null })
      return true
    } catch {
      get().clearAuth()
      return false
    }
  },

  clearAuth: () => {
    clearAccessToken()
    set({ accessToken: null, user: null, site: null, status: 'unauthenticated', logoutNotice: null })
  },

  logout: async () => {
    let remoteFailed = false
    try {
      await authApi.logout()
    } catch {
      // 远端撤销失败仍清本地态；由 logoutNotice 诚实告知，不虚报服务器已注销
      remoteFailed = true
    } finally {
      get().clearAuth()
      if (remoteFailed) {
        set({ logoutNotice: REMOTE_LOGOUT_NOTICE })
      }
    }
  },
}))

subscribeAccessToken((token) => {
  useAuthStore.setState({ accessToken: token ?? getAccessToken() })
})

export function selectIsAuthenticated(state: AuthState) {
  return state.status === 'authenticated'
}
