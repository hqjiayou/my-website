import { isApiError } from '@/utils/http/apiError'

/**
 * Publish / 设为线上的 409 有两种含义（BE-3b / BE-3c）：
 * - 旧语义：与 live 一致（Publish 无变更）/ 目标已是 live（设为线上）——响应 `data` 为空；
 * - 新语义：调用方的 `expectedLiveRevisionNo` 已过期（别处已发布或切换）——`data.currentLiveRevisionNo` 给出当前值。
 *
 * 返回当前 live 修订号（0＝从未发布）表示「前置条件过期」；其余情况（非 409、旧语义 409）返回 null。
 */
export function readStaleLiveRevision(error: unknown): number | null {
  if (!isApiError(error) || error.status !== 409) return null
  const data = error.data
  if (data == null || typeof data !== 'object') return null
  const value = (data as { currentLiveRevisionNo?: unknown }).currentLiveRevisionNo
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

/** Restore 的工作副本前置条件过期（别处已保存改动）：返回当前 hash；其余情况返回 null。 */
export function readStaleWorkingCopy(error: unknown): string | null {
  if (!isApiError(error) || error.status !== 409) return null
  const data = error.data
  if (data == null || typeof data !== 'object') return null
  const value = (data as { currentWorkingCopyHash?: unknown }).currentWorkingCopyHash
  return typeof value === 'string' && value.length > 0 ? value : null
}

/** 把「live 修订号（null＝从未发布）」转成前置条件取值；未加载到时返回 undefined——调用方必须据此禁用/拒绝发布，不得省略前置条件盲发（后端已有 live 时 null 同样 409）。 */
export function toExpectedLiveRevisionNo(liveRevisionNo: number | null | undefined, loaded: boolean): number | undefined {
  if (!loaded) return undefined
  return liveRevisionNo ?? 0
}
