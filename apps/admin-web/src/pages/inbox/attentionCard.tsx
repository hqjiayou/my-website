/**
 * V6 值班台 · 待办隊列行 + 證據面板（#299 G3-B master-detail）。
 * 左列只負責掃描與選擇（約 60px/行），右列承載證據與處置動作；
 * 嚴重度以色條、形狀文案與 P0/P1/P2 三重編碼，不只靠顏色。
 */
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { aiPlatformApi } from '@/api'
import { AgentPulse, AgentSpine } from '@/components/ai/agentIdentity'
import {
  v5GhostButtonClass,
  v5PrimaryButtonClass,
  v5SecondaryButtonClass,
} from '@/components/admin/v5Controls'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'

import type { AttentionItem } from './inboxSources'

const SEVERITY_BAR: Record<AttentionItem['severity'], string> = {
  P0: 'bg-v5-danger',
  P1: 'bg-v5-warning',
  P2: 'bg-v5-tertiary',
}

const SEVERITY_TEXT: Record<AttentionItem['severity'], string> = {
  P0: 'text-v5-danger',
  P1: 'text-v5-warning',
  P2: 'text-v5-secondary',
}

/** 390 觸控目標 ≥44；桌面維持設計系統 28 控件高。 */
const touchButtonClass = 'max-sm:min-h-11 max-sm:px-3'

function useAttentionCopy(item: AttentionItem) {
  const { t, i18n } = useTranslation('inbox')

  const title =
    item.kind === 'failed-run'
      ? t('kind.failedRun', { agent: item.agentName ?? t('meta.unknownAgent'), n: item.failedTurns ?? 1 })
      : item.kind === 'experience'
        ? t('kind.experience', { title: item.lesson?.title ?? '' })
        : item.regression?.comparable
          ? t('kind.evalRegression', {
              model: item.regression.model,
              metric: item.regression.metric,
              from: `${Math.round(item.regression.from * 100)}%`,
              to: `${Math.round(item.regression.to * 100)}%`,
            })
          : t('kind.evalIncomparable', {
              model: item.regression?.model ?? '',
              metric: item.regression?.metric ?? '',
            })

  const desc =
    item.kind === 'failed-run'
      ? t('kind.failedRunDesc')
      : item.kind === 'experience'
        ? item.agentName
          ? t('kind.experienceDesc', { agent: item.agentName })
          : t('kind.experienceDescNoAgent')
        : item.regression?.comparable
          ? t('kind.evalRegressionDesc')
          : t('kind.evalIncomparableDesc')

  const impact =
    item.kind === 'failed-run'
      ? t('impact.failedRun', { n: item.failedTurns ?? 1 })
      : item.kind === 'experience'
        ? t('impact.experience')
        : item.regression?.comparable
          ? t('impact.evalRegression', {
              delta: Math.round((item.regression.from - item.regression.to) * 100),
            })
          : t('impact.evalIncomparable')

  const agentLabel =
    item.agentName ?? (item.kind === 'eval-regression' ? t('meta.platform') : t('meta.unknownAgent'))
  const timeLabel = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(item.createdAt))

  return { t, title, desc, impact, agentLabel, timeLabel }
}

interface AttentionQueueRowProps {
  item: AttentionItem
  selected: boolean
  onSelect: () => void
}

