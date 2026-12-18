/**
 * V6 值班台 · 需要你（Attention Inbox）。
 * 落點從 Agent 列表變處置隊列：系統推送，人只做判斷。
 * #299 G3-B：左隊列（約 60px/行）+ 右證據 master-detail；篩選與選中態入 URL。
 * 鍵盤流 J/K/A/R/X/Enter；輸入框、IME 組字與 Dialog 內不觸發單鍵。
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { aiPlatformApi } from '@/api'
import { FilterTabs } from '@/components/admin/filterTabs'
import { AdminPageHeader } from '@/components/admin/adminPageHeader'
import { v5GhostButtonClass, v5SecondaryButtonClass } from '@/components/admin/v5Controls'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'

import { AgentSelfReportSection } from './agentSelfReport'
import { AttentionEvidencePanel, AttentionQueueRow } from './attentionCard'
import { useInboxAccess } from './inboxAccess'
import { INBOX_QUERY_KEY, type AttentionItem, type AttentionKind } from './inboxSources'
import { dismissItem, loadDismissedIds, syncDispositionsFromBackend, undismissItem } from './inboxStore'

type InboxFilter = 'all' | AttentionKind

const FILTERS: InboxFilter[] = ['all', 'failed-run', 'experience', 'eval-regression']
const touchButtonClass = 'max-sm:min-h-11 max-sm:px-3'

function parseFilter(value: string | null): InboxFilter {
  return FILTERS.includes(value as InboxFilter) ? (value as InboxFilter) : 'all'
}

export function InboxPage() {
  const { t } = useTranslation('inbox')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const showDismissed = searchParams.get('view') === 'dismissed'
  const filter = parseFilter(searchParams.get('kind'))
  const requestedItemId = searchParams.get('item')

  const inboxAccess = useInboxAccess()
  const query = useQuery({
    queryKey: inboxAccess.queryKey,
    queryFn: inboxAccess.queryFn,
    enabled: inboxAccess.canEnter,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })

  const landing = useAdminPreferencesStore((st) => st.preferences.landing)
  const setPreferences = useAdminPreferencesStore((st) => st.setPreferences)
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => loadDismissedIds())
  // 跨設備處置同步（審查 M1）：掛載時拉後端處置合併進本地
  useEffect(() => {
    void syncDispositionsFromBackend().then(() => setDismissedIds(loadDismissedIds()))
  }, [])
  const [disposingId, setDisposingId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const updateParams = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          mutate(next)
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const selectItem = useCallback(
    (item: AttentionItem | null) => {
      updateParams((params) => {
        if (item) params.set('item', item.id)
        else params.delete('item')
      })
    },
    [updateParams],
  )

  const allItems = useMemo(() => query.data?.items ?? [], [query.data])
  const baseQueue = useMemo(
    () => allItems.filter((i) => (showDismissed ? dismissedIds.has(i.id) : !dismissedIds.has(i.id))),
    [allItems, dismissedIds, showDismissed],
  )
  const queue = useMemo(
    () => (filter === 'all' ? baseQueue : baseQueue.filter((i) => i.kind === filter)),
    [baseQueue, filter],
  )
  const filterCounts = useMemo<Record<InboxFilter, number>>(
    () => ({
      all: baseQueue.length,
      'failed-run': baseQueue.filter((i) => i.kind === 'failed-run').length,
      experience: baseQueue.filter((i) => i.kind === 'experience').length,
      'eval-regression': baseQueue.filter((i) => i.kind === 'eval-regression').length,
    }),
    [baseQueue],
  )
  const dismissedCount = allItems.filter((i) => dismissedIds.has(i.id)).length
  const requestedIndex = queue.findIndex((i) => i.id === requestedItemId)
  const selectedIndex = requestedIndex >= 0 ? requestedIndex : 0
  const selected = queue[selectedIndex] ?? null
  const sourceErrors = query.data?.sourceErrors ?? []
  const unknownSources = query.data?.unknownSources ?? []
  const hasSourceErrors = sourceErrors.length > 0
  const hasUnknownSources = unknownSources.length > 0
  // 無權未知或讀取失敗都使隊列不完整：空隊列不得宣稱全部正常。
  const queueIncomplete = hasSourceErrors || hasUnknownSources

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY })
  }, [queryClient])

  const nextAfterRemoval = useCallback(
    (item: AttentionItem) => {
      const index = queue.findIndex((i) => i.id === item.id)
      return queue[index + 1] ?? queue[index - 1] ?? null
    },
    [queue],
  )

  const restoreWithFeedback = useCallback(
    async (item: AttentionItem, selectNext: boolean) => {
      const next = nextAfterRemoval(item)
      const synced = await undismissItem(item.id, { sync: inboxAccess.canDispose })
      setDismissedIds(loadDismissedIds())
      selectItem(selectNext ? next : item)
      if (!inboxAccess.canDispose) toast(t('toast.restoredLocal'))
      else if (!synced) toast.error(t('toast.restoredUnsaved'))
      else toast(t('toast.restored'))
    },
    [inboxAccess.canDispose, nextAfterRemoval, selectItem, t],
  )

  const localDismiss = useCallback(
    async (item: AttentionItem, snoozeDays = 0) => {
      const next = nextAfterRemoval(item)
      const synced = await dismissItem(item.id, snoozeDays, {
        sync: inboxAccess.canDispose,
      })
      setDismissedIds(loadDismissedIds())
      if (!showDismissed) selectItem(next)
      const undo = {
        label: t('toast.undo'),
        onClick: () => void restoreWithFeedback(item, false),
      }
      if (!inboxAccess.canDispose) toast(t('toast.dismissedLocal'), { action: undo })
      else if (!synced) toast.error(t('toast.dismissedUnsaved'), { action: undo })
      else toast(t('toast.dismissed'), { action: undo })
    },
    [inboxAccess.canDispose, nextAfterRemoval, restoreWithFeedback, selectItem, showDismissed, t],
  )

  const restoreItem = useCallback(
    (item: AttentionItem) => void restoreWithFeedback(item, true),
    [restoreWithFeedback],
  )

  const dispose = useCallback(
    async (item: AttentionItem, action: 'primary' | 'secondary') => {
      if (disposingId) return
      if (item.kind === 'failed-run') {
        if (action === 'primary' && item.agentId != null) {
          // 精確深鏈（#298 UoW-2）：直達會話 + 失敗輪次 Trace；返回靠歷史棧保留隊列狀態。
          const qs = new URLSearchParams()
          if (item.conversationId != null) qs.set('id', String(item.conversationId))
          qs.set('view', 'trace')
          if (item.failedMessageId != null) qs.set('messageId', String(item.failedMessageId))
          navigate(`${ROUTES.apps.agentRuns(item.agentId)}?${qs.toString()}`)
        } else {
          void localDismiss(item)
        }
        return
      }
      if (item.kind === 'eval-regression') {
        if (action === 'primary')
          navigate(
            item.reportName
              ? `${ROUTES.ai.harnessLab}?report=${encodeURIComponent(item.reportName)}`
              : ROUTES.ai.harnessLab,
          )
        else void localDismiss(item, 7)
        return
      }
      // experience：批准 / 駁回走真 API
      const lessonId = item.lesson?.id
      if (lessonId == null) return
      const next = nextAfterRemoval(item)
      setDisposingId(item.id)
      try {
        if (action === 'primary') {
          await aiPlatformApi.approveExperienceLesson(lessonId, {})
          toast(t('toast.approved'), {
            action: {
              label: t('toast.undo'),
              onClick: () => {
                void aiPlatformApi.disableExperienceLesson(lessonId).then(refresh)
              },
            },
          })
        } else {
          await aiPlatformApi.rejectExperienceLesson(lessonId)
          toast(t('toast.rejected'))
        }
        selectItem(next)
        refresh()
      } catch {
        toast.error(t('toast.failed'))
      } finally {
        setDisposingId(null)
      }
    },
    [disposingId, localDismiss, navigate, nextAfterRemoval, refresh, selectItem, t],
  )

  const changeFilter = useCallback(
    (nextFilter: InboxFilter) => {
      const nextQueue =
        nextFilter === 'all' ? baseQueue : baseQueue.filter((i) => i.kind === nextFilter)
      updateParams((params) => {
        if (nextFilter === 'all') params.delete('kind')
        else params.set('kind', nextFilter)
        if (nextQueue[0]) params.set('item', nextQueue[0].id)
        else params.delete('item')
      })
    },
    [baseQueue, updateParams],
  )

  const focusEvidence = useCallback(() => {
    const panel = document.getElementById('inbox-evidence')
    if (!panel) return
    panel.scrollIntoView({ block: 'nearest' })
    panel.focus({ preventScroll: true })
  }, [])

  // 鍵盤流：J/K 移動、A 批准/主操作、R 駁回/次操作、X 忽略、Enter 看證據。
  // 輸入框、IME 組字、Dialog 內一律不觸發，避免打字或確認框操作被單鍵劫持。
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.isComposing || e.keyCode === 229) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target instanceof HTMLElement ? e.target : null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.closest('[role="dialog"], [aria-modal="true"]'))
      ) {
        return
      }

      const key = e.key.toLowerCase()
      if (key === 'j' || key === 'arrowdown') {
        if (queue.length === 0) return
        e.preventDefault()
        const next = queue[Math.min(queue.length - 1, selectedIndex + 1)]
        if (next) selectItem(next)
      } else if (key === 'k' || key === 'arrowup') {
        if (queue.length === 0) return
        e.preventDefault()
        const prev = queue[Math.max(0, selectedIndex - 1)]
        if (prev) selectItem(prev)
      } else if (!selected) {
        return
      } else if (key === 'a') {
        if (selected.kind === 'experience' && !inboxAccess.canReview) return
        void dispose(selected, 'primary')
      } else if (key === 'r') {
        if (selected.kind === 'experience' && !inboxAccess.canReview) return
        void dispose(selected, 'secondary')
      } else if (key === 'x') {
        if (showDismissed) restoreItem(selected)
        else void localDismiss(selected)
      } else if (key === 'enter') {
        // 隊列行以外的按鈕/連結保留原生 Enter；隊列行與頁面空白處才跳證據。
        const interactive = target?.closest('button, a, [role="tab"]')
        if (interactive && !interactive.hasAttribute('data-attention-card')) return
        e.preventDefault()
        focusEvidence()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    queue,
    selected,
    selectedIndex,
    dispose,
    focusEvidence,
    inboxAccess.canReview,
    localDismiss,
    restoreItem,
    selectItem,
    showDismissed,
  ])

  const selectedId = selected?.id
  useEffect(() => {
    if (!selectedId) return
    const row = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!row) return
    row.scrollIntoView({ block: 'nearest' })
    // 焦點本來就在隊列內時跟隨選中行；不在隊列時不搶焦點。
    if (document.activeElement instanceof HTMLElement && listRef.current?.contains(document.activeElement)) {
      row.focus({ preventScroll: true })
    }
  }, [selectedId])

  const pendingCount = allItems.filter((i) => !dismissedIds.has(i.id)).length

  return (
    <div className="inbox-page min-w-0">
      <AdminPageHeader
        title={t('title')}
        description={
          pendingCount > 0
            ? `${t('pendingCount', { n: pendingCount })} · ${t('subtitle')}`
            : t('subtitle')
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={cn(v5SecondaryButtonClass, touchButtonClass)}
              title={t('landing.label')}
              onClick={() =>
                setPreferences({ landing: landing === 'inbox' ? 'agents' : 'inbox' })
              }
            >
              {t('landing.label')}：{landing === 'inbox' ? t('landing.inbox') : t('landing.agents')}
            </button>
            <button
              type="button"
              className={cn(v5SecondaryButtonClass, touchButtonClass)}
              onClick={() =>
                updateParams((params) => {
                  if (showDismissed) params.delete('view')
                  else params.set('view', 'dismissed')
                  params.delete('item')
                })
              }
            >
              {showDismissed ? t('backToQueue') : t('dismissed', { n: dismissedCount })}
            </button>
            <button
              type="button"
              aria-label={t('refresh')}
              className={cn(v5GhostButtonClass, 'max-sm:min-h-11 max-sm:min-w-11')}
              onClick={refresh}
            >
              <RefreshCw className={cn('size-4', query.isFetching && 'animate-spin')} />
            </button>
          </div>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <FilterTabs
          tabs={FILTERS.map((key) => ({
            key,
            label: t(`filter.${key}`),
            count: filterCounts[key],
          }))}
          activeKey={filter}
          onChange={(key) => changeFilter(parseFilter(key))}
          className="max-w-full max-sm:[&>button]:min-h-11"
        />
        <p className="text-v5-sm text-v5-tertiary max-sm:basis-full">{t('keyboardHint')}</p>
      </div>

      {hasUnknownSources && (
        <div
          role="alert"
          className="mb-3 rounded-v5-md border border-v5-border bg-v5-selected px-3 py-2 text-v5-sm text-v5-warning"
          data-inbox-unknown-sources
        >
          {t('unknownSource', { sources: unknownSources.join(', ') })}
        </div>
      )}

      {hasSourceErrors && (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center gap-2 rounded-v5-md border border-v5-border bg-v5-selected px-3 py-2 text-v5-sm text-v5-warning"
        >
          <span className="min-w-0 flex-1">
            {t('sourceError', { sources: sourceErrors.join(', ') })}
          </span>
          <button
            type="button"
            className={cn(v5GhostButtonClass, touchButtonClass)}
            onClick={refresh}
          >
            {t('retry')}
          </button>
        </div>
      )}

      {query.isPending ? (
        <div
          className="grid items-start gap-3 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
          aria-busy
          aria-label={t('loading')}
        >
          <div className="overflow-hidden rounded-v5-lg border border-v5-border">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-[60px] animate-pulse border-b border-v5-border bg-v5-selected last:border-b-0" />
            ))}
          </div>
          <div className="h-[300px] animate-pulse rounded-v5-lg bg-v5-selected" />
        </div>
      ) : queue.length === 0 ? (
        <div className="rounded-v5-lg border border-v5-border bg-v5-elevated px-4 py-6 text-center">
          {baseQueue.length > 0 ? (
            <>
              <p className="text-v5-section font-semibold text-v5-text">{t('filterEmpty')}</p>
              <p className="mt-1 text-v5-sm text-v5-secondary">{t('filterEmptyHint')}</p>
              <button
                type="button"
                className={cn(v5SecondaryButtonClass, touchButtonClass, 'mt-4')}
                onClick={() => changeFilter('all')}
              >
                {t('filter.all')}
              </button>
            </>
          ) : showDismissed ? (
            <>
              <p className="text-v5-section font-semibold text-v5-text">{t('dismissedEmpty')}</p>
              <p className="mt-1 text-v5-sm text-v5-secondary">{t('dismissedEmptyHint')}</p>
            </>
          ) : queueIncomplete ? (
            <>
              <p className="text-v5-section font-semibold text-v5-text">{t('partialEmpty')}</p>
              <p className="mt-1 text-v5-sm text-v5-secondary">{t('partialEmptyHint')}</p>
              <button
                type="button"
                className={cn(v5SecondaryButtonClass, touchButtonClass, 'mt-4')}
                onClick={refresh}
              >
                {t('retry')}
              </button>
            </>
          ) : (
            <>
              <p className="text-v5-section font-semibold text-v5-text">{t('allClear')}</p>
              <p className="mt-1 text-v5-sm text-v5-secondary">{t('allClearHint')}</p>
            </>
          )}
        </div>
      ) : (
        <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div
            ref={listRef}
            role="listbox"
            aria-label={t('queueLabel')}
            data-testid="inbox-queue"
            className="min-w-0 overflow-hidden rounded-v5-lg border border-v5-border bg-v5-elevated"
          >
            {queue.map((item) => (
              <AttentionQueueRow
                key={item.id}
                item={item}
                selected={selected?.id === item.id}
                onSelect={() => selectItem(item)}
              />
            ))}
          </div>

          {selected && (
            <AttentionEvidencePanel
              item={selected}
              disposing={disposingId === selected.id}
              canReview={inboxAccess.canReview}
              canDispose={inboxAccess.canDispose}
              dismissed={showDismissed}
              onPrimary={() => void dispose(selected, 'primary')}
              onSecondary={() => void dispose(selected, 'secondary')}
              onDismiss={() => void localDismiss(selected)}
              onRestore={() => restoreItem(selected)}
            />
          )}
        </div>
      )}

      {!showDismissed && query.data && <AgentSelfReportSection facts={query.data.facts} />}
    </div>
  )
}
