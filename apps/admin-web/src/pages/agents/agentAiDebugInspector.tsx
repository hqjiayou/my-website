import { useAuiState } from '@assistant-ui/react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { focusInitialInPanel, registerModalLayer } from '@/components/admin/modalLayer'
import { aiApi } from '@/api/apps/aiApi'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import type {
  AiAgentTrace,
  AiCitation,
  AiPreviewModelEntry,
  AiPreviewTodoItem,
  AiPreviewTodoStatus,
  AiRunUsage,
  AiSearchSummary,
} from '@/types/ai'
import { isSameModel, modelIdFromSpec } from '@/utils/modelSpec'
import { AiRunUsageLine, AiTraceSpanTree } from './agentAiRunMeta'
import { displayableTraceSpans } from './agentAiTraceSpans'
import { skillCatalogDescription } from './agentAiSkillCatalogText'
import { Select } from '@/components/admin/select'

export interface ToolCallTrace {
  toolCallId: string
  toolName: string
  state: 'running' | 'ok' | 'failed'
  summary?: AiSearchSummary
}

/** idle=尚无本轮；running=流式中；completed=DONE；cancelled=用户停止；interrupted=流结束无 DONE；error=ERROR/请求失败。 */
export type RunTraceStatus = 'idle' | 'running' | 'completed' | 'cancelled' | 'interrupted' | 'error'

export interface RunTrace {
  status: RunTraceStatus
  skillsApplied: string[]
  skillsMissing: string[]
  thinking: string
  tools: ToolCallTrace[]
  usage: AiRunUsage | null
  /** DONE 才有的引用列表；无契约证据时为空，不伪造。 */
  citations: AiCitation[]
  /** 执行层回报的实际作答模型。 */
  model: string | null
  /** 本轮开始时请求的 spec（取自发送时的选择，不随之后的下拉变化）。 */
  requestedModel: string | null
  /** DONE.trace；有 AGENT/TOOL spans 才画树，否则 null。 */
  doneTrace: AiAgentTrace | null
}

/** off=未开启；requesting=等待浏览器授权；on=已授权并缓存；failed=被拒绝/超时/不可用。 */
export type PreviewLocationStatus = 'off' | 'requesting' | 'on' | 'failed'

const TODO_STATUS_CLASS: Record<AiPreviewTodoStatus, string> = {
  PENDING: 'bg-admin-surface-muted text-admin-muted',
  IN_PROGRESS: 'bg-info-muted text-info-emphasis',
  COMPLETED: 'bg-success-muted text-success-emphasis',
  CANCELLED: 'bg-admin-surface-muted text-admin-muted line-through',
}

const TOOL_STATE_CLASS: Record<ToolCallTrace['state'], string> = {
  running: 'text-info-emphasis',
  ok: 'text-success-emphasis',
  failed: 'text-danger-emphasis',
}

function RunLivePulse() {
  const isRunning = useAuiState((state) => state.thread.isRunning)
  if (!isRunning) return null
  return <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-info" aria-hidden />
}

function RunThinkingPlaceholder() {
  const { t } = useTranslation('sites')
  const isRunning = useAuiState((state) => state.thread.isRunning)
  if (!isRunning) return null
  return (
    <p className="mb-2 flex items-center gap-1.5 text-v5-sm text-admin-muted">
      <span className="animate-pulse">{t('aiWorkspace.preview.thinking')}</span>
      <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-info" aria-hidden />
    </p>
  )
}