export function AttentionQueueRow({ item, selected, onSelect }: AttentionQueueRowProps) {
  const { t, title, impact, agentLabel, timeLabel } = useAttentionCopy(item)
  const meta = `${agentLabel} · ${timeLabel} · ${impact}`

  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-label={`${item.severity} ${title}. ${meta}`}
      data-attention-card={item.kind}
      data-item-id={item.id}
      data-severity={item.severity}
      onClick={onSelect}
      className={cn(
        'flex h-[60px] min-h-[60px] w-full overflow-hidden border-b border-v5-border text-left transition-colors last:border-b-0',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--v5-ring)]',
        selected ? 'bg-v5-selected shadow-[inset_2px_0_0_var(--v5-accent)]' : 'bg-v5-elevated hover:bg-v5-hover',
      )}
    >
      <span aria-hidden className={cn('w-1 flex-none self-stretch', SEVERITY_BAR[item.severity])} />
      {item.agentId != null && (
        <AgentSpine agentId={item.agentId} state={item.severity === 'P0' ? 'error' : 'live'} />
      )}
      <span className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2">
        <span
          className={cn(
            'flex-none rounded-v5-xs bg-v5-selected px-1.5 py-0.5 text-v5-label font-semibold tabular-nums',
            SEVERITY_TEXT[item.severity],
          )}
        >
          {item.severity}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-v5-base font-medium text-v5-text">{title}</span>
          <span className="mt-0.5 block truncate text-v5-sm text-v5-tertiary">{meta}</span>
        </span>
        {item.agentId != null && (
          <AgentPulse
            agentId={item.agentId}
            state={item.severity === 'P0' ? 'error' : 'awaiting'}
          />
        )}
        <span className="sr-only">{t(`severity.${item.severity}`)}</span>
      </span>
    </button>
  )
}

interface AttentionEvidencePanelProps {
  item: AttentionItem
  disposing: boolean
  /** 經驗批准/駁回需 ai-model:update（#299）；無權隱藏，後端仍是真相。 */
  canReview?: boolean
  /** 全局處置寫入需 agent:update；無權時忽略/恢復明示僅本地。 */
  canDispose?: boolean
  dismissed?: boolean
  onPrimary: () => void
  onSecondary: () => void
  onDismiss: () => void
  onRestore?: () => void
}

