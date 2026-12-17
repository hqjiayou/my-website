import { useTranslation } from 'react-i18next'
import { useOutletContext } from 'react-router-dom'

import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import { AgentAiChainPresetSection } from '../agentAiChainPresetSection'
import type { AgentWorkspaceOutletContext } from '../agentWorkspaceLayout'
import { AgentConfigSectionShell } from './AgentConfigSectionShell'

/** 配置 · 模型链：成员数已在 CLI / KEY 分段上，标题行不再重复摘要。 */
export function AgentConfigModelsPage({ variant = 'default' }: { variant?: 'default' | 'studio' }) {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const allowed = useHasPermission(PERMISSION_CODES.aiModelRead)

  if (!allowed) {
    return <p className="text-v5-base text-admin-muted">{t('aiWorkspace.noPermission')}</p>
  }

  return (
    <AgentConfigSectionShell
      variant={variant}
      title={t('aiWorkspace.chainPreset.title')}
      description={t('aiWorkspace.chainPreset.orderHint')}
    >
      <AgentAiChainPresetSection key={site.id} agentId={site.id} />
    </AgentConfigSectionShell>
  )
}
