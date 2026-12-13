import { MutationCache, QueryClient } from '@tanstack/react-query'

import { handleApiError } from './handleApiError'
import { clearQueryClientOnIdentityEnd } from './querySessionIsolation'

export {
  shouldClearQueryOnAuthExit,
  type AuthStatusForQueryIsolation,
} from './querySessionIsolation'

let appQueryClient: QueryClient | null = null

export function createAppQueryClient() {
  const client = new QueryClient({
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        // 调用方已自管 toast（如 Publish 409 诚实文案）时跳过全局提示，避免双弹。
        if (mutation.options.meta?.skipGlobalErrorToast === true) return
        handleApiError(error)
      },
    }),
    defaultOptions: {
      queries: {
        retry: 1,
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
