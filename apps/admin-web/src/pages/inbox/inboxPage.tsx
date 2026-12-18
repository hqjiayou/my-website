/**
 * V6 值班台 · 需要你（Attention Inbox）。
 * 落点从 Agent 列表变处置队列：系统推送，人只做判断。键盘流 J/K/A/R/X/Enter。
 * 范式证伪门槛：连用两周看处置量与是否切回旧落点（偏好 landing）。
 */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { aiPlatformApi } from '@/api'
import { AdminPageHeader } from '@/components/admin/adminPageHeader'
import { v5GhostButtonClass, v5SecondaryButtonClass } from '@/components/admin/v5Controls'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'

import { AgentSelfReportSection } from './agentSelfReport'
import { AttentionCard } from './attentionCard'
import { useInboxAccess } from './inboxAccess'
import { INBOX_QUERY_KEY, type AttentionItem } from './inboxSources'
import { dismissItem, loadDismissedIds, syncDispositionsFromBackend, undismissItem } from './inboxStore'


export function InboxPage() {
  const { t } = useTranslation('inbox')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const showDismissed = searchParams.get('view') === 'dismissed'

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
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [disposingId, setDisposingId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const allItems = useMemo(() => query.data?.items ?? [], [query.data])
  const queue = useMemo(
    () => allItems.filter((i) => (showDismissed ? dismissedIds.has(i.id) : !dismissedIds.has(i.id))),
    [allItems, dismissedIds, showDismissed],
  )
  const dismissedCount = allItems.filter((i) => dismissedIds.has(i.id)).length
  const selectedIndex = Math.max(
    0,
    queue.findIndex((i) => i.id === selectedId),
  )
  const selected = queue[selectedIndex] ?? null

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY })
  }, [queryClient])

  const localDismiss = useCallback(
    (item: AttentionItem, snoozeDays = 0) => {
      dismissItem(item.id, snoozeDays)
      setDismissedIds(loadDismissedIds())
      toast(t('toast.dismissed'), {
        action: {
          label: t('toast.undo'),
          onClick: () => {
            undismissItem(item.id)
            setDismissedIds(loadDismissedIds())
          },
        },
      })
    },
    [t],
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
          localDismiss(item)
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
        else localDismiss(item, 7)
        return
      }
      // experience：批准 / 驳回走真 API
      const lessonId = item.lesson?.id
      if (lessonId == null) return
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
        refresh()
      } catch {
        toast.error(t('toast.failed'))
      } finally {
        setDisposingId(null)
      }
    },
    [disposingId, localDismiss, navigate, refresh, t],
  )

  // 键盘流：J/K 移动、A 批准、R 拒绝、X 忽略、Enter 证据；输入框聚焦时单键不响应
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === 'j' || key === 'arrowdown') {
        e.preventDefault()
        const next = queue[Math.min(queue.length - 1, selectedIndex + 1)]
        if (next) setSelectedId(next.id)
      } else if (key === 'k' || key === 'arrowup') {
        e.preventDefault()
        const prev = queue[Math.max(0, selectedIndex - 1)]
        if (prev) setSelectedId(prev.id)
      } else if (!selected) {
        return
      } else if (key === 'a') {
        if (selected.kind === 'experience' && !inboxAccess.canReview) return
        void dispose(selected, 'primary')
      } else if (key === 'r') {
        if (selected.kind === 'experience' && !inboxAccess.canReview) return
        void dispose(selected, 'secondary')
      } else if (key === 'x') {
        localDismiss(selected)
      } else if (key === 'enter') {
        setExpandedId((cur) => (cur === selected.id ? null : selected.id))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [queue, selected, selectedIndex, dispose, localDismiss, inboxAccess.canReview])

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [selectedId])

  const pendingCount = allItems.filter((i) => !dismissedIds.has(i.id)).length

  return (
    <div className="inbox-page">
      <AdminPageHeader
        title={t('title')}
        description={
          pendingCount > 0
            ? `${t('pendingCount', { n: pendingCount })} · ${t('subtitle')}`
            : t('subtitle')
        }
        action={
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={v5SecondaryButtonClass}
              title={t('landing.label')}
              onClick={() =>
                setPreferences({ landing: landing === 'inbox' ? 'agents' : 'inbox' })
              }
            >
              {t('landing.label')}：{landing === 'inbox' ? t('landing.inbox') : t('landing.agents')}
            </button>
            <button
              type="button"
              className={v5SecondaryButtonClass}
              onClick={() =>
                setSearchParams(showDismissed ? {} : { view: 'dismissed' }, { replace: true })
              }
            >
              {showDismissed ? t('backToQueue') : t('dismissed', { n: dismissedCount })}
            </button>
            <button
              type="button"
              aria-label={t('refresh')}
              className={v5GhostButtonClass}
              onClick={refresh}
            >
              <RefreshCw className={cn('size-4', query.isFetching && 'animate-spin')} />
            </button>
          </div>
        }
      />
      <p className="mb-3 text-v5-sm text-v5-tertiary">{t('keyboardHint')}</p>

      {query.data && query.data.sourceErrors.length > 0 && (
        <div
          role="alert"
          className="mb-3 flex items-center gap-2 rounded-v5-md border border-v5-border bg-v5-selected px-3 py-2 text-v5-sm text-v5-warning"
        >
          <span>{t('sourceError', { sources: query.data.sourceErrors.join(', ') })}</span>
          <button type="button" className={v5GhostButtonClass} onClick={refresh}>
            {t('retry')}
          </button>
        </div>
      )}

      {query.isPending ? (
        <div className="flex flex-col gap-2" aria-busy>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[104px] animate-pulse rounded-v5-lg bg-v5-selected" />
          ))}
        </div>
      ) : queue.length === 0 && !showDismissed && !(query.data?.sourceErrors.length) ? (
        <div className="rounded-v5-lg border border-v5-border bg-v5-elevated px-4 py-6 text-center">
          <p className="text-v5-section font-semibold text-v5-text">{t('allClear')}</p>
          <p className="mt-1 text-v5-sm text-v5-secondary">{t('allClearHint')}</p>
        </div>
      ) : (
        <div ref={listRef} role="listbox" aria-label={t('title')} className="flex flex-col gap-2">
          {queue.map((item) => (
            <AttentionCard
              key={item.id}
              item={item}
              selected={selected?.id === item.id}
              expanded={expandedId === item.id}
              disposing={disposingId === item.id}
              canReview={inboxAccess.canReview}
              onSelect={() => setSelectedId(item.id)}
              onToggleEvidence={() =>
                setExpandedId((cur) => (cur === item.id ? null : item.id))
              }
              onPrimary={() => void dispose(item, 'primary')}
              onSecondary={() => void dispose(item, 'secondary')}
              onDismiss={() => localDismiss(item)}
            />
          ))}
        </div>
      )}

      {!showDismissed && query.data && <AgentSelfReportSection facts={query.data.facts} />}
    </div>
  )
}
