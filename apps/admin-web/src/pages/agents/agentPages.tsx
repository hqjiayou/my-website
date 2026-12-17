import type { ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { useOutletContext } from 'react-router-dom'

import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import { AgentAiPromptPanel } from './agentAiPromptPanel'
import { AgentAiConversationsPanel } from './agentAiConversationsPanel'
import { AgentAiKnowledgePanel } from '@/components/ai/agentAiKnowledgePanel'
import { AgentAiRuntimePanel } from './agentAiRuntimePanel'
import type { AgentWorkspaceOutletContext } from './agentWorkspaceLayout'

/**
 * Agent 一级页：原 AgentAiPage 的五个子页签提升为工作台一级路由后的挂载壳。
 * 不再重复侧栏标题；内容贴齐工作台右栏，不套居中限宽。
 */
function agentPanelPage(permission: string, Panel: ComponentType<{ agentId: number }>) {
  return function AgentPanelPage() {
    const { t } = useTranslation('sites')
    const { site } = useOutletContext<AgentWorkspaceOutletContext>()
    const allowed = useHasPermission(permission)

    return (
      <section className="w-full">
        {allowed ? (
          <article className="rounded-xl border border-admin bg-admin-surface p-4 sm:p-5">
            {/* key：切换 Agent 时整体重挂载，面板内的草稿 / 预览 runtime / 调试状态不跨 Agent 泄漏。 */}
            <Panel key={site.id} agentId={site.id} />
          </article>
        ) : (
          <p className="rounded-xl border border-admin bg-admin-surface px-4 py-6 text-v5-base text-admin-muted">
            {t('aiWorkspace.noPermission')}
          </p>
        )}
      </section>
    )
  }
}

// HOC 产物不直接导出（react-refresh 只认导出的组件函数），由下方具名组件包一层。
const PromptPanelPage = agentPanelPage(PERMISSION_CODES.aiPromptRead, AgentAiPromptPanel)
const KnowledgePanelPage = agentPanelPage(PERMISSION_CODES.aiKbList, AgentAiKnowledgePanel)
const RuntimePanelPage = agentPanelPage(PERMISSION_CODES.aiPromptRead, AgentAiRuntimePanel)

export function AgentPromptPage() {
  return <PromptPanelPage />
}

export function AgentKnowledgePage() {
  return <KnowledgePanelPage />
}

/** Runs：studio run-card 密度；平台 `/ai/conversations` 仍用 panel 默认列表。 */
export function AgentConversationsPage() {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const allowed = useHasPermission(PERMISSION_CODES.aiConversationList)

  return (
    <section className="flex h-full min-h-0 flex-1 flex-col">
      {allowed ? (
        <article className="flex h-full min-h-0 flex-1 flex-col">
          <AgentAiConversationsPanel key={site.id} agentId={site.id} variant="studio" />
        </article>
      ) : (
        <p className="rounded-xl border border-admin bg-admin-surface px-4 py-6 text-v5-base text-admin-muted">
          {t('aiWorkspace.noPermission')}
        </p>
      )}
    </section>
  )
}

export function AgentRuntimePage() {
  return <RuntimePanelPage />
}
