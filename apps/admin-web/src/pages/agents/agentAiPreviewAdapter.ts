import type { ChatModelAdapter } from '@assistant-ui/react'

import { streamPreviewChat } from '@/api/apps/aiApi'
import type { AiPreviewAgentEvent, AiPreviewHistoryMessage, AiPreviewTodoItem } from '@/types/ai'

import { previewStreamEndBoundary } from './agentAiPreviewRunGuards'
import { consumePreviewSse } from './agentAiPreviewSse'

export { previewStreamEndBoundary, shouldClearUiModelEntryOnUnavailable } from './agentAiPreviewRunGuards'

function sessionTimeZone(): string | undefined {
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone?.trim()
    return timezone || undefined
  } catch {
    return undefined
  }
}

export interface PreviewLocation {
  latitude: number
  longitude: number
  accuracyMeters?: number
}

/**
 * 浏览器定位授权：只在调试 Inspector 里用户显式打开定位开关时调用（须由用户手势触发）。
 * 发送链路（adapter.run）从不调用它，也不等待它；失败/超时/拒绝一律返回 undefined。
 */
export function requestPreviewLocation(): Promise<PreviewLocation | undefined> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(undefined)
  }
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(undefined), 12_000)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        window.clearTimeout(timer)
        const { latitude, longitude, accuracy } = position.coords
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          resolve(undefined)
          return
        }
        resolve({
          latitude,
          longitude,
          ...(Number.isFinite(accuracy) && accuracy >= 0 ? { accuracyMeters: accuracy } : {}),
        })
      },
      () => {
        window.clearTimeout(timer)
        resolve(undefined)
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    )
  })
}

function textOf(message: {
  content?: string | ReadonlyArray<{ type?: string; text?: string }>
}): string {
  if (typeof message.content === 'string') return message.content
  if (!Array.isArray(message.content)) return ''
  return message.content
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('')
}

/** assistant-ui 把引用挂在 metadata.custom.quote；发给预览 API 时拼进正文，否则模型看不到。 */
function outboundText(message: {
  content?: string | ReadonlyArray<{ type?: string; text?: string }>
  metadata?: { custom?: Record<string, unknown> }
}): string {
  const body = textOf(message).trim()
  const raw = message.metadata?.custom?.quote
  const quoted =
    raw && typeof raw === 'object' && typeof (raw as { text?: unknown }).text === 'string'
      ? ((raw as { text: string }).text).trim()
      : ''
  if (!quoted) return body
  const block = quoted
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
  return body ? `${block}\n\n${body}` : block
}

/** 单轮请求快照：发送瞬间冻结，整轮 SSE / Trace 只认这份，不随后续下拉切换漂移。 */
export interface PreviewRunSnapshot {
  runId: number
  requestedModel: string
  skills: string[]
  todos: AiPreviewTodoItem[]
  mode: 'CLI' | 'KEY'
  modelEntryId: number | null
  conversationId: number | null
}

export type PreviewRunBoundary = 'running' | 'completed' | 'cancelled' | 'error' | 'interrupted'

export interface PreviewAdapterOptions {
  /** 每轮发送时读取最新选择，避免因选择变化重建 runtime（会丢失线程）。 */
  getSkills: () => string[]
  getTodos: () => AiPreviewTodoItem[]
  getMode: () => 'CLI' | 'KEY'
  getModelEntryId: () => number | null
  getRequestedSpec: () => string
  getConversationId: () => number | null
  /** 本地线程为空时（例如刷新后）用库内消息拼 history；有本地线程时与之合并。 */
  getPersistedHistory: () => AiPreviewHistoryMessage[]
  /**
   * 历史恢复闸门：sessionStorage 续写会话尚未 list 完成前为 false。
   * false 时 adapter 拒绝开跑，避免空 history 抢先发出去。
   */
  getHistoryReady: () => boolean
  /** 定位默认关闭；仅 Inspector 里显式开启后才随请求发送。 */
  getLocationEnabled: () => boolean
  /** 已授权并缓存的坐标；adapter 只读缓存，不触发浏览器定位、不等待。 */
  getCachedLocation: () => PreviewLocation | undefined
  /** 开启新一轮：递增 runId 并记下本轮快照；返回该轮 token。 */
  beginRun: (snapshot: Omit<PreviewRunSnapshot, 'runId'>) => PreviewRunSnapshot
  /** 代际守卫：该 adapter 所属面板仍存活且 runId 仍是当前轮。 */
  isCurrentRun: (runId: number) => boolean
  onAgentEvent: (event: AiPreviewAgentEvent) => void
  /** 运行边界（取消 / 完成 / 中断）；不改 SSE 协议，仅前端态。 */
  onRunBoundary?: (boundary: PreviewRunBoundary, snapshot: PreviewRunSnapshot) => void
}