export function AttentionEvidencePanel({
  item,
  disposing,
  canReview = true,
  canDispose = true,
  dismissed = false,
  onPrimary,
  onSecondary,
  onDismiss,
  onRestore,
}: AttentionEvidencePanelProps) {
  const { t, title, desc, impact, agentLabel, timeLabel } = useAttentionCopy(item)

  const primaryLabel =
    item.kind === 'experience'
      ? t('action.approve')
      : item.kind === 'failed-run'
        ? t('action.viewRun')
        : t('action.viewDiff')
  const secondaryLabel =
    item.kind === 'experience'
      ? t('action.reject')
      : item.kind === 'failed-run'
        ? canDispose
          ? t('action.markRead')
          : t('action.dismissLocal')
        : t('action.snooze')

  const showReviewActions = item.kind !== 'experience' || canReview

  return (
    <section
      id="inbox-evidence"
      data-testid="inbox-evidence"
      data-evidence-kind={item.kind}
      data-item-id={item.id}
      tabIndex={-1}
      aria-label={`${t('evidence.title')}：${title}`}
      className="min-w-0 overflow-hidden rounded-v5-lg border border-v5-border bg-v5-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--v5-ring)] xl:sticky xl:top-4"
    >
      <div className="flex">
        <div aria-hidden className={cn('w-1 flex-none self-stretch', SEVERITY_BAR[item.severity])} />
        {item.agentId != null && (
          <AgentSpine agentId={item.agentId} state={item.severity === 'P0' ? 'error' : 'live'} />
        )}
        <div className="min-w-0 flex-1 px-4 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'rounded-v5-xs bg-v5-selected px-1.5 py-0.5 text-v5-label font-medium',
                SEVERITY_TEXT[item.severity],
              )}
            >
              {item.severity} · {t(`severity.${item.severity}`)}
            </span>
            <span className="text-v5-sm text-v5-tertiary">{t(`filter.${item.kind}`)}</span>
          </div>
          <h2 className="mt-2 text-v5-section font-semibold text-v5-text">{title}</h2>
          <p className="mt-1 text-v5-sm text-v5-secondary">{desc}</p>

          <dl className="mt-4 grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-v5-sm">
            <dt className="text-v5-tertiary">{t('meta.agent')}</dt>
            <dd className="min-w-0 break-words text-v5-text">{agentLabel}</dd>
            <dt className="text-v5-tertiary">{t('meta.time')}</dt>
            <dd className="text-v5-text">
              <time dateTime={item.createdAt}>{timeLabel}</time>
            </dd>
            <dt className="text-v5-tertiary">{t('meta.impact')}</dt>
            <dd className="min-w-0 break-words text-v5-text">{impact}</dd>
          </dl>

          <div className="mt-4 border-t border-dashed border-v5-border-strong pt-4">
            <h3 className="text-v5-label font-medium text-v5-tertiary">{t('evidence.title')}</h3>

            {item.kind === 'failed-run' && (
              <dl className="mt-2 grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-v5-sm">
                <dt className="text-v5-tertiary">{t('evidence.conversation')}</dt>
                <dd className="text-v5-text">
                  {item.conversationId != null ? `#${item.conversationId}` : t('meta.unknown')}
                </dd>
                <dt className="text-v5-tertiary">{t('evidence.failedTurns')}</dt>
                <dd className="text-v5-text">{item.failedTurns ?? 1}</dd>
                <dt className="text-v5-tertiary">{t('evidence.latestFailure')}</dt>
                <dd className="text-v5-text">
                  {item.failedMessageId != null ? `#${item.failedMessageId}` : t('meta.unknown')}
                </dd>
              </dl>
            )}

            {item.kind === 'experience' && (
              <ExperienceEvidence item={item} agentLabel={agentLabel} />
            )}

            {item.kind === 'eval-regression' && item.regression && (
              <div className="mt-2">
                <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-v5-sm">
                  <dt className="text-v5-tertiary">{t('evidence.model')}</dt>
                  <dd className="min-w-0 break-words text-v5-text">{item.regression.model}</dd>
                  <dt className="text-v5-tertiary">{t('evidence.metric')}</dt>
                  <dd className="min-w-0 break-words text-v5-text">{item.regression.metric}</dd>
                  <dt className="text-v5-tertiary">{t('evidence.report')}</dt>
                  <dd className="min-w-0 break-words text-v5-text">
                    {item.reportName ?? t('meta.unknown')}
                  </dd>
                  <dt className="text-v5-tertiary">{t('evidence.previousReport')}</dt>
                  <dd className="min-w-0 break-words text-v5-text">
                    {item.regression.previousReportName ?? t('meta.unknown')}
                  </dd>
                </dl>
                <div className="mt-3 space-y-2 text-v5-sm">
                  {[
                    { label: t('evidence.previous'), value: item.regression.from },
                    { label: t('evidence.latest'), value: item.regression.to },
                  ].map((row) => (
                    <div key={row.label} className="grid grid-cols-[88px_minmax(0,1fr)_48px] items-center gap-3">
                      <span className="text-v5-tertiary">{row.label}</span>
                      <span aria-hidden className="h-2 overflow-hidden rounded-v5-xs bg-v5-selected">
                        <span
                          className="block h-full bg-v5-accent"
                          style={{ width: `${Math.max(0, Math.min(100, row.value * 100))}%` }}
                        />
                      </span>
                      <span className="text-right tabular-nums text-v5-text">
                        {Math.round(row.value * 100)}%
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-v5-sm text-v5-secondary">
                  {item.regression.comparable
                    ? t('evidence.evalCaveat')
                    : t('evidence.evalIncomparableCaveat')}
                </p>
              </div>
            )}
          </div>

          {!canDispose && (
            <p className="mt-4 text-v5-sm text-v5-warning" data-inbox-local-only>
              {t('action.localOnlyNote')}
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-v5-border pt-4">
            {showReviewActions && (
              <>
                <button
                  type="button"
                  className={cn(v5PrimaryButtonClass, touchButtonClass)}
                  disabled={disposing}
                  onClick={onPrimary}
                >
                  {primaryLabel}
                </button>
                <button
                  type="button"
                  className={cn(v5SecondaryButtonClass, touchButtonClass)}
                  disabled={disposing}
                  onClick={onSecondary}
                >
                  {secondaryLabel}
                </button>
              </>
            )}
            {dismissed && onRestore ? (
              <button
                type="button"
                className={cn(v5GhostButtonClass, touchButtonClass, 'ml-auto')}
                disabled={disposing}
                onClick={onRestore}
              >
                {canDispose ? t('action.restore') : t('action.restoreLocal')}
              </button>
            ) : (
              <button
                type="button"
                className={cn(v5GhostButtonClass, touchButtonClass, 'ml-auto text-v5-tertiary')}
                disabled={disposing}
                onClick={onDismiss}
              >
                {canDispose ? t('action.dismiss') : t('action.dismissLocal')}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
/** 經驗證據：列表只有摘要，選中後拉詳情原文；失敗時明示只剩摘要，不冒充全文。 */
function ExperienceEvidence({ item, agentLabel }: { item: AttentionItem; agentLabel: string }) {
  const { t } = useTranslation('inbox')
  const lessonId = item.lesson?.id
  const detailQuery = useQuery({
    queryKey: ['ai', 'experience-lessons', 'detail', lessonId],
    queryFn: () => aiPlatformApi.getExperienceLesson(lessonId as number),
    enabled: lessonId != null,
    staleTime: 30_000,
  })
  const detail = detailQuery.data

  return (
    <div className="mt-2">
      <p className="text-v5-sm font-medium text-v5-text">
        {detail?.title ?? item.lesson?.title ?? t('meta.unknown')}
      </p>
      {detailQuery.isPending && lessonId != null ? (
        <p className="mt-1 text-v5-sm text-v5-secondary" aria-busy>
          {t('evidence.detailLoading')}
        </p>
      ) : detail ? (
        <dl className="mt-3 space-y-3 text-v5-sm">
          {detail.symptom && (
            <div>
              <dt className="text-v5-tertiary">{t('evidence.symptom')}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap break-words text-v5-text">{detail.symptom}</dd>
            </div>
          )}
          <div>
            <dt className="text-v5-tertiary">{t('evidence.lessonText')}</dt>
            <dd className="mt-0.5 whitespace-pre-wrap break-words text-v5-text">{detail.lesson}</dd>
          </div>
          {detail.evidence && (
            <div>
              <dt className="text-v5-tertiary">{t('evidence.evidenceText')}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap break-words text-v5-secondary">{detail.evidence}</dd>
            </div>
          )}
        </dl>
      ) : (
        <>
          {detailQuery.isError && (
            <p role="alert" className="mt-1 text-v5-sm text-v5-warning">
              {t('evidence.detailFailed')}
            </p>
          )}
          <p className="mt-1 whitespace-pre-wrap break-words text-v5-sm text-v5-secondary">
            {item.lesson?.lessonSummary ?? t('evidence.noSummary')}
          </p>
        </>
      )}
      <dl className="mt-3 grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 gap-y-2 text-v5-sm">
        <dt className="text-v5-tertiary">{t('evidence.lessonId')}</dt>
        <dd className="text-v5-text">{lessonId != null ? `#${lessonId}` : t('meta.unknown')}</dd>
        <dt className="text-v5-tertiary">{t('meta.agent')}</dt>
        <dd className="min-w-0 break-words text-v5-text">{agentLabel}</dd>
      </dl>
      <Link
        to={lessonId != null ? `${ROUTES.ai.settings}?lesson=${lessonId}` : ROUTES.ai.settings}
        className="mt-3 inline-flex min-h-11 items-center text-v5-sm text-v5-accent hover:underline sm:min-h-0"
      >
        {t('evidence.viewLesson')}
      </Link>
    </div>
  )
}
