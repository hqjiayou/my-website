import { ApiError } from './apiError'
import type { HttpMessageBody } from '@/types/api'

/** 成功体的 code 省略或为 0。data 为空时视为失败（退出登录除外，由调用方自行判断）。 */
export function unwrapData<T>(body: HttpMessageBody<T>): T {
  if (body.code != null && body.code !== 0) {
    throw new ApiError(body.message || '请求失败', { code: body.code })
  }
  if (body.data == null) {
    throw new ApiError(body.message || '请求失败', { code: body.code })
  }
  return body.data
}