export function createJavaPreviewAdapter(
  agentId: number,
  options: PreviewAdapterOptions,
): ChatModelAdapter {
  return {
    async *run({ messages, abortSignal }) {
      const last = messages[messages.length - 1]
      const message = last ? outboundText(last).trim() : ''
      if (!message) {
        yield { content: [{ type: 'text' as const, text: '' }] }
        return
      }

      // 历史恢复未完成：拒绝开跑（UI 也会禁用发送；此处是第二道闸）。
      if (!options.getHistoryReady()) {
        yield { content: [{ type: 'text' as const, text: '' }] }
        return
      }

      // AdminAiPreviewChatRequest：history ≤ 20，单条 content ≤ 8000。只带最近一轮窗口，避免长线程 400。
      const liveHistory: AiPreviewHistoryMessage[] = messages
        .slice(0, -1)
        .flatMap((item) => {
          const role: AiPreviewHistoryMessage['role'] | null =
            item.role === 'assistant' ? 'ASSISTANT' : item.role === 'user' ? 'USER' : null
          if (!role) return []
          const content = outboundText(item).trim().slice(0, 8000)
          return content ? [{ role, content }] : []
        })
      // 续写：库内恢复历史 + 本页本地线程合并（契约：history 由前端持有回传）。
      // 新会话：persisted 已清空，只剩 live。
      const history = [...options.getPersistedHistory(), ...liveHistory].slice(-20)

      // 单轮快照：此后下拉切模型 / 勾选 skill 不再改写本轮请求与 Trace 归属。
      const snapshot = options.beginRun({
        requestedModel: options.getRequestedSpec(),
        skills: options.getSkills(),
        todos: options.getTodos(),
        mode: options.getMode(),
        modelEntryId: options.getModelEntryId(),
        conversationId: options.getConversationId(),
      })
      const isCurrent = () => options.isCurrentRun(snapshot.runId)
      const timezone = sessionTimeZone()
      const location = options.getLocationEnabled() ? options.getCachedLocation() : undefined

      options.onRunBoundary?.('running', snapshot)

      let response: Response
      try {
        response = await streamPreviewChat(
          agentId,
          {
            message,
            history: history.length ? history : undefined,
            skills: snapshot.skills,
            todos: snapshot.todos.length ? snapshot.todos : undefined,
            mode: snapshot.mode,
            ...(snapshot.modelEntryId != null ? { modelEntryId: snapshot.modelEntryId } : {}),
            ...(snapshot.conversationId != null ? { conversationId: snapshot.conversationId } : {}),
            ...(timezone ? { timezone } : {}),
            ...(location ?? {}),
          },
          abortSignal,
        )
      } catch (error) {
        if (abortSignal?.aborted) {
          if (isCurrent()) options.onRunBoundary?.('cancelled', snapshot)
        } else if (isCurrent()) {
          options.onRunBoundary?.('error', snapshot)
        }
        throw error
      }

      if (!response.ok || !response.body) {
        let detail = `preview stream failed (${response.status})`
        let errMessage: string | undefined
        try {
          const payload = (await response.json()) as { message?: string; errorCode?: string }
          detail = payload.errorCode ?? payload.message ?? detail
          errMessage = payload.message
        } catch {
          // keep default
        }
        if (isCurrent()) {
          options.onAgentEvent({ type: 'error', errorCode: 'REQUEST_FAILED', message: errMessage ?? detail })
          options.onRunBoundary?.('error', snapshot)
        }
        throw new Error(detail)
      }

      let completed = false
      let errored = false
      try {
        yield* consumePreviewSse(response.body, {
          requestedModel: snapshot.requestedModel,
          abortSignal,
          isCurrent,
          onAgentEvent: (event) => {
            if (!isCurrent()) return
            options.onAgentEvent(event)
            if (event.type === 'error') {
              errored = true
              options.onRunBoundary?.('error', snapshot)
            }
            if (event.type === 'done') {
              completed = true
              options.onRunBoundary?.('completed', snapshot)
            }
          },
        })
        if (isCurrent()) {
          const end = previewStreamEndBoundary({
            aborted: Boolean(abortSignal?.aborted),
            completed,
            errored,
          })
          if (end) options.onRunBoundary?.(end, snapshot)
        }
      } catch (error) {
        if (abortSignal?.aborted) {
          if (isCurrent()) options.onRunBoundary?.('cancelled', snapshot)
        } else if (isCurrent()) {
          options.onRunBoundary?.('error', snapshot)
        }
        throw error
      }
    },
  }
}
