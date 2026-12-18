/**
 * V6 意圖白名單執行器：與頁面走相同 API 與確認規則，不開後門。
 * preview 拉現值組 diff；execute 回傳 undo（可逆動作）供 toast 撤銷。
 */
import { agentApi, aiApi } from '@/api'
import { ROUTES } from '@/router/config/routePaths'

import type { ParsedIntent } from './intentParser'

/** 不可逆判定不依赖 preview 請求：preview 未回來也不許繞確認框（審查 H1）。 */
export function isIrreversibleIntent(intent: ParsedIntent): boolean {
  return (
    intent.kind === 'publish' ||
    intent.kind === 'reembed' ||
    (intent.kind === 'lesson' && intent.action === 'reject')
  )
}

export interface IntentPreview {
  /** diff 主行（mono） */
  line: string
  /** 影響說明 */
  impact: string
  irreversible: boolean
}

export interface IntentOutcome {
  summary: string
  undo?: () => Promise<void>
  navigateTo?: string
}

type T = (key: string, opts?: Record<string, unknown>) => string

export async function previewIntent(intent: ParsedIntent, t: T): Promise<IntentPreview> {
  switch (intent.kind) {
    case 'temperature': {
      const cfg = await aiApi.getAgentPromptConfig(intent.agent.id)
      return {
        line: `${intent.agent.agentName} · temperature ${cfg.temperature ?? '—'} → ${intent.value}`,
        impact: t('commandMenu.intent.impactDraft'),
        irreversible: false,
      }
    }
    case 'agent-status':
      return {
        line: `${intent.agent.agentName} · ${intent.agent.status} → ${intent.status}`,
        impact: t(
          intent.status === 'DISABLED'
            ? 'commandMenu.intent.impactPause'
            : 'commandMenu.intent.impactResume',
        ),
        irreversible: false,
      }
    case 'publish':
      return {
        line: `${intent.agent.agentName} · publish`,
        impact: t('commandMenu.intent.impactPublish'),
        irreversible: true,
      }
    case 'lesson':
      return {
        line: `${intent.action} · ${intent.lesson.title}`,
        impact: t(
          intent.action === 'approve'
            ? 'commandMenu.intent.impactApprove'
            : 'commandMenu.intent.impactReject',
        ),
        irreversible: intent.action === 'reject',
      }
    case 'failed-runs':
      return {
        line: intent.agent
          ? `${intent.agent.agentName} · runs`
          : t('commandMenu.intent.failedRunsAll'),
        impact: t('commandMenu.intent.impactNavigate'),
        irreversible: false,
      }
    case 'reembed':
      return {
        line: 'knowledge · reembed',
        impact: t('commandMenu.intent.impactReembed'),
        irreversible: true,
      }
    case 'chain-preset': {
      const chain = await aiApi.getAgentChain(intent.agent.id)
      const current = intent.mode === 'KEY' ? chain.keyEntryIds : chain.cliEntryIds
      return {
        line: `${intent.agent.agentName} · ${intent.mode} chain [${current.join(', ')}] → ${intent.preset.name} [${intent.preset.entryIds.join(', ')}]`,
        impact: t('commandMenu.intent.impactDraft'),
        irreversible: false,
      }
    }
  }
}

export async function executeIntent(intent: ParsedIntent, t: T): Promise<IntentOutcome> {
  switch (intent.kind) {
    case 'temperature': {
      const cfg = await aiApi.getAgentPromptConfig(intent.agent.id)
      const old = cfg.temperature
      await aiApi.updateAgentPromptConfig(intent.agent.id, {
        systemPrompt: cfg.systemPrompt,
        temperature: intent.value,
        defaultSkillIds: cfg.defaultSkillIds,
      })
      return {
        summary: `${intent.agent.agentName} temperature ${old ?? '—'}→${intent.value}`,
        undo: async () => {
          await aiApi.updateAgentPromptConfig(intent.agent.id, {
            systemPrompt: cfg.systemPrompt,
            temperature: old,
            defaultSkillIds: cfg.defaultSkillIds,
          })
        },
      }
    }
    case 'agent-status': {
      const updated = await agentApi.updateAgentStatus(intent.agent.id, {
        status: intent.status,
        version: intent.agent.version,
      })
      const back = intent.status === 'DISABLED' ? 'ACTIVE' : 'DISABLED'
      return {
        summary: `${intent.agent.agentName} ${intent.agent.status}→${intent.status}`,
        undo: async () => {
          await agentApi.updateAgentStatus(intent.agent.id, {
            status: back,
            version: updated.version,
          })
        },
      }
    }
    case 'publish': {
      const res = await aiApi.publishAgentRevision(intent.agent.id, {})
      return {
        summary: `${intent.agent.agentName} publish r${(res as { revisionNo?: number }).revisionNo ?? ''}`,
      }
    }
    case 'lesson': {
      if (intent.action === 'approve') {
        await aiApi.approveExperienceLesson(intent.lesson.id, {})
        return {
          summary: `approve · ${intent.lesson.title}`,
          undo: async () => {
            await aiApi.disableExperienceLesson(intent.lesson.id)
          },
        }
      }
      await aiApi.rejectExperienceLesson(intent.lesson.id)
      return { summary: `reject · ${intent.lesson.title}` }
    }
    case 'failed-runs':
      return {
        summary: t('commandMenu.intent.failedRunsAll'),
        navigateTo: intent.agent ? ROUTES.apps.agentRuns(intent.agent.id) : ROUTES.inbox,
      }
    case 'reembed': {
      await aiApi.reembedKnowledge()
      return { summary: 'knowledge reembed' }
    }
    case 'chain-preset': {
      const chain = await aiApi.getAgentChain(intent.agent.id)
      const oldIds = intent.mode === 'KEY' ? chain.keyEntryIds : chain.cliEntryIds
      await aiApi.loadAgentChainTemplate(intent.agent.id, intent.mode, intent.preset.id)
      return {
        summary: `${intent.agent.agentName} ${intent.mode} chain → ${intent.preset.name}`,
        undo: async () => {
          await aiApi.updateAgentChain(intent.agent.id, intent.mode, oldIds)
        },
      }
    }
  }
}
