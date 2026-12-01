import { QueryClient } from '@tanstack/react-query'

import { handleApiError } from './handleApiError'
import { clearQueryClientOnIdentityEnd } from './querySessionIsolation'

export {
  shouldClearQueryOnAuthExit,
  type AuthStatusForQueryIsolation,
} from './querySessionIsolation'

let appQueryClient: QueryClient | null = null

export function createAppQueryClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
      },
      mutations: {
        onError: (error) => handleApiError(error),
      },
    },
  })
  appQueryClient = client
  return client
}

/**
 * 身份终止（登出 / 会话过期 / me 失败清认证）统一边界：
 * 取消进行中的受保护查询，并清空 Query/Mutation 缓存，
 * 避免同标签页换账号时闪现或写回旧身份数据。
 */
export function clearAppQueryClientOnIdentityEnd() {
  if (!appQueryClient) return
  clearQueryClientOnIdentityEnd(appQueryClient)
}
