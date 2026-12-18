import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'

import { FilterTabs } from '@/components/admin'

import { AiPromptsPage } from './promptsPage'
import { AiPromptTemplatesPage } from './promptTemplatesPage'

type PromptEntryTab = 'templates' | 'agent-prompt'

/**
 * Prompt 单入口（#299 批三 D）：模板资产与逐 Agent 本地副本是两种功能，
 * 统一收在 /ai/prompt-templates 下分頁；旧 /ai/prompts 重定向到
 * ?tab=agent-prompt。模板页本体不改，Agent Prompt 复用原 promptsPage。
 */
export function AiPromptTemplatesEntryPage() {
  const { t } = useTranslation('aiAdmin')
  const [params, setParams] = useSearchParams()
  const tab: PromptEntryTab = params.get('tab') === 'agent-prompt' ? 'agent-prompt' : 'templates'

  const selectTab = (key: string) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (key === 'agent-prompt') next.set('tab', key)
        else next.delete('tab')
        return next
      },
      { replace: true },
    )
  }

  return (
    <div className="space-y-4">
      <FilterTabs
        tabs={[
          { key: 'templates', label: t('promptTemplates.title') },
          { key: 'agent-prompt', label: t('prompts.title') },
        ]}
        activeKey={tab}
        onChange={selectTab}
      />
      {tab === 'agent-prompt' ? <AiPromptsPage /> : <AiPromptTemplatesPage />}
    </div>
  )
}
