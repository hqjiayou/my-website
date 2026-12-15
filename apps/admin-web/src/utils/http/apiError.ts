/**
 * 统一 API 错误类型，供 axios 拦截器与 React Query 全局处理复用。
 */
export interface ApiErrorConflict {
  agentId: number
  dimensions: number
}

export class ApiError extends Error {
  readonly status?: number
  readonly code?: number | null
  readonly conflicts?: ApiErrorConflict[]
  /** 错误响应体的 `data`（多数为 null；个别 409 携带结构化上下文，如 `currentLiveRevisionNo`）。 */
  readonly data?: unknown

  constructor(
    message: string,
    options?: { status?: number; code?: number | null; conflicts?: ApiErrorConflict[]; data?: unknown },
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = options?.status
    this.code = options?.code
    this.conflicts = options?.conflicts
    this.data = options?.data ?? undefined
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}
