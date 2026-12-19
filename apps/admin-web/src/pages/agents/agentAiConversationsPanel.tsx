import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Inbox, PanelRight } from 'lucide-react'
import { useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useOutletContext, useSearchParams } from 'react-router-dom'

import { aiApi } from '@/api/apps/aiApi'
import { DataTable, FormDialog } from '@/components/admin'
import type { DataTableColumnDef } from '@/components/admin/table'
import { adminGhostButtonClass, adminSecondaryButtonSmClass } from '@/components/admin/controls'
import { useRecordStepper } from '@/hooks/useRecordStepper'
import { cn } from '@/lib/cn'
import type { AiAgentTrace, AiConversationListItem } from '@/types/ai'

import conversationContract from '../../../design/kernel/contracts/conversation.json'

import { toAgentTrace } from './agentAiPreviewSse'
import { AiRunMetaSummary, AiTraceSpanTree } from './agentAiRunMeta'
import { isFailedAssistantTurn } from './failedTurn'
import type { AgentWorkspaceOutletContext } from './agentWorkspaceLayout'

const PAGE_SIZE = 20

function formatListTime(value: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function formatMessageTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

function formatFullTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

type DetailView = 'messages' | 'trace'

/** 跨轮 Trace（V4 FE-3c）：逐轮列出助手消息上真实落库的 trace；无 trace 的轮次不出现，不合成树。 */
function ConversationTraceList({
  agentId,
  conversationId,
  source,
}: {
  agentId: number
  conversationId: number
  source: AiConversationListItem['source'] | null
}) {
  const { t } = useTranslation('sites')
  const { t: tCommon } = useTranslation('common')
  // 阶段 2.3：Preview（树 + 瀑布条 + 摘录）/ JSON（原始 trace）切换，进 URL ?trace=json
  const [params, setParams] = useSearchParams()
  const traceMode: 'preview' | 'json' = params.get('trace') === 'json' ? 'json' : 'preview'
  const setTraceMode = (mode: 'preview' | 'json') =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (mode === 'json') next.set('trace', 'json')
        else next.delete('trace')
        return next
      },
      { replace: true },
    )
  // 深鏈定位（#298 UoW-2）：?messageId= 高亮並捲到該失敗輪次。
  const highlightMessageId = Number(params.get('messageId')) || null
  const highlightRef = useRef<HTMLLIElement>(null)
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['sites', agentId, 'ai', 'conversations', conversationId, 'traces'],
    queryFn: () => aiApi.listConversationTraces(agentId, conversationId),
  })

  const turns = (data ?? [])
    .map((item) => ({ ...item, trace: toAgentTrace(item.trace) }))
    .filter((item): item is { messageId: number; createdAt: string; trace: AiAgentTrace } => item.trace != null)
  useEffect(() => {
    if (highlightMessageId != null) {
      highlightRef.current?.scrollIntoView({ block: 'center' })
    }
  }, [highlightMessageId, turns.length])
  if (isPending) return <p className="m-auto px-4 text-v5-base text-admin-muted">{t('aiWorkspace.loading')}</p>
  if (isError) {
    return (
      <div className="m-auto flex flex-col items-center gap-2 px-4 py-8 text-center" role="alert">
        <AlertCircle className="h-5 w-5 text-admin-danger" aria-hidden />
        <p className="text-v5-base text-admin-danger">{t('aiWorkspace.conversations.tracesError')}</p>
        {error instanceof Error ? <p className="max-w-sm break-words text-v5-sm text-admin-muted">{error.message}</p> : null}
        <button type="button" onClick={() => void refetch()} className={adminGhostButtonClass}>
          {tCommon('table.retry')}
        </button>
      </div>
    )
  }
  if (turns.length === 0) {
    return (
      <div className="m-auto flex flex-col items-center gap-2 px-4 py-8 text-center" data-testid="runs-trace-empty">
        <Inbox className="h-5 w-5 text-admin-muted" />
        <p className="text-v5-base text-admin-muted">{t('aiWorkspace.conversations.tracesEmpty')}</p>
      </div>
    )
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex shrink-0 items-center justify-end px-3 pt-3">
      <div className="inline-flex rounded-v5-sm border border-v5-border p-0.5" role="group" aria-label={t('aiWorkspace.conversations.traceMode')}>
        {(['preview', 'json'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={traceMode === mode}
            data-testid={`runs-trace-mode-${mode}`}
            onClick={() => setTraceMode(mode)}
            className={cn(
              'admin-focus-ring h-6 rounded-v5-xs px-2 text-v5-sm font-medium transition',
              traceMode === mode ? 'bg-v5-selected text-v5-text' : 'text-v5-secondary hover:text-v5-text',
            )}
          >
            {mode === 'preview' ? t('aiWorkspace.conversations.tracePreview') : 'JSON'}
          </button>
        ))}
      </div>
    </div>
    <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" data-testid="runs-trace-list">
      {source === 'PORTAL' ? (
        // V4 BE-1b / FE-3d：Portal 只落结构与时钟，明示无 I/O，避免误以为"漏了"。
        <li role="note" className="text-v5-sm text-admin-muted" data-testid="runs-trace-portal-note">
          {t('aiWorkspace.conversations.portalTraceNote')}
        </li>
      ) : null}
      {turns.map((turn, index) => (
        <li
          key={turn.messageId}
          ref={turn.messageId === highlightMessageId ? highlightRef : undefined}
          className={cn(
            'rounded-md border border-admin bg-admin-surface px-3 py-2',
            turn.messageId === highlightMessageId && 'border-v5-danger shadow-[0_0_0_1px_var(--v5-danger)]',
          )}
          data-testid="runs-trace-turn"
          data-message-id={turn.messageId}
          data-highlighted={turn.messageId === highlightMessageId || undefined}
        >
          <p className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-v5-sm text-admin-muted">
            <span className="font-medium text-admin">{t('aiWorkspace.conversations.turnLabel', { n: index + 1 })}</span>
            <span>{t(`aiWorkspace.preview.run.status.${turn.trace.status}`)}</span>
            {turn.trace.durationMs != null ? <span className="tabular-nums">{turn.trace.durationMs} ms</span> : null}
            <span className="tabular-nums">{formatMessageTime(turn.createdAt)}</span>
          </p>
          {traceMode === 'json' ? (
            <pre
              className="max-h-80 overflow-auto rounded-v5-sm bg-v5-hover px-3 py-2 font-mono text-v5-label leading-5 text-v5-text"
              data-testid="runs-trace-json"
            >
              {JSON.stringify(turn.trace, null, 2)}
            </pre>
          ) : (
            <AiTraceSpanTree trace={turn.trace} waterfall />
          )}
        </li>
      ))}
    </ol>
    </div>
  )
}

