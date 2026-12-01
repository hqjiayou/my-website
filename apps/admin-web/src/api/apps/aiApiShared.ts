/**
 * AI API 共享辅助：query 序列化、unwrap、agent 路径与超时常量。
 */
import type { HttpMessageBody } from '@/types/rbac'
import { ApiError } from '@/utils/http/apiError'

export const UPLOAD_TIMEOUT_MS = 60_000
export const REEMBED_TIMEOUT_MS = 600_000

export function toQueryString(query: Record<string, string | number | undefined>) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === '') continue
    params.set(key, String(value))
  }
  const serialized = params.toString()
  return serialized ? `?${serialized}` : ''
}

export function unwrapVoid(body: HttpMessageBody<null | void>) {
  if (body.code != null && body.code !== 0) {
    throw new ApiError(body.message || 'Request failed', { code: body.code })
  }
}

export function aiBase(agentId: number) {
  return `/admin/agents/${agentId}/ai`
}
