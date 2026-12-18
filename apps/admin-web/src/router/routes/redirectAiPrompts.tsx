import { Navigate, useLocation } from 'react-router-dom'

import { ROUTES } from '../config/routePaths'

/** 旧 /ai/prompts → Prompt 单入口的 Agent Prompt 分頁；保留原 query/hash。 */
export function RedirectAiPrompts() {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  params.set('tab', 'agent-prompt')
  return <Navigate to={`${ROUTES.ai.promptTemplates}?${params.toString()}${hash}`} replace />
}
