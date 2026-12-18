import {
  ActionBarPrimitive,
  AssistantRuntimeProvider,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  useLocalRuntime,
  type TextMessagePartProps,
} from '@assistant-ui/react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUp, Check, Copy, MessageSquare, MessageSquarePlus, Quote, SlidersHorizontal, Square, TriangleAlert, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { useTranslation } from 'react-i18next'

import { aiApi } from '@/api/apps/aiApi'
import { cn } from '@/lib/cn'
import {
  adminGhostButtonClass,
  adminSecondaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import {
  WorkspaceSplitGroup,
  WorkspaceSplitPanel,
  WorkspaceSplitSeparator,
} from '@/components/admin/workspaceSplit'
import { usePanelRef } from 'react-resizable-panels'
import type {
  AiCitation,
  AiMessage,
  AiPreviewAgentEvent,
  AiPreviewHistoryMessage,
  AiPreviewModelEntry,
  AiPreviewTodoItem,
  AiRunUsage,
} from '@/types/ai'

import { isSameModel, modelIdFromSpec } from '@/utils/modelSpec'
import {
  AgentAiDebugInspector,
  type PreviewLocationStatus,
  type RunTrace,
} from './agentAiDebugInspector'
import {
  createJavaPreviewAdapter,
  requestPreviewLocation,
  type PreviewLocation,
  type PreviewRunBoundary,
  type PreviewRunSnapshot,
} from './agentAiPreviewAdapter'
import { shouldClearUiModelEntryOnUnavailable } from './agentAiPreviewRunGuards'
import { PreviewVisualizationPart } from './agentAiPreviewCards'
import { AiRunMetaSummary, AiRunUsageLine } from './agentAiRunMeta'
import { isFailedAssistantTurn, withoutFailedTurns } from './failedTurn'

type PlaygroundView = 'chat' | 'trace'

/** Studio 右栏：Chat 完成后跳到「本轮执行」；由宿主（Runs→试跑）可 kick 一次。 */
export type PlaygroundViewKick = { view: PlaygroundView; nonce: number }


/** 流式中：停止；空闲：发送。cancelRun 经 abortSignal 中止 SSE。历史未恢复完时禁用发送。 */
function PreviewComposerActions({ historyReady }: { historyReady: boolean }) {
  const { t } = useTranslation('sites')
  const aui = useAui()
  const isRunning = useAuiState((state) => state.thread.isRunning)
  if (isRunning) {
    return (
      <button
        type="button"
        aria-label={t('aiWorkspace.preview.stop')}
        title={t('aiWorkspace.preview.stop')}
        className="flex size-[var(--admin-control-height)] shrink-0 items-center justify-center rounded-full border border-v5-border-input bg-transparent text-v5-text transition-colors duration-[120ms] hover:bg-v5-hover"
        onClick={() => aui.thread.cancelRun()}
      >
        <Square className="h-3.5 w-3.5 fill-current" aria-hidden />
      </button>
    )
  }
  return (
    <ComposerPrimitive.Send
      disabled={!historyReady}
      aria-label={t('aiWorkspace.preview.send')}
      title={historyReady ? t('aiWorkspace.preview.send') : t('aiWorkspace.preview.conversation.restoring')}
      className="flex size-[var(--admin-control-height)] shrink-0 items-center justify-center rounded-full bg-v5-primary text-v5-primary-fg transition-opacity duration-[120ms] hover:opacity-92 disabled:opacity-40"
    >
      <ArrowUp className="h-4 w-4" aria-hidden />
    </ComposerPrimitive.Send>
  )
}

function PreviewAssistantLabel() {
  const { t } = useTranslation('sites')
  const requested = useAuiState((state) => {
    if (state.message.role !== 'assistant') return ''
    const value = state.message.metadata?.custom?.requestedModel
    return typeof value === 'string' ? value : ''
  })
  const served = useAuiState((state) => {
    if (state.message.role !== 'assistant') return ''
    const value = state.message.metadata?.custom?.servedModel
    return typeof value === 'string' ? value : ''
  })
  if (!requested && !served) return null
  const requestedLabel = requested ? modelIdFromSpec(requested) : ''
  const servedLabel = served ? modelIdFromSpec(served) : ''
  const fellBack = Boolean(requested && served && !isSameModel(requested, served))
  return (
    <span className="flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 text-v5-sm text-admin-muted">
      {requestedLabel ? (
        <span className="max-w-full truncate">
          {t('aiWorkspace.preview.run.requestedModel')}
          <span className="ml-1 font-mono text-admin">{requestedLabel}</span>
        </span>
      ) : null}
      {servedLabel ? (
        <span className="max-w-full truncate">
          {t('aiWorkspace.preview.run.actualModel')}
          <span className="ml-1 font-mono text-admin">{servedLabel}</span>
        </span>
      ) : null}
      {fellBack ? (
        <span className="text-warning-emphasis">{t('aiWorkspace.preview.run.servedModel', { model: servedLabel })}</span>
      ) : null}
    </span>
  )
}

function PreviewMessageActions({ align }: { align: 'start' | 'end' }) {
  const { t } = useTranslation('sites')
  const aui = useAui()
  const messageId = useAuiState((state) => state.message.id)
  const isCopied = useAuiState((state) => state.message.isCopied)

  return (
    <ActionBarPrimitive.Root
      hideWhenRunning
      className={`mt-1 flex items-center gap-0.5 opacity-80 transition-opacity focus-within:opacity-100 md:opacity-0 md:group-hover:opacity-100 ${
        align === 'end' ? 'justify-end' : 'justify-start'
      }`}
    >
      <ActionBarPrimitive.Copy
        aria-label={t('aiWorkspace.preview.copy')}
        title={isCopied ? t('aiWorkspace.preview.copied') : t('aiWorkspace.preview.copy')}
        className="flex size-[var(--admin-control-height)] items-center justify-center rounded-v5-sm text-v5-secondary transition-colors duration-[120ms] hover:bg-v5-hover hover:text-v5-text"
      >
        {isCopied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
      </ActionBarPrimitive.Copy>
      <button
        type="button"
        aria-label={t('aiWorkspace.preview.quote')}
        title={t('aiWorkspace.preview.quote')}
        className="flex size-[var(--admin-control-height)] items-center justify-center rounded-v5-sm text-v5-secondary transition-colors duration-[120ms] hover:bg-v5-hover hover:text-v5-text"
        onClick={() => {
          const text = aui.message.getCopyText().trim()
          if (!text) return
          aui.composer.setQuote({ text, messageId })
        }}
      >
        <Quote className="h-3.5 w-3.5" aria-hidden />
      </button>
    </ActionBarPrimitive.Root>
  )
}

const EMPTY_CITATIONS: AiCitation[] = []

/** 角标号与会话记录列表（agentAiRunMeta）同口径：优先执行层分配的 cite，缺省用数组序。 */
function citationNumber(citation: AiCitation, index: number): number {
  return citation.cite ?? index + 1
}

/** 检索分数是 0–1 的相似度，收成百分比并夹到 0–100（与 Portal 同口径）。 */
function similarityPercent(score: number): number {
  if (!Number.isFinite(score)) return 0
  return Math.min(100, Math.max(0, Math.round(score * 100)))
}

function CitationSourceCard({
  citation,
  n,
  onClose,
}: {
  citation: AiCitation
  n: number
  onClose: () => void
}) {
  const { t } = useTranslation('sites')
  const location = citation.location
  const locationParts: string[] = []
  if (location?.page != null && location.page > 0) {
    locationParts.push(t('aiWorkspace.preview.citations.page', { page: location.page }))
  }
  if (location?.sheet) locationParts.push(location.sheet)
  if (location?.rowStart != null) {
    locationParts.push(
      t('aiWorkspace.preview.citations.rows', { start: location.rowStart, end: location.rowEnd ?? location.rowStart }),
    )
  }
  return (
    <div className="mt-2 rounded-lg border border-admin bg-admin-surface px-3 py-2 text-v5-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="font-medium text-admin">{t('aiWorkspace.preview.citations.source', { n })}</p>
        <button
          type="button"
          aria-label={t('aiWorkspace.preview.citations.close')}
          className="rounded p-0.5 text-admin-muted transition hover:text-admin"
          onClick={onClose}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <p className="mt-1 break-words text-admin">{citation.title || citation.sourceId}</p>
      {locationParts.length ? <p className="mt-0.5 text-admin-muted">{locationParts.join(' · ')}</p> : null}
      <p className="mt-0.5 text-admin-muted">
        {t('aiWorkspace.preview.citations.score', { percent: similarityPercent(citation.score) })}
      </p>
    </div>
  )
}

/**
 * 文本呈现：与默认 Text 同为 pre-line 纯文本，只把正文里的 [cN] 标记换成角标。
 * citations 由 adapter 在 DONE 后挂到 message metadata.custom——流式期间没有
 * 角标（标记按原文显示），DONE 后一次性补挂，编号由执行层分配、不会重排；
 * 对不上任何引用的标记保持原文，不吞信息。
 */
function PreviewTextPart({ text, status }: TextMessagePartProps) {
  const { t } = useTranslation('sites')
  const citations = useAuiState((state) => {
    if (state.message.role !== 'assistant') return EMPTY_CITATIONS
    const value = state.message.metadata?.custom?.citations
    return Array.isArray(value) ? (value as AiCitation[]) : EMPTY_CITATIONS
  })
  const [openCite, setOpenCite] = useState<number | null>(null)
  const byNumber = new Map(citations.map((citation, index) => [citationNumber(citation, index), citation]))
  const open = openCite != null ? byNumber.get(openCite) : undefined
  const running = status.type === 'running'
  if (running && !text) {
    return <p className="animate-pulse text-v5-base text-admin-muted">{t('aiWorkspace.preview.thinking')}</p>
  }
  return (
    <>
      <p style={{ whiteSpace: 'pre-line' }}>
        {text.split(/(\[c\d+\])/g).map((segment, index) => {
          const matched = /^\[c(\d+)\]$/.exec(segment)
          const n = matched ? Number(matched[1]) : null
          const citation = n != null ? byNumber.get(n) : undefined
          if (n == null || !citation) return <span key={index}>{segment}</span>
          return (
            <button
              key={index}
              type="button"
              aria-expanded={openCite === n}
              title={citation.title || citation.sourceId}
              className="mx-0.5 rounded bg-info-muted px-1 align-baseline font-mono text-v5-sm font-medium leading-4 text-info-emphasis transition hover:underline"
              onClick={() => setOpenCite(openCite === n ? null : n)}
            >
              [{n}]
            </button>
          )
        })}
        {running ? (
          <span className="ml-1 inline-block h-2 w-2 animate-pulse rounded-full bg-foreground align-middle" aria-hidden />
        ) : null}
      </p>
      {open && openCite != null ? (
        <CitationSourceCard citation={open} n={openCite} onClose={() => setOpenCite(null)} />
      ) : null}
    </>
  )
}

/**
 * 回复内卡片（#178 预留接入点，#179 落地）：VISUALIZATION 事件由 adapter 以
 * data part（name="visualization"）产出后从这里进入消息流，按 part 在内容中
 * 的顺序与文本同级排布。真组件在 agentAiPreviewCards（kind 分发天气卡/图表卡）。
 */

const PREVIEW_PART_COMPONENTS = {
  Text: PreviewTextPart,
  data: { by_name: { visualization: PreviewVisualizationPart } },
}

/** Playground Chat：提供「查看本轮执行」（对齐原型 View trace）；不依赖 ThreadPrimitive 子树。 */
function PlaygroundViewThisRunBar({
  usage,
  onOpen,
  visible,
}: {
  usage: AiRunUsage | null
  onOpen: () => void
  /** 有助手回复且非流式中时由宿主传入，避免在 Thread 外猜 messages 形状。 */
  visible: boolean
}) {
  const { t } = useTranslation('sites')
  if (!visible) return null
  return (
    // 点 · 用量（可换行，占满剩余宽）· 入口按钮同排；原先 flex-wrap 会把按钮甩到第三行。
    <div className="flex shrink-0 items-center gap-2 border-b border-admin-subtle px-3 py-1.5">
      <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden />
      <div className="min-w-0 flex-1">{usage ? <AiRunUsageLine usage={usage} /> : null}</div>
      <button
        type="button"
        data-testid="studio-view-this-run"
        className="admin-focus-ring shrink-0 whitespace-nowrap rounded-md px-1.5 text-v5-sm font-medium text-primary transition hover:underline max-sm:min-h-11 max-sm:px-2"
        onClick={onOpen}
      >
        {t('studio.playground.viewThisRun')}
      </button>
    </div>
  )
}

/** V3 阅读面：头像 + 角色标签 + 正文，去掉灰底气泡包围。 */
function PreviewMessage() {
  const { t } = useTranslation('sites')
  const role = useAuiState((state) => state.message.role)
  const isUser = role === 'user'
  return (
    <MessagePrimitive.Root className="group grid grid-cols-[28px_minmax(0,1fr)] gap-2.5">
      <span
        className={
          isUser
            ? 'admin-avatar h-7 w-7 text-v5-label'
            : 'inline-grid h-7 w-7 place-items-center rounded-lg border border-admin bg-[rgb(var(--accent-muted))] text-primary'
        }
        aria-hidden
      >
        {isUser ? 'U' : <MessageSquare className="h-3.5 w-3.5" />}
      </span>
      <div className="min-w-0 text-v5-base leading-6 text-admin">
        <div className="mb-1.5 flex flex-wrap items-center gap-2">
          <span className="text-v5-sm font-semibold text-admin">
            {isUser ? t('aiWorkspace.preview.roleUser') : t('aiWorkspace.preview.roleAssistant')}
          </span>
          {!isUser ? <PreviewAssistantLabel /> : null}
        </div>
        {isUser ? (
          <MessagePrimitive.Quote>
            {({ text }) => (
              <div className="mb-1.5 border-l-2 border-admin pl-2 text-v5-sm leading-5 text-admin-muted">{text}</div>
            )}
          </MessagePrimitive.Quote>
        ) : null}
        <MessagePrimitive.Content components={PREVIEW_PART_COMPONENTS} />
        <PreviewMessageActions align="start" />
      </div>
    </MessagePrimitive.Root>
  )
}

const EMPTY_TRACE: RunTrace = {
  status: 'idle',
  skillsApplied: [],
  skillsMissing: [],
  thinking: '',
  tools: [],
  usage: null,
  citations: [],
  model: null,
  requestedModel: null,
  doneTrace: null,
}

type RunError = { errorCode: string; message?: string }

const KNOWN_ERROR_CODES = new Set([
  'EXTERNAL_DEPENDENCY_BLOCKED',
  'MCP_UNAVAILABLE',
  'AGENT_BUDGET_EXCEEDED',
  'REQUEST_FAILED',
  'STREAM_INTERRUPTED',
  'SYSTEM_ERROR',
  'MODEL_ENTRY_UNAVAILABLE',
])

/** adapter 每轮读取的最新选择；闭包持有，避免选择变化时重建 runtime（会丢失预览线程）。 */
function previewConversationStorageKey(agentId: number) {
  return `admin-preview-conversation:${agentId}`
}

function readStoredConversationId(agentId: number): number | null {
  try {
    const raw = sessionStorage.getItem(previewConversationStorageKey(agentId))
    const id = raw ? Number(raw) : NaN
    return Number.isFinite(id) && id > 0 ? id : null
  } catch {
    return null
  }
}

function writeStoredConversationId(agentId: number, conversationId: number | null) {
  try {
    const key = previewConversationStorageKey(agentId)
    if (conversationId == null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, String(conversationId))
  } catch {
    // sessionStorage 不可用时仍用内存态续写本页。
  }
}

function toPreviewHistory(messages: AiMessage[]): AiPreviewHistoryMessage[] {
  return withoutFailedTurns(messages)
    .filter((item) => item.role === 'USER' || item.role === 'ASSISTANT')
    .map((item) => ({ role: item.role, content: item.content.trim().slice(0, 8000) }))
    .filter((item) => item.content)
}

function createPreviewSelection(initialConversationId: number | null) {
  let skills: string[] = []
  let todos: AiPreviewTodoItem[] = []
  let mode: 'CLI' | 'KEY' = 'CLI'
  const entryByMode: Record<'CLI' | 'KEY', number | null> = { CLI: null, KEY: null }
  let requestedSpec = ''
  let conversationId: number | null = initialConversationId
  let persistedHistory: AiPreviewHistoryMessage[] = []
  // 与组件 historyReady state 同步（effect 内写入），供 adapter 发送时读取，避免渲染期读写 ref。
  let historyReady = initialConversationId == null
  // 定位默认关闭；只有 Inspector 授权成功后才缓存坐标并启用，关闭即清除。
  let locationEnabled = false
  let cachedLocation: PreviewLocation | undefined
  let locationEpoch = 0
  // 面板存活标记：卸载（切换 Agent）后置 false，旧流迟到事件据此丢弃。
  let alive = false
  // 前端代际：新建会话 / 新一轮发送递增；迟到 SSE 与恢复回调对照 runId。
  let runId = 0
  let runSnapshot: PreviewRunSnapshot | null = null
  return {
    isAlive: () => alive,
    setAlive: (next: boolean) => {
      alive = next
    },
    /** 作废在途轮次（新建会话、卸载）；下一轮 beginRun 会再 ++。 */
    invalidateRuns: () => {
      runId += 1
      runSnapshot = null
    },
    beginRun: (partial: Omit<PreviewRunSnapshot, 'runId'>): PreviewRunSnapshot => {
      runId += 1
      runSnapshot = { runId, ...partial }
      return runSnapshot
    },
    isCurrentRun: (id: number) => alive && id === runId,
    getRunSnapshot: () => runSnapshot,
    getLocationEnabled: () => locationEnabled,
    getCachedLocation: () => cachedLocation,
    setLocation: (next: PreviewLocation) => {
      cachedLocation = next
      locationEnabled = true
    },
    clearLocation: () => {
      cachedLocation = undefined
      locationEnabled = false
    },
    // 授权请求是异步的：每次开/关递增，过期的回调据此丢弃，避免关闭后又被迟到的授权写回。
    nextLocationEpoch: () => ++locationEpoch,
    isLocationEpoch: (epoch: number) => epoch === locationEpoch,
    getSkills: () => skills,
    setSkills: (next: string[]) => {
      skills = next
    },
    getTodos: () => todos,
    setTodos: (next: AiPreviewTodoItem[]) => {
      todos = next
    },
    getMode: () => mode,
    setMode: (next: 'CLI' | 'KEY') => {
      mode = next
    },
    getModelEntryId: () => entryByMode[mode],
    setModelEntryId: (id: number | null) => {
      entryByMode[mode] = id
    },
    /** 只清指定模式的入口缓存；跨模式不得误清当前选择。 */
    clearModelEntryForMode: (target: 'CLI' | 'KEY') => {
      entryByMode[target] = null
    },
    entryFor: (next: 'CLI' | 'KEY') => entryByMode[next],
    setRequestedSpec: (spec: string) => {
      requestedSpec = spec
    },
    getRequestedSpec: () => requestedSpec,
    getConversationId: () => conversationId,
    setConversationId: (id: number | null) => {
      conversationId = id
    },
    getPersistedHistory: () => persistedHistory,
    setPersistedHistory: (next: AiPreviewHistoryMessage[]) => {
      persistedHistory = next
    },
    getHistoryReady: () => historyReady,
    setHistoryReady: (next: boolean) => {
      historyReady = next
    },
  }
}

function applyAgentEvent(trace: RunTrace, event: AiPreviewAgentEvent, requestedSpec: string): RunTrace {
  switch (event.type) {
    case 'start':
      return {
        status: 'running',
        skillsApplied: event.skillsApplied,
        skillsMissing: event.skillsMissing,
        thinking: '',
        tools: [],
        usage: null,
        citations: [],
        model: null,
        // 冻结发送时的请求快照，不随后续模型下拉变化。
        requestedModel: requestedSpec || null,
        doneTrace: null,
      }
    case 'thinking':
      return { ...trace, thinking: trace.thinking + event.delta }
    case 'done':
      return {
        ...trace,
        status: 'completed',
        usage: event.usage,
        model: event.model,
        citations: event.citations,
        doneTrace: event.trace,
      }
    case 'error':
      return { ...trace, status: 'error' }
    case 'toolStart':
      return {
        ...trace,
        tools: [...trace.tools, { toolCallId: event.toolCallId, toolName: event.toolName, state: 'running' }],
      }
    case 'toolResult': {
      const state = event.ok ? 'ok' : 'failed'
      const known = trace.tools.some((tool) => tool.toolCallId === event.toolCallId)
      return {
        ...trace,
        tools: known
          ? trace.tools.map((tool) =>
              tool.toolCallId === event.toolCallId
                ? { ...tool, state, summary: event.summary ?? tool.summary }
                : tool,
            )
          : [
              ...trace.tools,
              { toolCallId: event.toolCallId, toolName: event.toolName, state, summary: event.summary },
            ],
      }
    }
    default:
      return trace
  }
}

/** page：寬面除錯（閱讀寬 720 + Inspector 340 分欄，G3-A Playground 頁籤復用）；playground：窄列分段（保留相容）。 */
export type PreviewChatVariant = 'page' | 'playground'

export function AgentAiPreviewChat({
  agentId,
  variant = 'page',
  viewKick = null,
  onViewKickConsumed,
  onClosePlayground,
}: {
  agentId: number
  variant?: PreviewChatVariant
  /** 宿主 kick：Runs「打开试跑」等；消费后须 onViewKickConsumed。 */
  viewKick?: PlaygroundViewKick | null
  onViewKickConsumed?: () => void
  /** 窄屏叠层关闭：收进顶栏，避免绝对定位 X 与「新开预览」抢位。 */
  onClosePlayground?: () => void
}) {
  const [playgroundView, setPlaygroundView] = useState<PlaygroundView>('chat')
  // kick 对象每次由宿主新建：渲染期按引用比较 prev 后采纳视图（官方「渲染期调整 state」模式），
  // 消费通知（宿主 setState）仍放在 effect。
  // 寬面 Inspector 預設展開、寬 340 可收起（G3-A）；<1440 同態為抽屜 overlay。
  const [inspectorOpen, setInspectorOpen] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1440px)').matches)
  const [appliedViewKick, setAppliedViewKick] = useState<PlaygroundViewKick | null>(null)
  if (viewKick != null && viewKick !== appliedViewKick) {
    setAppliedViewKick(viewKick)
    setPlaygroundView(viewKick.view)
    // G3-A 寬面（page variant）：trace kick 開 Inspector 顯示本輪執行摘要。
    if (variant === 'page' && viewKick.view === 'trace') setInspectorOpen(true)
  }
  useEffect(() => {
    if (viewKick == null) return
    onViewKickConsumed?.()
  }, [viewKick, onViewKickConsumed])
  const [selectedSkills, setSelectedSkills] = useState<string[]>([])
  const [todos, setTodos] = useState<AiPreviewTodoItem[]>([])
  const [trace, setTrace] = useState<RunTrace>(EMPTY_TRACE)
  const [runError, setRunError] = useState<RunError | null>(null)
  const [selection] = useState(() => createPreviewSelection(readStoredConversationId(agentId)))
  const [conversationId, setConversationId] = useState<number | null>(() => readStoredConversationId(agentId))
  const [restoredMessages, setRestoredMessages] = useState<AiMessage[]>([])
  // 无续写会话时立即就绪；有 session 续写则等 list 完成/失败后再允许发送。
  const [historyReady, setHistoryReady] = useState(() => readStoredConversationId(agentId) == null)
  const [mode, setMode] = useState<'CLI' | 'KEY'>('CLI')
  const [modeChosen, setModeChosen] = useState(false)
  // 新开预览时递增，重挂载 local runtime，清掉 assistant-ui 线程（避免旧 history 拼进新会话）。
  const [threadEpoch, setThreadEpoch] = useState(0)
  // 取消在途恢复：新建会话时递增，旧 listConversationMessages 回调丢弃。
  const [restoreEpoch, setRestoreEpoch] = useState(0)
  /** 与 Inspector 遮罩断点一致：窄屏模态时聊天区 inert，避免只露出输入框却被挡住仍可 Tab。 */
  const [inspectorModal, setInspectorModal] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1439px)').matches : true,
  )
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1439px)')
    const sync = () => setInspectorModal(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  const [locationStatus, setLocationStatus] = useState<PreviewLocationStatus>('off')
  const [modelEntryId, setModelEntryId] = useState<number | null>(null)
  // 首次挂载不带 mode，拿服务端默认判定；用户切换 CLI/KEY 后带 mode 重查，与 previewStream 同一路径回填。
  const modelQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'preview', 'model', modeChosen ? mode : 'default'],
    queryFn: () => aiApi.getPreviewModel(agentId, modeChosen ? mode : undefined),
  })
  const entries = modelQuery.data?.entries ?? []
  const picked = entries.find((item) => item.id === modelEntryId) ?? null
  const namedMissing = modelQuery.data != null && modelEntryId != null && picked == null
  const activeSpec = namedMissing
    ? ''
    : (picked?.modelSpec ?? (modelQuery.data?.available ? modelQuery.data.modelSpec : '') ?? '')
  const activeModel = activeSpec ? (mode === 'CLI' ? modelIdFromSpec(activeSpec) : activeSpec) : ''
  useEffect(() => {
    selection.setRequestedSpec(activeSpec)
  }, [activeSpec, selection])

  // 隔离契约：本组件按 agentId 整体重挂载（调用方 key={agentId}），selection / runtime / trace /
  // Inspector 状态都随 agentId 生灭，agentId 在组件生命周期内不变。
  // selection.isCurrentRun 是代际守卫：卸载 / 新建会话 / 新一轮后，旧流迟到事件一律丢弃。
  useEffect(() => {
    // historyReady 初值已与 stored 一致；新建会话（唯一再触发本 effect 的路径）在
    // beginNewConversation 里已置 true，故此处无需同步 setState，只在异步回调里翻转。
    const storedId = readStoredConversationId(agentId)
    if (storedId == null) return
    let cancelled = false
    void aiApi
      .listConversationMessages(agentId, storedId)
      .then((messages) => {
        if (cancelled) return
        setRestoredMessages(messages)
        selection.setPersistedHistory(toPreviewHistory(messages))
        setHistoryReady(true)
      })
      .catch(() => {
        if (cancelled) return
        // 会话已删或不属于预览：清掉本地续写标记，避免后续请求 404。
        writeStoredConversationId(agentId, null)
        selection.setConversationId(null)
        selection.setPersistedHistory([])
        setConversationId(null)
        setRestoredMessages([])
        setHistoryReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [agentId, selection, restoreEpoch])

  const fallbackServed =
    trace.requestedModel != null && trace.model != null && !isSameModel(trace.requestedModel, trace.model)
      ? modelIdFromSpec(trace.model)
      : ''

  // 服务端默认模式只采纳一次（用户未手动选时）：按 React 官方推荐的渲染期调整，
  // 不在 effect 里同步 setState。采纳后 modeChosen=true 使查询键切换为带 mode 重查，
  // 回来的 mode 与已采纳值相同、不会重复触发。
  const [adoptedServerMode, setAdoptedServerMode] = useState<'CLI' | 'KEY' | null>(null)
  if (!modeChosen && modelQuery.data && adoptedServerMode !== modelQuery.data.mode) {
    setAdoptedServerMode(modelQuery.data.mode)
    selection.setMode(modelQuery.data.mode)
    setMode(modelQuery.data.mode)
    setModeChosen(true)
  }

  const chooseMode = (next: 'CLI' | 'KEY') => {
    selection.setMode(next)
    setMode(next)
    setModeChosen(true)
    setModelEntryId(selection.entryFor(next))
  }

  const chooseEntry = (raw: string) => {
    const next = raw ? Number(raw) : null
    selection.setModelEntryId(next)
    setModelEntryId(next)
  }

  const updateTodos = useCallback(
    (next: AiPreviewTodoItem[]) => {
      selection.setTodos(next)
      setTodos(next)
    },
    [selection],
  )

  const toggleSkill = (id: string) => {
    const next = selectedSkills.includes(id)
      ? selectedSkills.filter((item) => item !== id)
      : [...selectedSkills, id]
    selection.setSkills(next)
    setSelectedSkills(next)
  }

  // 定位只在用户显式打开开关（用户手势）时请求；失败/拒绝只改状态，不影响发送。
  const toggleLocation = (enable: boolean) => {
    const epoch = selection.nextLocationEpoch()
    selection.clearLocation()
    if (!enable) {
      setLocationStatus('off')
      return
    }
    setLocationStatus('requesting')
    void requestPreviewLocation().then((coords) => {
      if (!selection.isLocationEpoch(epoch)) return
      if (!coords) {
        setLocationStatus('failed')
        return
      }
      selection.setLocation(coords)
      setLocationStatus('on')
    })
  }

  const beginNewConversation = () => {
    // 先作废在途恢复与旧流代际，再清 UI；迟到事件 / 恢复回调对照 runId / restoreEpoch 丢弃。
    selection.invalidateRuns()
    selection.nextLocationEpoch()
    setRestoreEpoch((epoch) => epoch + 1)
    writeStoredConversationId(agentId, null)
    selection.setConversationId(null)
    selection.setPersistedHistory([])
    setConversationId(null)
    setRestoredMessages([])
    setHistoryReady(true)
    updateTodos([])
    setTrace(EMPTY_TRACE)
    setRunError(null)
    setThreadEpoch((epoch) => epoch + 1)
  }

  return (
    <div className={variant === 'playground' ? 'flex min-h-0 flex-1 flex-col' : 'admin-page-fill min-h-0 flex-1'}>
      <PreviewChatThread
        key={threadEpoch}
        variant={variant}
        playgroundView={playgroundView}
        onPlaygroundViewChange={setPlaygroundView}
        agentId={agentId}
        selection={selection}
        mode={mode}
        modelPending={modelQuery.isPending}
        namedMissing={namedMissing}
        activeModel={activeModel}
        fallbackServed={fallbackServed}
        conversationId={conversationId}
        restoredMessages={restoredMessages}
        historyReady={historyReady}
        runError={runError}
        setRunError={setRunError}
        setModelEntryId={setModelEntryId}
        setConversationId={setConversationId}
        updateTodos={updateTodos}
        setTrace={setTrace}
        inspectorOpen={inspectorOpen}
        setInspectorOpen={setInspectorOpen}
        inspectorModal={inspectorModal}
        onBeginNewConversation={beginNewConversation}
        onChooseMode={chooseMode}
        entries={entries}
        modelEntryId={modelEntryId}
        entryPicked={picked != null}
        onChooseEntry={chooseEntry}
        trace={trace}
        selectedSkills={selectedSkills}
        onToggleSkill={toggleSkill}
        todos={todos}
        onClearTodos={() => updateTodos([])}
        locationStatus={locationStatus}
        onToggleLocation={toggleLocation}
        onClosePlayground={onClosePlayground}
      />
    </div>
  )
}

type PreviewSelection = ReturnType<typeof createPreviewSelection>

function PreviewChatThread({
  variant,
  playgroundView,
  onPlaygroundViewChange,
  agentId,
  selection,
  mode,
  modelPending,
  namedMissing,
  activeModel,
  fallbackServed,
  conversationId,
  restoredMessages,
  historyReady,
  runError,
  setRunError,
  setModelEntryId,
  setConversationId,
  updateTodos,
  setTrace,
  inspectorOpen,
  setInspectorOpen,
  inspectorModal,
  onBeginNewConversation,
  onChooseMode,
  entries,
  modelEntryId,
  entryPicked,
  onChooseEntry,
  trace,
  selectedSkills,
  onToggleSkill,
  todos,
  onClearTodos,
  locationStatus,
  onToggleLocation,
  onClosePlayground,
}: {
  variant: PreviewChatVariant
  playgroundView: PlaygroundView
  onPlaygroundViewChange: (view: PlaygroundView) => void
  agentId: number
  selection: PreviewSelection
  mode: 'CLI' | 'KEY'
  modelPending: boolean
  namedMissing: boolean
  activeModel: string
  fallbackServed: string
  conversationId: number | null
  restoredMessages: AiMessage[]
  historyReady: boolean
  runError: RunError | null
  setRunError: (value: RunError | null) => void
  setModelEntryId: (value: number | null) => void
  setConversationId: (value: number | null) => void
  updateTodos: (next: AiPreviewTodoItem[]) => void
  setTrace: Dispatch<SetStateAction<RunTrace>>
  inspectorOpen: boolean
  setInspectorOpen: Dispatch<SetStateAction<boolean>>
  inspectorModal: boolean
  onBeginNewConversation: () => void
  onChooseMode: (mode: 'CLI' | 'KEY') => void
  entries: AiPreviewModelEntry[]
  modelEntryId: number | null
  entryPicked: boolean
  onChooseEntry: (raw: string) => void
  trace: RunTrace
  selectedSkills: string[]
  onToggleSkill: (id: string) => void
  todos: AiPreviewTodoItem[]
  onClearTodos: () => void
  locationStatus: PreviewLocationStatus
  onToggleLocation: (enable: boolean) => void
  onClosePlayground?: () => void
}) {
  const { t } = useTranslation('sites')
  const inspectorPanelRef = usePanelRef()
  useEffect(() => {
    selection.setHistoryReady(historyReady)
  }, [historyReady, selection])
  const adapter = useMemo(
    () =>
      createJavaPreviewAdapter(agentId, {
        getSkills: selection.getSkills,
        getTodos: selection.getTodos,
        getMode: selection.getMode,
        getModelEntryId: selection.getModelEntryId,
        getRequestedSpec: selection.getRequestedSpec,
        getConversationId: selection.getConversationId,
        getPersistedHistory: selection.getPersistedHistory,
        getHistoryReady: selection.getHistoryReady,
        getLocationEnabled: selection.getLocationEnabled,
        getCachedLocation: selection.getCachedLocation,
        beginRun: selection.beginRun,
        isCurrentRun: selection.isCurrentRun,
        onRunBoundary: (boundary: PreviewRunBoundary, snapshot: PreviewRunSnapshot) => {
          if (!selection.isCurrentRun(snapshot.runId)) return
          if (boundary === 'running') {
            setRunError(null)
            setTrace({
              ...EMPTY_TRACE,
              status: 'running',
              requestedModel: snapshot.requestedModel || null,
            })
            return
          }
          if (boundary === 'cancelled') {
            setTrace((current) =>
              current.status === 'running' || current.status === 'idle'
                ? {
                    ...current,
                    status: 'cancelled',
                    requestedModel: current.requestedModel ?? (snapshot.requestedModel || null),
                  }
                : current,
            )
            return
          }
          if (boundary === 'interrupted') {
            setTrace((current) =>
              current.status === 'running' || current.status === 'idle'
                ? {
                    ...current,
                    status: 'interrupted',
                    requestedModel: current.requestedModel ?? (snapshot.requestedModel || null),
                  }
                : current,
            )
            setRunError({ errorCode: 'STREAM_INTERRUPTED' })
            return
          }
          if (boundary === 'error') {
            setTrace((current) =>
              current.status === 'error' ? current : { ...current, status: 'error' },
            )
          }
        },
        onAgentEvent: (event) => {
          // 代际已在 adapter/SSE 过滤；此处再读本轮冻结快照，避免下拉切模型污染 Trace。
          const snap = selection.getRunSnapshot()
          const frozen = snap?.requestedModel ?? ''
          if (event.type === 'error') {
            if (event.errorCode === 'MODEL_ENTRY_UNAVAILABLE' && snap) {
              // 只清发起该请求的模式入口；另一模式当前选择保持不动。
              selection.clearModelEntryForMode(snap.mode)
              if (shouldClearUiModelEntryOnUnavailable(snap.mode, selection.getMode())) {
                setModelEntryId(null)
              }
            }
            setRunError({ errorCode: event.errorCode, message: event.message })
            setTrace((current) => applyAgentEvent(current, event, frozen))
            return
          }
          if (event.type === 'conversation') {
            selection.setConversationId(event.conversationId)
            writeStoredConversationId(agentId, event.conversationId)
            setConversationId(event.conversationId)
            return
          }
          if (event.type === 'start') setRunError(null)
          if (event.type === 'done') updateTodos(event.todos)
          setTrace((current) => applyAgentEvent(current, event, frozen))
        },
      }),
    [agentId, selection, setConversationId, setModelEntryId, setRunError, setTrace, updateTodos],
  )
  const runtime = useLocalRuntime(adapter)

  useEffect(() => {
    selection.setAlive(true)
    return () => {
      selection.setAlive(false)
      selection.invalidateRuns()
      // 作废未决的定位授权，并中止进行中的流（abort 后读流立即结束，不再写回任何状态）。
      selection.nextLocationEpoch()
      runtime.thread.cancelRun()
    }
  }, [runtime, selection])

  const playground = variant === 'playground'
  // playground 恒为窄列：不走抽屉/分栏，Inspector 作为「本轮执行」视图内嵌。
  const drawerModal = !playground && inspectorModal
  const padX = playground ? 'px-3' : 'px-[22px]'

  // 宽屏：始终挂载分栏，用 collapse/expand 切换，避免拆树重挂丢失线程与输入草稿。
  useEffect(() => {
    if (drawerModal || playground) return
    const panel = inspectorPanelRef.current
    if (!panel) return
    if (inspectorOpen) {
      if (panel.isCollapsed()) panel.expand()
    } else if (!panel.isCollapsed()) {
      panel.collapse()
    }
  }, [inspectorOpen, drawerModal, playground, inspectorPanelRef])

  const modelLine = (
    <p
      className="min-w-0 flex-1 truncate text-v5-sm text-admin-muted"
      title={
        modelPending || namedMissing || !activeModel
          ? undefined
          : `${mode === 'CLI' ? t('aiWorkspace.preview.modeCli') : t('aiWorkspace.preview.modeKey')} · ${activeModel}`
      }
    >
      <span className="mr-1.5 rounded-md bg-admin-surface-muted px-1.5 py-0.5 font-medium text-admin">
        {mode === 'CLI' ? t('aiWorkspace.preview.modeCli') : t('aiWorkspace.preview.modeKey')}
      </span>
      {modelPending ? (
        t('aiWorkspace.loading')
      ) : namedMissing ? (
        t('aiWorkspace.preview.errors.MODEL_ENTRY_UNAVAILABLE')
      ) : activeModel ? (
        <span className="font-mono">{activeModel}</span>
      ) : (
        t('aiWorkspace.preview.noEntry')
      )}
    </p>
  )

  const chatPane = (
    <ThreadPrimitive.Root
      className={cn(
        'min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-admin-workspace',
        playground && playgroundView === 'trace' ? 'hidden' : 'flex h-full',
      )}
      inert={inspectorOpen && drawerModal ? true : undefined}
    >
      {playground ? null : (
        <div className="flex h-[52px] shrink-0 items-center justify-between gap-2 border-b border-admin-subtle px-[22px]">
          {modelLine}
          <div className="flex shrink-0 items-center gap-1.5">
            <button type="button" className={adminSecondaryButtonClass} onClick={onBeginNewConversation}>
              {t('aiWorkspace.preview.conversation.new')}
            </button>
            <button
              type="button"
              aria-expanded={inspectorOpen}
              aria-label={inspectorOpen ? t('aiWorkspace.preview.inspector.close') : t('aiWorkspace.preview.inspector.open')}
              title={inspectorOpen ? t('aiWorkspace.preview.inspector.close') : t('aiWorkspace.preview.inspector.open')}
              className={adminGhostButtonClass}
              onClick={() => setInspectorOpen((value) => !value)}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">{t('aiWorkspace.preview.inspector.toggle')}</span>
            </button>
          </div>
        </div>
      )}
      {fallbackServed ? (
        <p
          role="status"
          className={cn(
            'flex shrink-0 items-start gap-1.5 border-b border-admin bg-warning-muted py-1.5 text-v5-sm text-warning-emphasis',
            padX,
          )}
        >
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {t('aiWorkspace.preview.run.servedModel', { model: fallbackServed })}
        </p>
      ) : null}
      {!historyReady ? (
        <div
          role="status"
          className={cn('flex shrink-0 items-center gap-2 border-b border-admin-subtle py-2 text-v5-sm text-admin-muted', padX)}
        >
          <span className="animate-pulse">{t('aiWorkspace.preview.conversation.restoring')}</span>
        </div>
      ) : conversationId != null ? (
        <div
          className={cn(
            'flex shrink-0 items-center justify-between gap-2 border-b border-admin-subtle py-2 text-v5-sm text-admin-muted',
            padX,
          )}
        >
          <span>{t('aiWorkspace.preview.conversation.resume', { id: conversationId })}</span>
        </div>
      ) : null}
      <ThreadPrimitive.Viewport
        className={cn('admin-pane-scroll min-h-0 flex-1', playground ? 'px-2.5 py-3' : 'px-6 py-8')}
      >
        <div className={cn('mx-auto grid w-full gap-6', playground ? 'max-w-none gap-4' : 'max-w-[720px]')}>
          {restoredMessages.length > 0 ? (
            <ul className={cn('border-b border-admin-subtle pb-6', playground ? 'space-y-4 pb-4' : 'space-y-6')}>
              {restoredMessages.map((item) => {
                const isUser = item.role === 'USER'
                return (
                  <li key={item.id} className="grid grid-cols-[28px_minmax(0,1fr)] gap-2.5">
                    <span
                      className={
                        isUser
                          ? 'admin-avatar h-7 w-7 text-v5-label'
                          : 'inline-grid h-7 w-7 place-items-center rounded-lg border border-admin bg-[rgb(var(--accent-muted))] text-primary'
                      }
                      aria-hidden
                    >
                      {isUser ? 'U' : <MessageSquare className="h-3.5 w-3.5" />}
                    </span>
                    <div className="min-w-0">
                      <span className="text-v5-sm font-semibold text-admin">
                        {isUser ? t('aiWorkspace.preview.roleUser') : t('aiWorkspace.preview.roleAssistant')}
                      </span>
                      {isFailedAssistantTurn(item) ? (
                        <p className="mt-1.5 text-v5-base italic leading-6 text-admin-muted" data-failed-turn>
                          {t('aiWorkspace.conversations.failedTurn')}
                        </p>
                      ) : (
                        <p className="mt-1.5 whitespace-pre-wrap break-words text-v5-base leading-6 text-admin">{item.content}</p>
                      )}
                      {item.role === 'ASSISTANT' ? (
                        item.agentMeta ? (
                          <AiRunMetaSummary meta={item.agentMeta} />
                        ) : (
                          <p className="mt-1 text-v5-sm leading-4 text-admin-muted">
                            {t('aiWorkspace.conversations.noRunMeta')}
                          </p>
                        )
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : null}
          <ThreadPrimitive.Empty>
            {restoredMessages.length === 0 ? (
              <div
                className={cn(
                  'flex flex-col items-center justify-center gap-1.5 text-center',
                  playground ? 'px-2 py-8' : 'gap-2 px-4 py-16',
                )}
              >
                <span
                  className={cn(
                    'flex items-center justify-center rounded-full border border-admin bg-admin-surface text-admin-muted',
                    playground ? 'size-v5-md' : 'size-v5-touch',
                  )}
                >
                  <MessageSquare className={playground ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden />
                </span>
                <p className="text-v5-base font-medium text-admin">{t('aiWorkspace.preview.empty')}</p>
                {playground ? null : (
                  <p className="max-w-md text-v5-sm leading-5 text-admin-muted">{t('aiWorkspace.preview.emptyHint')}</p>
                )}
              </div>
            ) : null}
          </ThreadPrimitive.Empty>
          <ThreadPrimitive.Messages>{() => <PreviewMessage />}</ThreadPrimitive.Messages>
        </div>
      </ThreadPrimitive.Viewport>
      {runError ? (
        <div role="alert" className="mx-auto w-full max-w-[720px] shrink-0 border border-danger/35 bg-danger-muted px-3 py-2 text-v5-sm text-danger-emphasis">
          <p>
            {t(
              `aiWorkspace.preview.errors.${
                KNOWN_ERROR_CODES.has(runError.errorCode) ? runError.errorCode : 'SYSTEM_ERROR'
              }`,
            )}
            <span className="ml-1 font-mono text-danger">({runError.errorCode})</span>
          </p>
          {runError.message ? <p className="mt-0.5 break-all text-danger-emphasis">{runError.message}</p> : null}
        </div>
      ) : null}
      <ComposerPrimitive.Root
        className={cn(
          'mx-auto shrink-0 rounded-md border border-admin',
          playground ? 'mb-2.5 w-[calc(100%-16px)] p-2' : 'mb-[22px] w-[min(720px,calc(100%-48px))] rounded-v5-md p-3',
        )}
      >
        <ComposerPrimitive.Quote className="mb-2 flex items-start gap-2 rounded-md border border-admin bg-admin-surface-muted px-2.5 py-2">
          <ComposerPrimitive.QuoteText className="min-w-0 flex-1 whitespace-pre-wrap break-words text-v5-sm leading-5 text-admin-muted line-clamp-3" />
          <ComposerPrimitive.QuoteDismiss
            aria-label={t('aiWorkspace.preview.quoteDismiss')}
            title={t('aiWorkspace.preview.quoteDismiss')}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-admin-muted transition hover:bg-admin-surface-muted hover:text-admin"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </ComposerPrimitive.QuoteDismiss>
        </ComposerPrimitive.Quote>
        <ComposerPrimitive.Input
          className={cn(
            'w-full resize-none bg-transparent text-v5-base text-admin outline-none disabled:opacity-60',
            playground ? 'min-h-10' : 'min-h-[52px]',
          )}
          placeholder={
            historyReady
              ? t('aiWorkspace.preview.placeholder')
              : t('aiWorkspace.preview.conversation.restoring')
          }
          disabled={!historyReady}
        />
        <div className={cn('flex items-center gap-2', playground ? 'mt-1.5' : 'mt-2')}>
          <span className="text-v5-sm text-admin-muted">{t('aiWorkspace.preview.savedConfigOnly')}</span>
          <div className="ml-auto">
            <PreviewComposerActions historyReady={historyReady} />
          </div>
        </div>
      </ComposerPrimitive.Root>
    </ThreadPrimitive.Root>
  )

  const inspector = (
    <AgentAiDebugInspector
      agentId={agentId}
      embedded={playground}
      open={playground ? playgroundView === 'trace' : inspectorOpen}
      onClose={() => (playground ? onPlaygroundViewChange('chat') : setInspectorOpen(false))}
      mode={mode}
      onChooseMode={onChooseMode}
      entries={entries}
      modelEntryId={modelEntryId}
      entryPicked={entryPicked}
      onChooseEntry={onChooseEntry}
      modelPending={modelPending}
      namedMissing={namedMissing}
      activeModel={activeModel}
      trace={trace}
      selectedSkills={selectedSkills}
      onToggleSkill={onToggleSkill}
      todos={todos}
      onClearTodos={onClearTodos}
      locationStatus={locationStatus}
      onToggleLocation={onToggleLocation}
    />
  )

  if (playground) {
    return (
      <AssistantRuntimeProvider runtime={runtime}>
        <div className="flex h-full min-h-0 flex-1 flex-col">
          {/* <sm 头高 48，切换/新对话/收起均 ≥44 触控；≥sm 保持 36 紧凑头。 */}
          {/* Q6：<sm 折行，模型行单独占第二行（头高 48 → 64，+16），不再被截成 "API key openai:gp…"。 */}
          <div
            className="flex h-9 shrink-0 items-center gap-2 border-b border-admin-subtle px-2.5 max-sm:h-16 max-sm:flex-wrap max-sm:content-center max-sm:gap-y-0"
            data-testid="playground-head"
          >
            <div
              role="group"
              aria-label={t('studio.playground.view')}
              className="inline-flex shrink-0 rounded-md border border-admin bg-admin-surface-muted p-0.5"
            >
              {(['chat', 'trace'] as const).map((view) => (
                <button
                  key={view}
                  type="button"
                  aria-pressed={playgroundView === view}
                  className={cn(
                    'admin-focus-ring rounded-md px-2 py-0.5 text-v5-sm font-medium transition max-sm:h-10 max-sm:px-3 max-sm:py-0',
                    playgroundView === view
                      ? 'bg-admin-surface text-admin shadow-sm'
                      : 'text-admin-muted hover:text-admin',
                  )}
                  onClick={() => onPlaygroundViewChange(view)}
                >
                  {t(`studio.playground.${view}`)}
                </button>
              ))}
            </div>
            <div
              className="flex min-w-0 flex-1 max-sm:order-last max-sm:basis-full"
              data-testid="playground-model-line"
            >
              {modelLine}
            </div>
            {/* 图标化：把横向空间还给模型行（原先被截成 "API key openai:gp…"）；名称走 aria-label / title。 */}
            <button
              type="button"
              className={cn(adminSecondaryButtonSmClass, 'w-8 shrink-0 justify-center px-0 max-sm:h-11 max-sm:w-11')}
              aria-label={t('aiWorkspace.preview.conversation.new')}
              title={t('aiWorkspace.preview.conversation.new')}
              onClick={onBeginNewConversation}
            >
              <MessageSquarePlus className="h-4 w-4" aria-hidden />
            </button>
            {onClosePlayground ? (
              <button
                type="button"
                className={cn(adminGhostButtonClass, 'shrink-0 max-sm:h-11 max-sm:w-11 xl:hidden')}
                aria-label={t('studio.playground.close')}
                title={t('studio.playground.close')}
                onClick={onClosePlayground}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            ) : null}
          </div>
          {playgroundView === 'trace' ? (
            <p role="note" className="shrink-0 border-b border-admin-subtle bg-info-muted px-3 py-1.5 text-v5-sm text-info-emphasis">
              {t('studio.playground.traceNote')}
            </p>
          ) : (
            <PlaygroundViewThisRunBar
              usage={trace.usage}
              onOpen={() => onPlaygroundViewChange('trace')}
              visible={
                trace.status === 'completed' ||
                trace.status === 'error' ||
                trace.status === 'cancelled' ||
                trace.status === 'interrupted'
              }
            />
          )}
          {chatPane}
          {inspector}
        </div>
      </AssistantRuntimeProvider>
    )
  }

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {inspectorModal ? (
        <div className="flex h-full min-h-0">
          {chatPane}
          {inspector}
        </div>
      ) : (
        <WorkspaceSplitGroup className="h-full" orientation="horizontal">
          <WorkspaceSplitPanel defaultSize="1fr" minSize="40%">
            {chatPane}
          </WorkspaceSplitPanel>
          <WorkspaceSplitSeparator disabled={!inspectorOpen} />
          <WorkspaceSplitPanel
            panelRef={inspectorPanelRef}
            defaultSize={340}
            minSize={260}
            maxSize={480}
            collapsible
            collapsedSize={0}
          >
            {inspector}
          </WorkspaceSplitPanel>
        </WorkspaceSplitGroup>
      )}
    </AssistantRuntimeProvider>
  )
}
