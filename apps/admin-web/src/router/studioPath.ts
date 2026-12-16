import { matchPath } from 'react-router-dom'

import { ROUTES } from '@/router/config/routePaths'

/** 进入某个 Agent（/agent/:数字id/**）后由 Agent Studio 接管整屏；列表 /agent 与 /agent/create 不算。 */
export function isAgentStudioPath(pathname: string): boolean {
  const match = matchPath({ path: ROUTES.apps.agentDetailPattern, end: false }, pathname)
  return match != null && /^\d+$/.test(match.params.agentId ?? '')
}