/** 预览勾选行：checkbox + 共用 catalog 说明折叠。 */
function PreviewSkillRow({
  id,
  description,
  checked,
  onToggle,
}: {
  id: string
  description: string | null | undefined
  checked: boolean
  onToggle: () => void
}) {
  const { t } = useTranslation('sites')
  const [expanded, setExpanded] = useState(false)
  const text = skillCatalogDescription(id, description, t)

  return (
    <li>
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          className="admin-v4-checkbox mt-1"
          checked={checked}
          onChange={onToggle}
          aria-label={id}
        />
        <div className="min-w-0 flex-1">
          {text ? (
            <button
              type="button"
              className="flex w-full items-center gap-1 text-left"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              <span className="min-w-0 flex-1 truncate font-mono text-v5-sm text-admin" title={id}>
                {id}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 text-admin-muted transition-transform duration-150 ${
                  expanded ? 'rotate-180' : ''
                }`}
                aria-hidden
              />
            </button>
          ) : (
            <span className="block truncate font-mono text-v5-sm text-admin" title={id}>
              {id}
            </span>
          )}
          {text && expanded ? (
            <p className="mt-1 text-v5-sm leading-5 text-admin-muted">{text}</p>
          ) : null}
        </div>
      </div>
    </li>
  )
}

function PreviewMcpSection({ agentId }: { agentId: number }) {
  const { t } = useTranslation('sites')
  const [open, setOpen] = useState(false)
  const runtimeQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'runtime'],
    queryFn: () => aiApi.getRuntime(agentId),
  })
  const servers = runtimeQuery.data?.status?.mcpServers ?? []

  return (
    <section className="border-b border-admin-subtle px-3.5 py-3">
      <div className="mb-0 flex items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
          onClick={() => setOpen((value) => !value)}
        >
          <h4 className="text-v5-sm font-semibold text-admin">{t('aiWorkspace.preview.mcp.title')}</h4>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-admin-muted transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
            aria-hidden
          />
        </button>
        <Link
          to={ROUTES.apps.agentConfigTools(agentId)}
          className="admin-focus-ring shrink-0 rounded-sm text-v5-sm text-primary underline-offset-2 hover:underline"
        >
          {t('aiWorkspace.preview.mcp.openRuntime')}
        </Link>
      </div>
      {open ? (
        <>
          <p className="mt-2 text-v5-sm text-admin-muted">{t('aiWorkspace.preview.mcp.hint')}</p>
          {runtimeQuery.isPending ? (
            <p className="mt-2 text-v5-sm text-admin-muted">{t('aiWorkspace.loading')}</p>
          ) : runtimeQuery.isError || runtimeQuery.data?.reachable === false ? (
            <p className="mt-2 text-v5-sm text-danger-emphasis">{t('aiWorkspace.preview.mcp.error')}</p>
          ) : servers.length === 0 ? (
            <p className="mt-2 text-v5-sm text-admin-muted">{t('aiWorkspace.preview.mcp.empty')}</p>
          ) : (
            <ul className="mt-2 space-y-1">
              {servers.map((server) => (
                <li key={server.name} className="flex items-center justify-between gap-2 text-v5-sm">
                  <span className="min-w-0 truncate font-mono text-admin" title={server.name}>
                    {server.name}
                  </span>
                  <span className="shrink-0 text-admin-muted">
                    {t(server.enabled ? 'aiWorkspace.preview.mcp.enabled' : 'aiWorkspace.preview.mcp.disabled')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </section>
  )
}

export interface AgentAiDebugInspectorProps {
  agentId: number
  open: boolean
  onClose: () => void
  mode: 'CLI' | 'KEY'
  onChooseMode: (mode: 'CLI' | 'KEY') => void
  entries: AiPreviewModelEntry[]
  modelEntryId: number | null
  entryPicked: boolean
  onChooseEntry: (raw: string) => void
  modelPending: boolean
  namedMissing: boolean
  activeModel: string
  trace: RunTrace
  selectedSkills: string[]
  onToggleSkill: (id: string) => void
  todos: AiPreviewTodoItem[]
  onClearTodos: () => void
  locationStatus: PreviewLocationStatus
  onToggleLocation: (enable: boolean) => void
  /** Studio Playground 的「本轮执行」视图：内嵌静态布局，无遮罩/抽屉/关闭钮，开合由宿主控制。 */
  embedded?: boolean
}

/**
 * 预览调试 Inspector：只放「本轮」调试参数（入口 / 定位 / skills / 运行轨迹 / todos），
 * 不写 Agent 持久化的 Prompt、Skills、MCP 默认值。
 * 始终挂载、关闭时隐藏，保持各区块折叠态与查询缓存；xl 以上贴右侧停靠，以下为右侧抽屉。
 */
export function AgentAiDebugInspector({
  agentId,
  open,
  onClose,
  mode,
  onChooseMode,
  entries,
  modelEntryId,
  entryPicked,
  onChooseEntry,
  modelPending,
  namedMissing,
  activeModel,
  trace,
  selectedSkills,
  onToggleSkill,
  todos,
  onClearTodos,
  locationStatus,
  onToggleLocation,
  embedded = false,
}: AgentAiDebugInspectorProps) {
  const { t } = useTranslation('sites')
  // 右側面板（非 embedded）：接入與參數默認展開，本輪執行 / Skills 默認收合，窄欄先給可操作項。
  // embedded（Playground「本轮执行」相容路徑）：本輪摘要展開，參數 / Skills 收合，避免冲淡 Langfuse 心智。
  const [traceOpen, setTraceOpen] = useState(embedded)
  const [skillsOpen, setSkillsOpen] = useState(false)
  const [paramsOpen, setParamsOpen] = useState(!embedded)
  /** <1440：遮罩抽屜 overlay（模態，G3-A 1280/1024 單主工作面）；≥1440：停靠旁欄。embedded 恆非模態。 */
  const [viewportModal, setIsModal] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1439px)').matches : true,
  )
  const isModal = viewportModal && !embedded
  const panelRef = useRef<HTMLElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)
  const onCloseRef = useRef(onClose)
  const titleId = useId()

  const skillsQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'preview', 'skills'],
    queryFn: () => aiApi.listPreviewSkills(agentId),
  })

  const requestedLabel = trace.requestedModel ? modelIdFromSpec(trace.requestedModel) : ''
  const servedLabel = trace.model ? modelIdFromSpec(trace.model) : ''
  const fellBack =
    trace.requestedModel != null && trace.model != null && !isSameModel(trace.requestedModel, trace.model)
  const spanTreeSpans = displayableTraceSpans(trace.doneTrace)
  const hasSpanTree = spanTreeSpans.length > 0 && trace.doneTrace != null

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1439px)')
    const sync = () => setIsModal(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  // 窄屏模态：滚动锁 + Esc/焦点栈；xl 停靠不进 modal 栈，聊天可继续操作。
  useEffect(() => {
    if (!open) return
    previouslyFocused.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!isModal) {
      return () => {
        const restore = previouslyFocused.current
        if (restore && document.contains(restore)) restore.focus?.()
      }
    }
    const panel = panelRef.current
    const release = registerModalLayer({
      panel,
      onEscape: () => onCloseRef.current(),
    })
    const focusTimer = window.setTimeout(() => {
      if (panel) focusInitialInPanel(panel, closeButtonRef.current)
    }, 0)
    return () => {
      window.clearTimeout(focusTimer)
      release()
      const restore = previouslyFocused.current
      if (restore && document.contains(restore)) restore.focus?.()
    }
  }, [open, isModal])

  return (
    <>
      {open && isModal ? (
        <button
          type="button"
          tabIndex={-1}
          aria-label={t('aiWorkspace.preview.inspector.close')}
          className="admin-overlay fixed inset-0 z-40"
          onClick={onClose}
        />
      ) : null}
      <aside
        ref={panelRef}
        role={open && isModal ? 'dialog' : undefined}
        aria-modal={open && isModal ? true : undefined}
        aria-labelledby={open && !embedded ? titleId : undefined}
        aria-label={
          open
            ? embedded
              ? t('studio.playground.thisRunTitle')
              : t('aiWorkspace.preview.inspector.title')
            : undefined
        }
        tabIndex={open && isModal ? -1 : undefined}
        className={
          !open
            ? 'hidden'
            : embedded
              ? 'flex min-h-0 w-full flex-1 flex-col bg-admin-workspace'
              : // 窄屏抽屉；宽屏由 WorkspaceSplit 托管宽度，本地仅静态旁栏。
                'fixed inset-x-0 top-0 z-50 flex max-h-[min(70dvh,100%)] w-full flex-col border-b border-admin bg-admin-workspace shadow-admin-overlay outline-none sm:inset-x-auto sm:right-0 sm:left-auto sm:w-[min(20rem,100vw)] sm:border-b-0 sm:border-l min-[1440px]:static min-[1440px]:z-auto min-[1440px]:h-full min-[1440px]:max-h-none min-[1440px]:w-full min-[1440px]:shrink-0 min-[1440px]:border-0 min-[1440px]:shadow-none'
        }
      >
        {embedded ? (
          <header className="border-b border-admin-subtle px-4 py-2.5">
            {/* 可见「This run」已由 Playground 分段按钮标明；此处只留 scope 提示。 */}
            <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.preview.inspector.scopeHint')}</p>
          </header>
        ) : (
          <header className="flex min-h-[52px] items-center justify-between gap-2 border-b border-admin-subtle px-3.5 py-2">
            <div className="min-w-0">
              <h3 id={titleId} className="truncate text-v5-base font-semibold text-admin">
                {t('aiWorkspace.preview.inspector.title')}
              </h3>
              {/* 窄欄 scopeHint 單行截斷會丟後半句；兩行 clamp 保留要點，完整文案走 title。 */}
              <p
                className="line-clamp-2 text-v5-sm leading-4 text-admin-muted"
                title={t('aiWorkspace.preview.inspector.scopeHint')}
              >
                {t('aiWorkspace.preview.inspector.scopeHint')}
              </p>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              aria-label={t('aiWorkspace.preview.inspector.close')}
              title={t('aiWorkspace.preview.inspector.close')}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-admin-muted transition hover:bg-admin-surface-muted hover:text-admin"
              onClick={onClose}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </header>
        )}
        <div className={cn('min-h-0 flex-1 overflow-y-auto text-v5-base', embedded && 'text-v5-base')}>
          {/* 分區：面板默認只展開接入與參數；本輪執行 / Skills 收合（embedded 反之，見上方 state 註）。 */}
          <section className={cn('border-b border-admin-subtle', embedded ? 'p-3' : 'px-3.5 py-3')}>
            <button
              type="button"
              aria-expanded={traceOpen}
              className={cn('flex w-full items-center justify-between gap-2 text-left', traceOpen && 'mb-3')}
              onClick={() => setTraceOpen((value) => !value)}
            >
              <h4 className="flex min-w-0 items-center gap-1.5 text-v5-sm font-semibold text-admin">
                <span className="truncate">{t('aiWorkspace.preview.run.title')}</span>
                {/* 收合時仍能看到本輪在跑，不必展開才知道。 */}
                {trace.status === 'running' ? <RunLivePulse /> : null}
              </h4>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-admin-muted transition-transform duration-150 ${
                  traceOpen ? 'rotate-180' : ''
                }`}
                aria-hidden
              />
            </button>
            {traceOpen ? (
              <>
                <p className="mb-2 text-v5-sm text-admin-muted">
                  {t('aiWorkspace.preview.run.statusLabel')}
                  <span className="ml-1 text-admin">
                    {t(`aiWorkspace.preview.run.status.${trace.status}`)}
                  </span>
                  {trace.status === 'running' ? <RunLivePulse /> : null}
                </p>
                <p className="text-v5-sm text-admin-muted">
                  {t('aiWorkspace.preview.run.requestedModel')}
                  <span className="ml-1 break-all font-mono text-admin">
                    {requestedLabel || t('aiWorkspace.preview.run.notProvided')}
                  </span>
                </p>
                <p className="mb-2 text-v5-sm text-admin-muted">
                  {t('aiWorkspace.preview.run.actualModel')}
                  <span className="ml-1 break-all font-mono text-admin">
                    {servedLabel || t('aiWorkspace.preview.run.notProvided')}
                  </span>
                </p>
                {fellBack ? (
                  <p className="mb-2 text-v5-sm text-warning-emphasis">
                    {t('aiWorkspace.preview.run.servedModel', { model: servedLabel })}
                  </p>
                ) : null}
                <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.preview.run.skillsApplied')}</p>
                <p className="mb-2 break-all font-mono text-v5-sm text-admin">
                  {trace.skillsApplied.length
                    ? trace.skillsApplied.join(', ')
                    : t('aiWorkspace.preview.run.notProvided')}
                </p>
                {trace.skillsMissing.length ? (
                  <p className="mb-2 text-v5-sm text-warning-emphasis">
                    {t('aiWorkspace.preview.run.skillsMissing', { ids: trace.skillsMissing.join(', ') })}
                  </p>
                ) : null}
                {trace.thinking ? (
                  <>
                    <p className="flex items-center gap-1.5 text-v5-sm text-admin-muted">
                      {t('aiWorkspace.preview.run.thinking')}
                      <RunLivePulse />
                    </p>
                    <div className="mb-2 mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-admin-surface-muted px-2 py-1.5 text-v5-sm leading-5 text-admin-muted">
                      {trace.thinking}
                    </div>
                  </>
                ) : (
                  <RunThinkingPlaceholder />
                )}
                {hasSpanTree ? (
                  <>
                    <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.preview.run.spanTree')}</p>
                    <AiTraceSpanTree trace={trace.doneTrace!} />
                  </>
                ) : (
                  <>
                    <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.preview.run.tools')}</p>
                    {trace.tools.length === 0 ? (
                      <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.preview.run.noTools')}</p>
                    ) : (
                      <ul className="space-y-1">
                        {trace.tools.map((tool, index) => (
                          <li key={tool.toolCallId || tool.toolName} className="text-v5-sm">
                            <div className="flex justify-between gap-2">
                              <span className="flex min-w-0 items-center gap-1.5 truncate font-mono text-admin">
                                {embedded ? (
                                  <span className="shrink-0 text-admin-muted" aria-hidden>
                                    {index === trace.tools.length - 1 ? '└' : '├'}
                                  </span>
                                ) : null}
                                {tool.state === 'running' ? (
                                  <span
                                    className="inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-info"
                                    aria-hidden
                                  />
                                ) : null}
                                <span className="truncate">{tool.toolName}</span>
                              </span>
                              <span className={TOOL_STATE_CLASS[tool.state]}>
                                {t(`aiWorkspace.preview.run.toolState.${tool.state}`)}
                              </span>
                            </div>
                            {tool.summary ? (
                              <p className={cn('mt-0.5 truncate text-admin-muted', embedded && 'pl-4')}>
                                {t('aiWorkspace.preview.run.searchDetail', {
                                  query: tool.summary.query,
                                  count: tool.summary.hitCount,
                                })}
                              </p>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
                <p className="mt-2 text-v5-sm text-admin-muted">{t('aiWorkspace.preview.run.citations')}</p>
                {trace.citations.length === 0 ? (
                  <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.preview.run.notProvided')}</p>
                ) : (
                  <ul className="space-y-0.5">
                    {trace.citations.map((citation, index) => (
                      <li
                        key={`${citation.sourceId}-${citation.chunkIndex}-${index}`}
                        className="truncate text-v5-sm text-admin-muted"
                        title={citation.title || citation.sourceId}
                      >
                        <span className="font-mono text-admin">[{citation.cite ?? index + 1}]</span>{' '}
                        {citation.title || citation.sourceId}
                      </li>
                    ))}
                  </ul>
                )}
                {/* 誠實 Trace 說明兩種掛載都要有：embedded 的 traceNote 在 Playground 頭欄，
                    page variant（G3 寬面復用）沒有頭欄，須在 Inspector 內補齊，不能只剩摘要冒充完整 Trace。 */}
                <p role="note" className="mt-3 rounded-md border border-dashed border-admin px-2.5 py-2 text-v5-sm text-admin-muted">
                  {embedded ? null : <span className="mb-1 block">{t('studio.playground.traceNote')}</span>}
                  {hasSpanTree
                    ? t('studio.playground.traceTreeNote')
                    : t('studio.playground.traceFuture')}
                </p>
              </>
            ) : null}
          </section>

          <section className={cn('border-b border-admin-subtle', embedded ? 'p-3' : 'px-3.5 py-3')}>
            <button
              type="button"
              aria-expanded={paramsOpen}
              className={cn('flex w-full items-center justify-between gap-2 text-left', paramsOpen && 'mb-3')}
              onClick={() => setParamsOpen((value) => !value)}
            >
              <h4 className="min-w-0 truncate text-v5-sm font-semibold text-admin">
                {t('aiWorkspace.preview.inspector.debugParams')}
              </h4>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-admin-muted transition-transform duration-150 ${
                  paramsOpen ? 'rotate-180' : ''
                }`}
                aria-hidden
              />
            </button>
            {paramsOpen ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {(['CLI', 'KEY'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={mode === value}
                      className={
                        mode === value
                          ? 'rounded-lg bg-primary px-3 py-1.5 text-v5-sm font-medium text-primary-foreground'
                          : 'rounded-lg border border-admin bg-admin-surface px-3 py-1.5 text-v5-sm font-medium text-admin'
                      }
                      onClick={() => onChooseMode(value)}
                    >
                      {value === 'CLI' ? t('aiWorkspace.preview.modeCli') : t('aiWorkspace.preview.modeKey')}
                    </button>
                  ))}
                </div>
                {entries.length > 0 ? (
                  <label className="mt-3 flex flex-col gap-1.5 text-v5-sm text-admin-muted">
                    {t('aiWorkspace.preview.nextEntry')}
                    <Select
                      aria-label={t('aiWorkspace.preview.nextEntry')}
                      value={modelEntryId ?? ''}
                      onChange={(event) => onChooseEntry(event.target.value)}
                      className="w-full rounded-lg border border-admin bg-admin-surface px-2 py-1.5 text-v5-sm text-admin"
                    >
                      <option value="">{t('aiWorkspace.preview.entryDefault')}</option>
                      {entries.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.displayName}
                        </option>
                      ))}
                      {modelEntryId != null && !entryPicked ? (
                        <option value={modelEntryId}>{t('aiWorkspace.preview.entryUnavailable')}</option>
                      ) : null}
                    </Select>
                  </label>
                ) : null}
                <p className="mt-3 break-all text-v5-sm text-admin-muted">
                  {modelPending
                    ? t('aiWorkspace.loading')
                    : namedMissing
                      ? t('aiWorkspace.preview.errors.MODEL_ENTRY_UNAVAILABLE')
                      : activeModel
                        ? t('aiWorkspace.preview.using', { model: activeModel })
                        : t('aiWorkspace.preview.noEntry')}
                </p>
              </>
            ) : null}
          </section>

          <section className={cn('border-b border-admin-subtle', embedded ? 'p-3' : 'px-3.5 py-3')}>
            <button
              type="button"
              aria-expanded={skillsOpen}
              className={cn('flex w-full items-center justify-between gap-2 text-left', skillsOpen && 'mb-3')}
              onClick={() => setSkillsOpen((value) => !value)}
            >
              <h4 className="min-w-0 truncate text-v5-sm font-semibold text-admin">
                {t('aiWorkspace.preview.skills.title')}
                <span className="ml-1 font-normal text-admin-muted">· {t('aiWorkspace.preview.skills.roundOnly')}</span>
                {/* 收合時仍看得到本輪已勾數量。 */}
                {selectedSkills.length ? (
                  <span className="ml-1 font-normal text-admin-muted">· {selectedSkills.length}</span>
                ) : null}
              </h4>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-admin-muted transition-transform duration-150 ${
                  skillsOpen ? 'rotate-180' : ''
                }`}
                aria-hidden
              />
            </button>
            {skillsOpen ? (
              <>
                <p className="mb-2 text-v5-sm text-admin-muted">{t('aiWorkspace.preview.skills.hint')}</p>
                {skillsQuery.isPending ? (
                  <p className="text-admin-muted">{t('aiWorkspace.loading')}</p>
                ) : skillsQuery.isError ? (
                  <div className="text-danger-emphasis">
                    <p>{t('aiWorkspace.preview.skills.error')}</p>
                    <button type="button" className="mt-1 underline" onClick={() => void skillsQuery.refetch()}>
                      {t('aiWorkspace.retry')}
                    </button>
                  </div>
                ) : skillsQuery.data.length === 0 ? (
                  <p className="text-admin-muted">{t('aiWorkspace.preview.skills.empty')}</p>
                ) : (
                  <ul className="max-h-64 space-y-1.5 overflow-y-auto overscroll-contain pr-1">
                    {skillsQuery.data.map((skill) => (
                      <PreviewSkillRow
                        key={skill.id}
                        id={skill.id}
                        description={skill.description}
                        checked={selectedSkills.includes(skill.id)}
                        onToggle={() => onToggleSkill(skill.id)}
                      />
                    ))}
                  </ul>
                )}
              </>
            ) : null}
          </section>

          <PreviewMcpSection agentId={agentId} />

          <section className="border-b border-admin-subtle px-3.5 py-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h4 className="text-v5-sm font-semibold text-admin">{t('aiWorkspace.preview.todos.title')}</h4>
              {todos.length ? (
                <button type="button" className="text-v5-sm underline" onClick={onClearTodos}>
                  {t('aiWorkspace.preview.todos.clear')}
                </button>
              ) : null}
            </div>
            {todos.length === 0 ? (
              <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.preview.todos.empty')}</p>
            ) : (
              <ul className="space-y-1">
                {todos.map((todo) => (
                  <li key={todo.id} className="flex items-start justify-between gap-2 text-v5-sm">
                    <span className="min-w-0 break-words text-admin">{todo.title}</span>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 ${TODO_STATUS_CLASS[todo.status]}`}>
                      {t(`aiWorkspace.preview.todos.status.${todo.status}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-v5-sm text-admin-muted">{t('aiWorkspace.preview.todos.hint')}</p>
          </section>

          <section className="border-b border-admin-subtle px-3.5 py-3">
            <h4 className="mb-3 text-v5-sm font-semibold text-admin">{t('aiWorkspace.preview.run.usageTitle')}</h4>
            {trace.usage ? (
              <AiRunUsageLine usage={trace.usage} />
            ) : (
              <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.preview.run.notProvided')}</p>
            )}
          </section>

          <section className="px-3.5 py-3">
            <h4 className="mb-3 text-v5-sm font-semibold text-admin">
              {t('aiWorkspace.preview.inspector.mcpTodoLocation', { defaultValue: 'MCP / Todo / 定位' })}
            </h4>
            <label className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="block text-v5-base text-admin">
                  {t('aiWorkspace.preview.inspector.location.title')}
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="admin-switch mt-0.5"
                checked={locationStatus === 'on' || locationStatus === 'requesting'}
                onChange={(event) => onToggleLocation(event.target.checked)}
                aria-label={t('aiWorkspace.preview.inspector.location.title')}
              />
            </label>
            {locationStatus !== 'off' ? (
              <p
                className={`mt-2 text-v5-sm ${
                  locationStatus === 'failed' ? 'text-warning-emphasis' : 'text-admin-muted'
                }`}
                role={locationStatus === 'failed' ? 'alert' : 'status'}
              >
                {t(`aiWorkspace.preview.inspector.location.status.${locationStatus}`)}
              </p>
            ) : null}
          </section>
        </div>
      </aside>
    </>
  )
}
