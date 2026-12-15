/** 网关 origin。留空则请求落在当前来源的 /api，由 Vite 代理到网关。 */
export function apiUrl(path: string): string {
  const base = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/$/, '')
  return `${base}${path}`
}

const AGENT_ID_PATTERN = /^[1-9]\d*$/

export type PortalAgentId = { ok: true; agentId: string } | { ok: false; message: string }

/** AI 路径用的数字站点 ID。登录用的 agentCode 不在这里。 */
export function readPortalAgentId(): PortalAgentId {
  const raw = import.meta.env.VITE_PORTAL_AGENT_ID?.trim() ?? ''
  if (!AGENT_ID_PATTERN.test(raw)) {
    return {
      ok: false,
      message: '未设置有效的 VITE_PORTAL_AGENT_ID。它必须是正整数站点 ID，用于 /api/agent/{agentId}/ai/**。',
    }
  }
  return { ok: true, agentId: raw }
}

/** 优先使用会话 agentId（转成字符串），没有时后备 readPortalAgentId。 */
export function resolvePortalAgentId(sessionAgentId: number | null | undefined): PortalAgentId {
  if (sessionAgentId != null && Number.isSafeInteger(sessionAgentId) && AGENT_ID_PATTERN.test(String(sessionAgentId))) {
    return { ok: true, agentId: String(sessionAgentId) }
  }
  const fromEnv = readPortalAgentId()
  if (fromEnv.ok) return fromEnv
  return {
    ok: false,
    message:
      '未获取站点信息。请重新登录以获取当前站点，或设置正整数环境变量 VITE_PORTAL_AGENT_ID 作为后备，用于 /api/agent/{agentId}/ai/**。',
  }
}

/** 只读 JWT payload 的 agent_id，不验签。访问控制以服务器端为准。 */
export function readAccessTokenAgentId(token: string | null): string | null {
  if (!token) return null
  const part = token.split('.')[1]
  if (!part) return null
  try {
    const json = JSON.parse(decodeBase64Url(part)) as { agent_id?: unknown }
    const value = json.agent_id
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value)
    if (typeof value === 'string' && AGENT_ID_PATTERN.test(value)) return value
    return null
  } catch {
    return null
  }
}

function decodeBase64Url(value: string): string {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const pad = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4))
  return atob(base64 + pad)
}
