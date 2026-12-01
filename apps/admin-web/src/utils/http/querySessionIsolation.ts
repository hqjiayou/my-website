import type { QueryClient } from '@tanstack/react-query'

export type AuthStatusForQueryIsolation = 'idle' | 'loading' | 'authenticated' | 'unauthenticated'

/**
 * 取消进行中查询并清空 Query/Mutation 缓存。
 * 供身份终止边界调用；不依赖 authStore。
 */
export function clearQueryClientOnIdentityEnd(client: QueryClient) {
  void client.cancelQueries()
  client.clear()
}

/** 仅在「有会话语义」→ unauthenticated 时清缓存；冷启动 idle→unauthenticated 不触发。 */
export function shouldClearQueryOnAuthExit(
  previous: AuthStatusForQueryIsolation,
  next: AuthStatusForQueryIsolation,
) {
  if (next !== 'unauthenticated' || previous === 'unauthenticated') return false
  return previous === 'authenticated' || previous === 'loading'
}
