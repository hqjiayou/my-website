import { Navigate, useParams } from 'react-router-dom'

import { ROUTES } from '@/router/config/routePaths'

function useAgentIdParam() {
  const { agentId } = useParams()
  return agentId ?? ''
}

/** 舊 /overview、/ai 重定向到 Build。 */
export function RedirectToAgent() {
  const agentId = useAgentIdParam()
  return <Navigate to={ROUTES.apps.agent(agentId)} replace />
}

/** 舊 /debug、/preview 深鏈 → Playground 寬面頁籤（G3-A，不再常駐右欄）。 */
export function RedirectToAgentPlayground() {
  const agentId = useAgentIdParam()
  return <Navigate to={`${ROUTES.apps.agent(agentId)}?view=playground`} replace />
}

/** 旧路径兼容：一律用绝对 ROUTES，避免相对 Navigate 解析漂移。 */
export function RedirectToAgentSettings() {
  const agentId = useAgentIdParam()
  return <Navigate to={ROUTES.apps.agentSettings(agentId)} replace />
}

export function RedirectToAgentConfigPrompt() {
  const agentId = useAgentIdParam()
  return <Navigate to={ROUTES.apps.agentConfigPrompt(agentId)} replace />
}

export function RedirectToAgentConfigKnowledge() {
  const agentId = useAgentIdParam()
  return <Navigate to={ROUTES.apps.agentConfigKnowledge(agentId)} replace />
}

export function RedirectToAgentConfigTools() {
  const agentId = useAgentIdParam()
  return <Navigate to={ROUTES.apps.agentConfigTools(agentId)} replace />
}

export function RedirectToAgentRuns() {
  const agentId = useAgentIdParam()
  return <Navigate to={ROUTES.apps.agentRuns(agentId)} replace />
}
