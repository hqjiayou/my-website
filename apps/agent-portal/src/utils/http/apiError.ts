export class ApiError extends Error {
  readonly status?: number
  readonly code?: number | null

  constructor(message: string, options?: { status?: number; code?: number | null }) {
    super(message)
    this.name = 'ApiError'
    this.status = options?.status
    this.code = options?.code
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message || '请求失败'
  if (error instanceof Error && error.message) return error.message
  return '请求失败'
}
