import { useTranslation } from 'react-i18next'
import { useOutletContext } from 'react-router-dom'

import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import { AgentAiRuntimePanel } from '../agentAiRuntimePanel'
import type { AgentWorkspaceOutletContext } from '../agentWorkspaceLayout'
import { AgentConfigSectionShell } from './AgentConfigSectionShell'

export function AgentConfigToolsPage({ variant = 'default' }: { variant?: 'default' | 'studio' }) {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const allowed = useHasPermission(PERMISSION_CODES.aiPromptRead)

  if (!allowed) {
    return <p className="text-v5-base text-admin-muted">{t('aiWorkspace.noPermission')}</p>
  }

  return (
    <AgentConfigSectionShell
      variant={variant}
      title={t('workspace.configNav.tools')}
      description={t('workspace.configTools.hint')}
    >
      <AgentAiRuntimePanel key={site.id} agentId={site.id} variant={variant} />
    </AgentConfigSectionShell>
  )
}
