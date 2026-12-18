/**
 * V6 意圖白名單執行器：與頁面走相同 API 與確認規則，不開後門。
 * preview 拉現值組 diff；execute 回傳 undo（可逆動作）供 toast 撤銷。
 */
import { agentApi, aiApi } from '@/api'
import { readStaleLiveRevision, toExpectedLiveRevisionNo } from '@/pages/agents/revisionConflict'
import { ROUTES } from '@/router/config/routePaths'
import { isApiError } from '@/utils/http/apiError'

import type { ParsedIntent } from './intentParser'

/** 不可逆判定不依赖 preview 請求：preview 未回來也不許繞確認框（審查 H1）。 */
export function isIrreversibleIntent(intent: ParsedIntent): boolean {
  return (
    intent.kind === 'publish' ||
    intent.kind === 'reembed' ||
    (intent.kind === 'lesson' && intent.action === 'reject')
  )
}

/** 執行前必須經確認框的意圖（#298 UoW-3）：不可逆動作 + 經驗批准。
 *  Enter 只開預覽/確認，確認需顯式點擊，不得 Enter 直執行。 */
export function requiresIntentConfirmation(intent: ParsedIntent): boolean {
  return isIrreversibleIntent(intent) || intent.kind === 'lesson'
}

export interface IntentPreview {
  /** diff 主行（mono） */
  line: string
  /** 影響說明 */
  impact: string
  irreversible: boolean
  /** publish 專用：預覽時看到的 live 修訂號，執行時作前置條件（Issue #297 UoW-2）。 */
  expectedLiveRevisionNo?: number
}

export interface ExecuteIntentOptions {
  /** publish 專用：確認框打開時凍結的 live 前置條件；必傳，缺省直接拒絕（不重讀、不盲發）。 */
  expectedLiveRevisionNo?: number
  /** publish 專用：呼叫方已知有未保存修改時攔截（發布的是已保存工作副本）。 */
  dirty?: boolean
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
    case 'publish': {
      // 預覽即綁定 live 前置條件並明示發布對象是「已保存」工作副本（Issue #297 UoW-2）：
      // 未保存修改不包含在內；與 live 無差異時預覽直接說無可發布，不造假 diff。
      const snapshot = await aiApi.getWorkingCopySnapshot(intent.agent.id)
      const expectedLiveRevisionNo = toExpectedLiveRevisionNo(snapshot.liveRevisionNo, true)
      return {
        line:
          snapshot.liveRevisionNo == null
            ? t('commandMenu.intent.publishPreviewNever', { name: intent.agent.agentName })
            : t('commandMenu.intent.publishPreviewLive', {
                name: intent.agent.agentName,
                revisionNo: snapshot.liveRevisionNo,
              }),
        impact: snapshot.unpublishedChanges
          ? t('commandMenu.intent.impactPublish')
          : t('commandMenu.intent.publishNoChange'),
        irreversible: true,
        expectedLiveRevisionNo,
      }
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

export async function executeIntent(
  intent: ParsedIntent,
  t: T,
  options?: ExecuteIntentOptions,
): Promise<IntentOutcome> {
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
        // Undo 只回溫度一欄：重讀現值合併其餘欄，期間別處改的 prompt/技能集不被整表回寫覆蓋。
        undo: async () => {
          const current = await aiApi.getAgentPromptConfig(intent.agent.id)
          await aiApi.updateAgentPromptConfig(intent.agent.id, {
            systemPrompt: current.systemPrompt,
            temperature: old,
            defaultSkillIds: current.defaultSkillIds,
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
      // 與 Build/Versions 正規入口同一口徑（Issue #297 UoW-2）：帶 expectedLiveRevisionNo，
      // 409 前置過期誠實報錯提示重讀，絕不拿新值盲目重試覆蓋別處剛發布的版本。
      if (options?.dirty) {
        throw new Error(t('commandMenu.intent.publishDirty'))
      }
      // 前置條件必須是確認框打開時所見 live 的凍結值：缺省說明預覽未綁定，拒絕執行，
      // 絕不執行前重讀新值（那會把確認後別處的發布悄悄覆蓋掉）。409 亦不重試（下方）。
      if (options?.expectedLiveRevisionNo === undefined) {
        throw new Error(t('commandMenu.intent.publishPreconditionMissing'))
      }
      const expectedLiveRevisionNo = options.expectedLiveRevisionNo
      try {
        const res = await aiApi.publishAgentRevision(intent.agent.id, { expectedLiveRevisionNo })
        return { summary: `${intent.agent.agentName} publish r${res.revisionNo}` }
      } catch (error) {
        const currentLive = readStaleLiveRevision(error)
        if (currentLive !== null) {
          throw new Error(
            currentLive === 0
              ? t('commandMenu.intent.publishLiveChangedNone')
              : t('commandMenu.intent.publishLiveChanged', { revisionNo: currentLive }),
            { cause: error },
          )
        }
        if (isApiError(error) && error.status === 409) {
          throw new Error(t('commandMenu.intent.publishNoChange'), { cause: error })
        }
        throw error
      }
    }
    case 'lesson': {
      if (intent.action === 'approve') {
        await aiApi.approveExperienceLesson(intent.lesson.id, {})
        // 批准無法真恢復 pending（disable ≠ 待審）：不給假 undo，明示不可撤銷。
        return {
          summary: `approve · ${intent.lesson.title} · ${t('commandMenu.intent.approveIrreversible')}`,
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
        // Undo 只回該模式的鏈（updateAgentChain 按 mode 寫入），另一模式與其餘配置不動。
        undo: async () => {
          await aiApi.updateAgentChain(intent.agent.id, intent.mode, oldIds)
        },
      }
    }
  }
}
