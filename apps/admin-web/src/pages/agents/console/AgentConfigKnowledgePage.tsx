import { ExternalLink } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useOutletContext } from 'react-router-dom'

import { adminSecondaryButtonClass } from '@/components/admin/controls'
import { ROUTES } from '@/router/config/routePaths'
import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import type { AgentWorkspaceOutletContext } from '../agentWorkspaceLayout'
import { AgentConfigSectionShell } from './AgentConfigSectionShell'
import { AgentKnowledgeSubscriptions } from './AgentKnowledgeSubscriptions'

/**
 * Agent 配置 · 知识：只做关联/解绑。文档与嵌入在平台知识空间页维护。
 */
export function AgentConfigKnowledgePage({ variant = 'default' }: { variant?: 'default' | 'studio' }) {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const allowed = useHasPermission(PERMISSION_CODES.aiKbList)

  if (!allowed) {
    return <p className="text-v5-base text-admin-muted">{t('aiWorkspace.noPermission')}</p>
  }

  return (
    <AgentConfigSectionShell
      variant={variant}
      title={t('workspace.configNav.knowledge')}
      summary={t('workspace.configKnowledge.subscriptionsHint')}
      action={
        <Link to={ROUTES.ai.knowledgeBases} className={adminSecondaryButtonClass}>
          <ExternalLink className="h-4 w-4" aria-hidden />
          {t('workspace.configKnowledge.openPlatform')}
        </Link>
      }
    >
      <AgentKnowledgeSubscriptions key={site.id} agentId={site.id} />
    </AgentConfigSectionShell>
  )
}
