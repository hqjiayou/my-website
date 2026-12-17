import { useQuery } from '@tanstack/react-query'
import { AlertCircle, ArrowLeft, Inbox, PanelRight } from 'lucide-react'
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
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['sites', agentId, 'ai', 'conversations', conversationId, 'traces'],
    queryFn: () => aiApi.listConversationTraces(agentId, conversationId),
  })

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
  const turns = (data ?? [])
    .map((item) => ({ ...item, trace: toAgentTrace(item.trace) }))
    .filter((item): item is { messageId: number; createdAt: string; trace: AiAgentTrace } => item.trace != null)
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
          className="rounded-md border border-admin bg-admin-surface px-3 py-2"
          data-testid="runs-trace-turn"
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

/**
 * Runs / 会话面板：真实数据源是 Conversations；详情可切到「Trace」逐轮看落库的 span 树（V4 FE-3c）。
 * variant=studio：对齐 prototype `.run-card` 密度（仅 Studio Runs）；default 保留平台会话页列表观感。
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
  const setSelectedId = (id: number | null) => patchParams({ id: id == null ? null : String(id) })
  const setDetailView = (view: DetailView) => patchParams({ view: view === 'trace' ? 'trace' : null })
  const setPageNum = (page: number) => patchParams({ page: page > 1 ? String(page) : null, id: null })

  // 切换 Agent 时清掉选中会话与页码，避免带着上一个 Agent 的会话 id 去查消息。
  const scopeAgentRef = useRef(agentId)
  useEffect(() => {
    if (scopeAgentRef.current === agentId) return
    scopeAgentRef.current = agentId
    patchParams({ page: null, id: null, view: null })
  }, [agentId, patchParams])

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['sites', agentId, 'ai', 'conversations', pageNum],
    queryFn: () => aiApi.listConversations(agentId, { pageNum, pageSize: PAGE_SIZE }),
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
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const showDetail = selectedId != null

  // 阶段 2.2：详情打开时 J / K 翻到下一条 / 上一条（当前页内；输入框内不响应）。
  useRecordStepper({
    enabled: showDetail,
    keys: records.map((item) => item.id),
    current: selectedId,
    onChange: (id) => setSelectedId(id),
  })

  const listBody = (() => {
    if (isPending) {
      if (studio) {
        return (
          <div className="grid gap-1.5">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="rounded-md border border-admin bg-admin-surface px-3 py-2">
                <div className="admin-skeleton h-3 w-2/3" />
                <div className="admin-skeleton mt-2 h-3 w-4/5" />
              </div>
            ))}
          </div>
        )
      }
      return (
        <ul>
          {Array.from({ length: 4 }, (_, index) => (
            <li key={index} className="border-b border-admin px-3.5 py-3 last:border-b-0">
              <div className="admin-skeleton h-3.5 w-3/4" />
              <div className="admin-skeleton mt-2 h-3 w-1/2" />
            </li>
          ))}
        </ul>
      )
    }
    if (isError) {
      return (
        <div className="flex flex-col items-center gap-2 px-3.5 py-8 text-center" role="alert">
          <AlertCircle className="h-5 w-5 text-admin-danger" aria-hidden />
          <p className="text-v5-base text-admin-danger">
            {error instanceof Error ? error.message : tCommon('table.error')}
          </p>
          <button type="button" onClick={() => void refetch()} className={adminGhostButtonClass}>
            {tCommon('table.retry')}
          </button>
        </div>
      )
    }
    if (records.length === 0) {
      return (
        <div className="flex flex-col items-center gap-2 px-3.5 py-8 text-center">
          <Inbox className="h-5 w-5 text-admin-muted" />
          <p className="text-v5-base text-admin-muted">{t('aiWorkspace.conversations.empty')}</p>
        </div>
      )
    }
    if (studio) {
      return (
        <ul className="grid gap-1.5">
          {records.map((item) => {
            const title = item.title?.trim() || t('aiWorkspace.conversations.untitled')
            const selectedCard = selectedId === item.id
            return (
              <li key={item.id}>
                <button
                  type="button"
                  data-testid="studio-run-card"
                  aria-pressed={selectedCard}
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    'admin-focus-ring grid w-full gap-1 rounded-md border border-admin bg-admin-surface px-3 py-2 text-left transition hover:bg-admin-surface-muted',
                    selectedCard && 'border-foreground/25 bg-admin-surface-muted',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 font-mono text-v5-sm text-admin">#{item.id}</span>
                    <SourceBadge source={item.source} />
                    <span className="ml-auto shrink-0 text-v5-sm tabular-nums text-admin-muted">
                      {formatListTime(item.lastMessageAt ?? item.createdAt) ?? '—'}
                    </span>
                  </div>
                  <p className="truncate text-v5-sm text-admin-muted">{title}</p>
                </button>
              </li>
            )
          })}
        </ul>
      )
    }
    return (
      <ul>
        {records.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => setSelectedId(item.id)}
              className={cn(
                'admin-focus-ring w-full border-b border-admin px-3.5 py-3 text-left transition last:border-b-0 hover:bg-admin-surface-muted',
                selectedId === item.id && 'admin-active-inset bg-primary/10',
              )}
            >
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 truncate text-v5-base font-medium text-admin">
                  {item.title?.trim() || t('aiWorkspace.conversations.untitled')}
                </p>
                <SourceBadge source={item.source} />
              </div>
              <p className="mt-1 flex items-center gap-2 text-v5-sm tabular-nums text-admin-muted">
                <span>{formatListTime(item.lastMessageAt ?? item.createdAt) ?? '—'}</span>
                <span className="font-mono">#{item.id}</span>
              </p>
            </button>
          </li>
        ))}
      </ul>
    )
  })()

  const pagination =
    total > PAGE_SIZE ? (
      <div
        className={cn(
          'flex shrink-0 items-center justify-between gap-2 px-3 py-2',
          studio ? 'border-t border-admin-subtle' : 'border-t border-admin',
        )}
      >
        <span className="text-v5-sm text-admin-muted">{tCommon('table.paginationTotal', { total })}</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={pageNum <= 1}
            onClick={() => setPageNum(pageNum - 1)}
            className={cn(adminGhostButtonClass, 'max-sm:min-h-11 disabled:opacity-40')}
          >
            {tCommon('table.prev')}
          </button>
          <span className="px-1 text-v5-sm tabular-nums text-admin-muted">
            {pageNum} / {totalPages}
          </span>
          <button
            type="button"
            disabled={pageNum >= totalPages}
            onClick={() => setPageNum(pageNum + 1)}
            className={cn(adminGhostButtonClass, 'max-sm:min-h-11 disabled:opacity-40')}
          >
            {tCommon('table.next')}
          </button>
        </div>
      </div>
    ) : null

  const detailContent = (
    <>
              <div
                className={cn(
                  'shrink-0 border-b border-admin-subtle px-3 py-2',
                  studio ? 'space-y-1.5' : 'space-y-2 border-admin px-4 py-3',
                )}
              >
                <div className="flex flex-wrap items-center gap-2">
                  {studio ? (
                    <button
                      type="button"
                      className={cn(adminGhostButtonClass, 'gap-1.5 max-sm:min-h-11 @[48rem]:hidden')}
                      onClick={() => setSelectedId(null)}
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
                      {t('aiWorkspace.conversations.backToList')}
                    </button>
                  ) : null}
                  {selected ? (
                    // basis-24：剩余宽不足一枚徽章时整组换行，而不是缩到 0 宽压在右侧按钮上（390 实测过）。
                    <div className="flex min-w-0 grow basis-24 flex-wrap items-center gap-x-2 gap-y-1 text-v5-sm text-admin-muted">
                      <span className="font-mono text-admin">#{selected.id}</span>
                      <SourceBadge source={selected.source} />
                      {studio ? null : (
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
                      onClick={() => openPlayground('trace')}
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

  // 阶段 2.1 / 2.2（平台对话记录，Langfuse 式）：V5 DataTable（行 36，<640 卡片）+ 右侧 560 SidePeek。
  // 关闭时焦点回到当前会话所在行（J / K 翻过之后也回到最后看的那一行）。
  const closeDetail = () => {
    const lastId = selectedId
    setSelectedId(null)
    window.requestAnimationFrame(() => {
      if (lastId == null) return
      tableRef.current?.querySelector<HTMLElement>(`tr[data-row-key="${lastId}"]`)?.focus()
    })
  }

  if (!studio) {
    const columns: DataTableColumnDef<AiConversationListItem>[] = [
      {
        id: 'title',
        header: t('aiWorkspace.conversations.columns.title'),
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
        id: 'source',
        header: t('aiWorkspace.conversations.columns.source'),
        headerClassName: 'w-28',
        cell: (item) => <SourceBadge source={item.source} />,
      },
      {
        id: 'user',
        header: t('aiWorkspace.conversations.columns.user'),
        headerClassName: 'w-56',
        cell: (item) => (
          <span className="whitespace-nowrap text-v5-sm text-v5-secondary">
            {item.agentUserId != null
              ? t('aiWorkspace.conversations.userLabel', { id: item.agentUserId })
              : t('aiWorkspace.conversations.previewNoUser')}
          </span>
        ),
      },
      {
        id: 'lastMessageAt',
        header: t('aiWorkspace.conversations.columns.lastMessageAt'),
        headerClassName: 'w-36',
        cell: (item) => (
          <span className="whitespace-nowrap text-v5-sm tabular-nums text-v5-secondary">
            {formatListTime(item.lastMessageAt) ?? '—'}
          </span>
        ),
      },
      {
        id: 'createdAt',
        header: t('aiWorkspace.conversations.columns.createdAt'),
        headerClassName: 'w-36',
        cell: (item) => (
          <span className="whitespace-nowrap text-v5-sm tabular-nums text-v5-secondary">
            {formatListTime(item.createdAt) ?? '—'}
          </span>
        ),
      },
    ]
    return (
      <div ref={tableRef} data-testid="conversations-workbench">
        <DataTable
          density="default"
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
          >
            <div className="-mx-5 -my-5 flex min-h-full flex-col" data-testid="conversation-peek">
              {detailContent}
            </div>
          </FormDialog>
        ) : null}
      </div>
    )
  }

  return (
    <div className="@container/runs flex h-full min-h-0 flex-col">
      <div
        className={cn(
          'grid min-h-0 flex-1 overflow-hidden',
          'grid-cols-1',
          '@[48rem]:grid-cols-[minmax(14rem,18rem)_minmax(0,1fr)]',
          studio
            ? 'gap-3'
            : 'rounded-xl border border-admin bg-admin-surface @[48rem]:gap-0',
        )}
      >
        {/* 左列：会话列表；窄屏选中后隐藏 */}
        <div
          className={cn(
            'flex h-full min-h-0 flex-col',
            !studio && 'border-admin @[48rem]:border-r',
            showDetail && 'hidden @[48rem]:flex',
          )}
        >
          {studio ? null : (
            <div className="flex shrink-0 items-baseline justify-between gap-2 border-b border-admin px-3.5 py-2.5">
              <h2 className="text-v5-base font-semibold text-admin">{t('aiWorkspace.conversations.listTitle')}</h2>
              <span className="text-v5-sm tabular-nums text-admin-muted">{total}</span>
            </div>
          )}
          <div className={cn('min-h-0 flex-1 overflow-y-auto', studio && 'pr-0.5')}>{listBody}</div>
          {/* studio：列表下一条诚实说明（对齐 prototype .future）；与 Workspace 顶栏 note 不叠放。 */}
          {studio ? (
            <p role="note" className="mt-2 shrink-0 text-v5-sm text-admin-muted">
              {t('studio.runs.note')}
            </p>
          ) : null}
          {pagination}
        </div>

        {/* 右列：消息流；窄屏未选中时隐藏 */}
        <div
          className={cn(
            'flex h-full min-h-0 flex-col',
            studio
              ? 'rounded-md border border-admin bg-admin-surface'
              : 'bg-card-muted/50',
            !showDetail && 'hidden @[48rem]:flex',
          )}
        >
          {!showDetail ? (
            <div className="m-auto flex max-w-sm flex-col items-center gap-2 px-4 text-center">
              <p className="text-v5-base text-admin-muted">{t('aiWorkspace.conversations.selectHint')}</p>
              {studio ? null : (
                <>
                  <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.conversations.noTraceHint')}</p>
                  <p role="note" className="text-v5-sm text-admin-muted">
                    {t('studio.runs.historicalTraceFuture')}
                  </p>
                </>
              )}
              {openPlayground ? (
                <button
                  type="button"
                  className={cn(adminSecondaryButtonSmClass, 'mt-1 gap-1.5')}
                  title={t('studio.runs.openPlaygroundHint')}
                  onClick={() => openPlayground('trace')}
                >
                  <PanelRight className="h-3.5 w-3.5" aria-hidden />
                  {t('studio.runs.openPlayground')}
                </button>
              ) : null}
            </div>
          ) : (
            detailContent
          )}
        </div>
      </div>
    </div>
  )
}
