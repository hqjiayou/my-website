import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AgentAuthMe } from '@/types/api'

const { logoutMock, meMock, refreshAccessTokenMock, clearAccessTokenMock, setAccessTokenMock } = vi.hoisted(() => ({
  logoutMock: vi.fn(),
  meMock: vi.fn(),
  refreshAccessTokenMock: vi.fn(),
  clearAccessTokenMock: vi.fn(),
  setAccessTokenMock: vi.fn(),
}))

vi.mock('@/api/authApi', () => ({
  authApi: {
    logout: logoutMock,
    me: meMock,
    login: vi.fn(),
  },
}))

vi.mock('@/utils/http/axios', () => ({
  refreshAccessToken: refreshAccessTokenMock,
}))

vi.mock('@/utils/token', () => ({
  clearAccessToken: clearAccessTokenMock,
  getAccessToken: vi.fn(() => null),
  setAccessToken: setAccessTokenMock,
  subscribeAccessToken: vi.fn(() => () => undefined),
}))

import { useAuthStore } from './authStore'

const sampleUser = {
  userCode: 'u1',
  username: 'alice',
  displayName: 'Alice',
  avatarUrl: null,
  status: 'ACTIVE',
} satisfies AgentAuthMe['user']

const sampleSite = {
  agentId: 9,
  agentCode: 'demo',
  agentName: 'Demo',
} as NonNullable<AgentAuthMe['site']>

function seedAuthenticated() {
  useAuthStore.setState({
    accessToken: 'access-token',
    user: sampleUser,
    site: sampleSite,
    status: 'authenticated',
    logoutNotice: null,
  })
}

describe('useAuthStore.logout', () => {
  beforeEach(() => {
    logoutMock.mockReset()
    meMock.mockReset()
    refreshAccessTokenMock.mockReset()
    clearAccessTokenMock.mockReset()
    setAccessTokenMock.mockReset()
    useAuthStore.setState({
      accessToken: null,
      user: null,
      site: null,
      status: 'idle',
      logoutNotice: null,
    })
  })

  it('clears local auth after successful remote logout', async () => {
    seedAuthenticated()
    logoutMock.mockResolvedValue(undefined)

    await useAuthStore.getState().logout()

    expect(logoutMock).toHaveBeenCalledTimes(1)
    expect(clearAccessTokenMock).toHaveBeenCalledTimes(1)
    const state = useAuthStore.getState()
    expect(state.accessToken).toBeNull()
    expect(state.user).toBeNull()
    expect(state.site).toBeNull()
    expect(state.status).toBe('unauthenticated')
    expect(state.logoutNotice).toBeNull()
  })

  it('still clears local auth when remote logout rejects (network)', async () => {
    seedAuthenticated()
    logoutMock.mockRejectedValue(new Error('Network Error'))

    await useAuthStore.getState().logout()

    expect(clearAccessTokenMock).toHaveBeenCalledTimes(1)
    const state = useAuthStore.getState()
    expect(state.accessToken).toBeNull()
    expect(state.user).toBeNull()
    expect(state.site).toBeNull()
    expect(state.status).toBe('unauthenticated')
    expect(state.logoutNotice).toBe('远端退出登录可能失败，本地登录状态已清除')
  })

  it('still clears local auth when remote logout returns server error', async () => {
    seedAuthenticated()
    logoutMock.mockRejectedValue(Object.assign(new Error('Internal Server Error'), { status: 500 }))

    await expect(useAuthStore.getState().logout()).resolves.toBeUndefined()

    const state = useAuthStore.getState()
    expect(state.status).toBe('unauthenticated')
    expect(state.user).toBeNull()
    expect(state.logoutNotice).toContain('远端退出登录可能失败')
  })

  it('allows re-login after a failed remote logout cleared local state', async () => {
    seedAuthenticated()
    logoutMock.mockRejectedValue(new Error('boom'))
    await useAuthStore.getState().logout()

    setAccessTokenMock.mockClear()
    meMock.mockResolvedValue({ user: sampleUser, site: sampleSite })

    const ok = await useAuthStore.getState().establishSession('new-token')

    expect(ok).toBe(true)
    expect(setAccessTokenMock).toHaveBeenCalledWith('new-token')
    const state = useAuthStore.getState()
    expect(state.status).toBe('authenticated')
    expect(state.user).toEqual(sampleUser)
    expect(state.logoutNotice).toBeNull()
  })
})