/** 预览会话（管理员在后台试聊）与用户端会话来源不同，用色区分，避免混读。 */
function SourceBadge({ source }: { source: AiConversationListItem['source'] }) {
  const { t } = useTranslation('sites')
  const isPreview = source === 'ADMIN_PREVIEW'
  return (
    <span
      className={cn(
        'shrink-0 rounded-md px-1.5 py-0.5 text-v5-sm font-medium',
        isPreview ? 'bg-info-muted text-info-emphasis' : 'bg-admin-surface-muted text-admin-muted',
      )}
    >
      {isPreview ? t('aiWorkspace.conversations.sourcePreview') : t('aiWorkspace.conversations.sourcePortal')}
    </span>
  )
}

/** 最近一輪狀態徽章：trace.status 原值映射；缺失顯示未知，不合成成功。 */
function LastRunStatusBadge({ status }: { status: string | null | undefined }) {
  const { t } = useTranslation('sites')
  if (!status) {
    return <span className="text-v5-sm text-v5-tertiary">{t('aiWorkspace.conversations.unknownValue')}</span>
  }
  const known = ['completed', 'error', 'cancelled', 'interrupted', 'running'].includes(status)
  return (
    <span
      data-run-status={status}
      className={cn(
        'inline-flex shrink-0 rounded-md px-1.5 py-0.5 text-v5-sm font-medium',
        status === 'completed' && 'bg-success-muted text-success-emphasis',
        status === 'error' && 'bg-danger-muted text-danger-emphasis',
        (status === 'cancelled' || status === 'interrupted') && 'bg-warning-muted text-warning-emphasis',
        status === 'running' && 'bg-info-muted text-info-emphasis',
        !known && 'bg-admin-surface-muted text-admin-muted',
      )}
    >
      {known ? t(`aiWorkspace.preview.run.status.${status}`) : status}
    </span>
  )
}

function formatDurationMs(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return null
  if (value < 1000) return `${value} ms`
  return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)} s`
}

/**
 * Runs / 会话面板：真实数据源是 Conversations；详情可切到「Trace」逐轮看落库的 span 树（V4 FE-3c）。
 * 阶段 2.1 / 2.2：平台对话记录与 Studio Runs 共用 V5 DataTable + 560 SidePeek；studio 只多「打开试跑」与表下说明。
 */
export function AgentAiConversationsPanel({
  agentId,
  variant = 'default',
}: {
  agentId: number
  variant?: 'default' | 'studio'
}) {
  const { t } = useTranslation('sites')
  const { t: tCommon } = useTranslation('common')
  // 平台 /ai/conversations 无 Studio outlet；不可硬解构 openPlayground。
  const workspace = useOutletContext<AgentWorkspaceOutletContext | null>()
  const openPlayground = workspace?.openPlayground
  // 阶段 2.1 / 2.2：页码、选中会话、详情视图同步到 URL（?page=&id=&view=），刷新 / 后退 / 分享链接都能还原（§11.7）。
  const [params, setParams] = useSearchParams()
  const pageNum = Math.max(1, Number(params.get('page')) || 1)
  const rawId = Number(params.get('id'))
  const selectedId = Number.isInteger(rawId) && rawId > 0 ? rawId : null
  const detailView: DetailView = params.get('view') === 'trace' ? 'trace' : 'messages'
  const studio = variant === 'studio'
  const tableRef = useRef<HTMLDivElement>(null)

  const patchParams = useCallback(
    (patch: Record<string, string | null>) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [key, value] of Object.entries(patch)) {
            if (value == null || value === '') next.delete(key)
            else next.set(key, value)
          }
          return next
        },
        { replace: true },
      ),
    [setParams],
  )
  const setSelectedId = (id: number | null) =>
    patchParams({ id: id == null ? null : String(id), messageId: null })
  const setDetailView = (view: DetailView) => patchParams({ view: view === 'trace' ? 'trace' : null })
  const setPageNum = (page: number) =>
    patchParams({ page: page > 1 ? String(page) : null, id: null, messageId: null })

  // 切换 Agent 时清掉选中会话与页码，避免带着上一个 Agent 的会话 id 去查消息。
  const scopeAgentRef = useRef(agentId)
  useEffect(() => {
    if (scopeAgentRef.current === agentId) return
    scopeAgentRef.current = agentId
    patchParams({ page: null, id: null, view: null, messageId: null })
  }, [agentId, patchParams])

  // 分面（#295）：source/range 进 URL，刷新保留；range 换算 startTime
  const facetSource = params.get('source')
  const facetRange = params.get('range')
  const facetUserId = Number(params.get('userId')) || undefined
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['sites', agentId, 'ai', 'conversations', pageNum, facetSource, facetRange, facetUserId],
    queryFn: () =>
      aiApi.listConversations(agentId, {
        pageNum,
        pageSize: PAGE_SIZE,
        source: facetSource ?? undefined,
        userId: facetUserId,
        startTime:
          facetRange === 'today'
            ? new Date(new Date().setHours(0, 0, 0, 0)).toISOString()
            : facetRange === '7d'
              ? new Date(Date.now() - 7 * 24 * 3600_000).toISOString()
              : undefined,
      }),
  })

  const {
    data: messages,
    isPending: messagesPending,
    isError: messagesError,
    error: messagesErrorValue,
    refetch: refetchMessages,
  } = useQuery({
    queryKey: ['sites', agentId, 'ai', 'conversations', selectedId, 'messages'],
    queryFn: () => aiApi.listConversationMessages(agentId, selectedId!),
    enabled: selectedId != null && detailView === 'messages',
  })

  const records = data?.records ?? []
  const selected = records.find((item) => item.id === selectedId) ?? null
  const total = data?.total ?? 0
  const showDetail = selectedId != null

  // 阶段 2.2：详情打开时 J / K 翻到下一条 / 上一条（当前页内；输入框内不响应）。
  useRecordStepper({
    enabled: showDetail,
    keys: records.map((item) => item.id),
    current: selectedId,
    onChange: (id) => setSelectedId(id),
  })

  const detailContent = (
    <>
              <div
                className={cn(
                  'shrink-0 border-b border-admin-subtle px-3 py-2',
                  'space-y-2 px-4 py-3',
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  {selected ? (
                    // basis-24：剩余宽不足一枚徽章时整组换行，而不是缩到 0 宽压在右侧按钮上（390 实测过）。
                    <div className="flex min-w-0 grow basis-24 flex-wrap items-center gap-x-2 gap-y-1 text-v5-sm text-admin-muted">
                      <span className="font-mono text-admin">#{selected.id}</span>
                      <SourceBadge source={selected.source} />
                      {(
                        <>
                          <span>
                            {selected.agentUserId != null
                              ? t('aiWorkspace.conversations.userLabel', { id: selected.agentUserId })
                              : t('aiWorkspace.conversations.previewNoUser')}
                          </span>
                          <span className="tabular-nums">
                            {t('aiWorkspace.conversations.createdAt', { time: formatFullTime(selected.createdAt) })}
                          </span>
                          {selected.lastMessageAt ? (
                            <span className="tabular-nums">
                              {t('aiWorkspace.conversations.lastMessageAt', {
                                time: formatFullTime(selected.lastMessageAt),
                              })}
                            </span>
                          ) : null}
                        </>
                      )}
                    </div>
                  ) : null}
                  {openPlayground ? (
                    <button
                      type="button"
                      className={cn(adminSecondaryButtonSmClass, 'ml-auto gap-1.5 max-sm:min-h-11')}
                      title={t('studio.runs.openPlaygroundHint')}
                      onClick={() => {
                        // SidePeek 是模态层：先关掉再打开试跑，免得试跑面板被压在遮罩下。
                        setSelectedId(null)
                        openPlayground('trace')
                      }}
                    >
                      <PanelRight className="h-3.5 w-3.5" aria-hidden />
                      {t('studio.runs.openPlayground')}
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    className="inline-flex rounded-md border border-admin p-0.5"
                    role="group"
                    aria-label={t('aiWorkspace.conversations.detailView')}
                  >
                    {(['messages', 'trace'] as const).map((view) => (
                      <button
                        key={view}
                        type="button"
                        aria-pressed={detailView === view}
                        data-testid={`runs-view-${view}`}
                        onClick={() => setDetailView(view)}
                        className={cn(
                          'admin-focus-ring rounded px-2 py-0.5 text-v5-sm font-medium transition max-sm:min-h-11',
                          detailView === view
                            ? 'bg-admin-surface-muted text-admin'
                            : 'text-admin-muted hover:text-admin',
                        )}
                      >
                        {view === 'messages'
                          ? t('aiWorkspace.conversations.viewMessages')
                          : t('aiWorkspace.conversations.viewTrace')}
                      </button>
                    ))}
                  </div>
                  <p role="note" className="min-w-0 flex-1 basis-48 text-v5-sm text-admin-muted">
                    {t('studio.runs.historicalTraceFuture')}
                  </p>
                </div>
              </div>
              {detailView === 'trace' && selectedId != null ? (
                <ConversationTraceList agentId={agentId} conversationId={selectedId} source={selected?.source ?? null} />
              ) : messagesPending ? (
                <p className="m-auto px-4 text-v5-base text-admin-muted">{t('aiWorkspace.loading')}</p>
              ) : messagesError ? (
                <div className="m-auto flex flex-col items-center gap-2 px-4 py-8 text-center" role="alert">
                  <AlertCircle className="h-5 w-5 text-admin-danger" aria-hidden />
                  <p className="text-v5-base text-admin-danger">{t('aiWorkspace.conversations.messagesError')}</p>
                  {messagesErrorValue instanceof Error ? (
                    <p className="max-w-sm break-words text-v5-sm text-admin-muted">{messagesErrorValue.message}</p>
                  ) : null}
                  <button type="button" onClick={() => void refetchMessages()} className={adminGhostButtonClass}>
                    {tCommon('table.retry')}
                  </button>
                </div>
              ) : (messages ?? []).length === 0 ? (
                <div className="m-auto flex flex-col items-center gap-2 px-4 py-8 text-center">
                  <Inbox className="h-5 w-5 text-admin-muted" />
                  <p className="text-v5-base text-admin-muted">{t('aiWorkspace.conversations.messagesEmpty')}</p>
                </div>
              ) : (
                <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
                  {(messages ?? []).map((item) => {
                    const isUser = item.role === 'USER'
                    return (
                      <li
                        key={item.id}
                        className={cn(
                          'flex flex-col',
                          isUser ? 'ml-auto max-w-[min(36rem,78%)] items-end' : 'mr-auto items-start',
                          // 助手气泡带运行元信息：studio 下放宽到整列，免得元信息在窄屏被 78% 挤成长条。
                          !isUser && (studio ? 'max-w-full' : 'max-w-[min(36rem,78%)]'),
                        )}
                      >
                        <p
                          className={cn(
                            'mb-1 flex items-center gap-1.5 text-v5-sm font-medium text-admin-muted',
                            isUser && 'justify-end',
                          )}
                        >
                          <span>
                            {item.role === 'USER'
                              ? t('aiWorkspace.conversations.roleUser')
                              : t('aiWorkspace.conversations.roleAssistant')}
                          </span>
                          <span className="tabular-nums">{formatMessageTime(item.createdAt)}</span>
                        </p>
                        <div
                          className={cn(
                            'w-fit max-w-full rounded-2xl px-3.5 py-2.5 text-v5-base leading-relaxed',
                            isUser
                              ? 'rounded-br-md bg-admin-primary text-admin-on-primary'
                              : 'rounded-bl-md border border-admin bg-admin-surface',
                          )}
                        >
                          {isFailedAssistantTurn(item) ? (
                            <p className="italic text-admin-muted" data-failed-turn>
                              {t('aiWorkspace.conversations.failedTurn')}
                            </p>
                          ) : (
                            <p className={cn('whitespace-pre-wrap break-words', isUser && 'text-left')}>{item.content}</p>
                          )}
                        </div>
                        {item.role === 'ASSISTANT' ? (
                          item.agentMeta ? (
                            <AiRunMetaSummary meta={item.agentMeta} />
                          ) : (
                            <p className="mt-1 text-v5-sm leading-4 text-admin-muted">
                              {t('aiWorkspace.conversations.noRunMeta')}
                            </p>
                          )
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              )}
    </>
  )

  // 阶段 2.1 / 2.2（平台对话记录 + Studio Runs，Langfuse 式）：V5 DataTable（G4-B 行 44，<640 卡片）+ 右侧 560 SidePeek。
  // 关闭时焦点回到最后查看的那一行（J / K 翻过之后不再和 FormDialog 默认还原竞争）。
  const lastViewedIdRef = useRef<number | null>(selectedId)
  useEffect(() => {
    if (selectedId != null) lastViewedIdRef.current = selectedId
  }, [selectedId])
  const closeDetail = () => setSelectedId(null)

  {
    const allColumns: DataTableColumnDef<AiConversationListItem>[] = [
      {
        id: 'title',
        header: t('aiWorkspace.conversations.columns.title'),
        headerClassName: 'w-[20%]',
        cell: (item) => (
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-v5-base text-v5-text">
              {item.title?.trim() || t('aiWorkspace.conversations.untitled')}
            </span>
            <span className="shrink-0 font-mono text-v5-sm text-v5-tertiary">#{item.id}</span>
          </span>
        ),
      },
      {
        id: 'agent',
        header: t('aiWorkspace.conversations.columns.agent'),
        headerClassName: 'w-[11%]',
        cell: (item) => (
          <span className="block truncate text-v5-sm text-v5-secondary" title={item.agentName ?? undefined}>
            {item.agentName?.trim() || t('aiWorkspace.conversations.unknownValue')}
          </span>
        ),
      },
      {
        id: 'status',
        header: t('aiWorkspace.conversations.columns.status'),
        headerClassName: 'w-[9%]',
        cell: (item) => <LastRunStatusBadge status={item.lastRunStatus} />,
      },
      {
        id: 'duration',
        header: t('aiWorkspace.conversations.columns.duration'),
        headerClassName: 'w-[8%]',
        cell: (item) => (
          <span className="whitespace-nowrap text-v5-sm tabular-nums text-v5-secondary">
            {formatDurationMs(item.lastDurationMs) ?? t('aiWorkspace.conversations.unknownValue')}
          </span>
        ),
      },
      {
        id: 'model',
        header: t('aiWorkspace.conversations.columns.model'),
        headerClassName: 'w-[13%]',
        cell: (item) => (
          <span className="block truncate font-mono text-v5-sm text-v5-secondary" title={item.lastModel ?? undefined}>
            {item.lastModel?.trim() || t('aiWorkspace.conversations.unknownValue')}
          </span>
        ),
      },
      {
        id: 'source',
        header: t('aiWorkspace.conversations.columns.source'),
        headerClassName: 'w-[9%]',
        cell: (item) => <SourceBadge source={item.source} />,
      },
      {
        id: 'user',
        header: t('aiWorkspace.conversations.columns.user'),
        headerClassName: 'w-[13%]',
        cell: (item) => (
          <span className="block truncate text-v5-sm text-v5-secondary">
            {item.agentUserId != null
              ? t('aiWorkspace.conversations.userLabel', { id: item.agentUserId })
              : t('aiWorkspace.conversations.previewNoUser')}
          </span>
        ),
      },
      {
        id: 'lastMessageAt',
        header: t('aiWorkspace.conversations.columns.lastMessageAt'),
        headerClassName: 'w-[9%]',
        cell: (item) => (
          <span className="block truncate text-v5-sm tabular-nums text-v5-secondary">
            {formatListTime(item.lastMessageAt) ?? '—'}
          </span>
        ),
      },
      {
        id: 'createdAt',
        header: t('aiWorkspace.conversations.columns.createdAt'),
        headerClassName: 'w-[8%]',
        cell: (item) => (
          <span className="block truncate text-v5-sm tabular-nums text-v5-secondary">
            {formatListTime(item.createdAt) ?? '—'}
          </span>
        ),
      },
    ]
    // G4 全寬關鍵列全保留（含 Studio 的 Agent 列）；列寬用百分比合計 100%，
    // fixed-layout 下標題列永遠有份額——舊固定 px 總寬超主區時標題被擠成 0（1280 實測 hidden）。
    const columns = allColumns
    return (
      <div ref={tableRef} data-testid={studio ? 'studio-runs-workbench' : 'conversations-workbench'}>
        {/* V6 契約同源：分面 chip 由 contract 生成；pending 時 disabled 不假篩選 */}
        <div className="mb-2 flex flex-wrap gap-1.5" data-conversation-facets>
          {conversationContract.facets.map((facet) => {
            const active =
              facet.param === 'source'
                ? facetSource
                : facet.param === 'timeRange'
                  ? facetRange
                  : facetUserId
                    ? String(facetUserId)
                    : null
            const cycle = () => {
              if (facet.param === 'source') {
                const next =
                  facetSource === 'PORTAL' ? 'ADMIN_PREVIEW' : facetSource === 'ADMIN_PREVIEW' ? null : 'PORTAL'
                patchParams({ source: next, page: null, id: null })
              } else if (facet.param === 'timeRange') {
                const next = facetRange === 'today' ? '7d' : facetRange === '7d' ? null : 'today'
                patchParams({ range: next, page: null, id: null })
              } else if (facetUserId) {
                patchParams({ userId: null, page: null, id: null })
              }
            }
            return (
              <button
                key={facet.param}
                type="button"
                disabled={facet.backend === 'pending'}
                aria-pressed={active != null}
                onClick={cycle}
                className={
                  active
                    ? 'h-v5-sm rounded-full border border-v5-accent px-2.5 text-v5-sm font-medium text-v5-accent'
                    : 'h-v5-sm rounded-full border border-v5-border px-2.5 text-v5-sm text-v5-secondary hover:bg-v5-hover disabled:cursor-not-allowed disabled:text-v5-disabled'
                }
                data-facet={facet.param}
                data-facet-backend={facet.backend}
                data-facet-active={active ?? ''}
              >
                {t(facet.labelKey)}
                {active ? `：${active}` : ''}
              </button>
            )
          })}
        </div>
        <DataTable
          density="comfortable"
          columns={columns}
          data={records}
          rowKey={(item) => item.id}
          isLoading={isPending}
          isError={isError}
          errorMessage={error instanceof Error ? error.message : undefined}
          onRetry={() => void refetch()}
          emptyMessage={t('aiWorkspace.conversations.empty')}
          emptyDescription={t('aiWorkspace.conversations.emptyDescription')}
          onRowClick={(item) => setSelectedId(item.id)}
          pagination={{ page: pageNum, pageSize: PAGE_SIZE, total, onPageChange: setPageNum }}
        />
        {/* studio：表下一条诚实说明（对齐 prototype .future）。 */}
        {studio ? (
          <p role="note" className="mt-2 text-v5-sm text-v5-secondary">
            {t('studio.runs.note')}
          </p>
        ) : null}
        {showDetail ? (
          <FormDialog
            placement="end"
            title={
              selected
                ? selected.title?.trim() || t('aiWorkspace.conversations.untitled')
                : t('aiWorkspace.conversations.detailTitle', { id: selectedId })
            }
            description={t('aiWorkspace.conversations.stepHint')}
            closeLabel={t('create.close')}
            onClose={closeDetail}
            onCloseAutoFocus={(event) => {
              const id = lastViewedIdRef.current
              const row = id != null ? tableRef.current?.querySelector<HTMLElement>(`tr[data-row-key="${id}"]`) : null
              if (row) {
                event.preventDefault()
                row.focus()
              }
            }}
          >
            <div className="-mx-5 -my-5 flex min-h-full flex-col" data-testid="conversation-peek">
              {detailContent}
            </div>
          </FormDialog>
        ) : null}
      </div>
    )
  }
}
