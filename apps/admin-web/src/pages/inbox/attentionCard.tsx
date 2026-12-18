/**
 * V6 值班台 · 待办卡片。左缘双条：外 4px 严重度、内 3px Agent 书脊（身份色）。
 * 严重度形状前缀（▲/●/◆）与颜色双编码，色盲冗余。
 */
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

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

interface AttentionCardProps {
  item: AttentionItem
  selected: boolean
  expanded: boolean
  disposing: boolean
  /** 經驗批准/駁回需 ai-model:update（#299）；無權隱藏，後端仍是真相。 */
  canReview?: boolean
  onSelect: () => void
  onToggleEvidence: () => void
  onPrimary: () => void
  onSecondary: () => void
  onDismiss: () => void
}

export function AttentionCard({
  item,
  selected,
  expanded,
  disposing,
  canReview = true,
  onSelect,
  onToggleEvidence,
  onPrimary,
  onSecondary,
  onDismiss,
}: AttentionCardProps) {
  const { t } = useTranslation('inbox')

  const title =
    item.kind === 'failed-run'
      ? t('kind.failedRun', { agent: item.agentName ?? '', n: item.failedTurns ?? 1 })
      : item.kind === 'experience'
        ? t('kind.experience', { title: item.lesson?.title ?? '' })
        : t('kind.evalRegression', {
            model: item.regression?.model ?? '',
            metric: item.regression?.metric ?? '',
            from: item.regression ? `${Math.round(item.regression.from * 100)}%` : '',
            to: item.regression ? `${Math.round(item.regression.to * 100)}%` : '',
          })

  const desc =
    item.kind === 'failed-run'
      ? t('kind.failedRunDesc')
      : item.kind === 'experience'
        ? item.agentName
          ? t('kind.experienceDesc', { agent: item.agentName })
          : t('kind.experienceDescNoAgent')
        : t('kind.evalRegressionDesc')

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
        ? t('action.markRead')
        : t('action.snooze')

  return (
    <article
      role="option"
      aria-selected={selected}
      data-attention-card={item.kind}
      data-severity={item.severity}
      onClick={onSelect}
      className={cn(
        'flex overflow-hidden rounded-v5-lg border bg-v5-elevated transition-shadow',
        selected ? 'border-v5-accent shadow-[0_0_0_1px_var(--v5-accent)]' : 'border-v5-border',
      )}
    >
      <div aria-hidden className={cn('w-1 flex-none self-stretch', SEVERITY_BAR[item.severity])} />
      {item.agentId != null && (
        <AgentSpine
          agentId={item.agentId}
          state={item.severity === 'P0' ? 'error' : 'live'}
        />
      )}
      <div className="min-w-0 flex-1 px-4 py-3">
        <div className="flex items-center gap-2">
          {item.agentId != null && (
            <AgentPulse
              agentId={item.agentId}
              state={item.severity === 'P0' ? 'error' : 'awaiting'}
            />
          )}
          <span
            className={cn(
              'rounded-v5-xs bg-v5-selected px-1.5 py-0.5 text-v5-label font-medium',
              item.severity === 'P0' && 'text-v5-danger',
              item.severity === 'P1' && 'text-v5-warning',
              item.severity === 'P2' && 'text-v5-secondary',
            )}
          >
            {t(`severity.${item.severity}`)}
          </span>
          <h3 className="min-w-0 flex-1 truncate text-v5-base font-medium text-v5-text">{title}</h3>
          <time className="flex-none text-v5-sm text-v5-tertiary">
            {new Date(item.createdAt).toLocaleString()}
          </time>
        </div>
        <p className="mt-1 text-v5-sm text-v5-secondary">{desc}</p>

        {expanded && item.kind === 'experience' && (
          <div className="mt-3 border-t border-dashed border-v5-border-strong pt-3">
            <p className="text-v5-label font-medium text-v5-tertiary">{t('evidence.lessonSummary')}</p>
            <p className="mt-1 text-v5-sm text-v5-text">
              {item.lesson?.lessonSummary ?? t('evidence.noSummary')}
            </p>
            <Link
              to={
                item.lesson?.id != null
                  ? `${ROUTES.ai.settings}?lesson=${item.lesson.id}`
                  : ROUTES.ai.settings
              }
              className="mt-2 inline-block text-v5-sm text-v5-accent hover:underline"
            >
              {t('evidence.viewLesson')}
            </Link>
          </div>
        )}

        <div className="mt-3 flex items-center gap-2">
          {item.kind === 'experience' && !canReview ? null : (
          <>
          <button
            type="button"
            className={v5PrimaryButtonClass}
            disabled={disposing}
            onClick={(e) => {
              e.stopPropagation()
              onPrimary()
            }}
          >
            {primaryLabel}
          </button>
          <button
            type="button"
            className={v5SecondaryButtonClass}
            disabled={disposing}
            onClick={(e) => {
              e.stopPropagation()
              onSecondary()
            }}
          >
            {secondaryLabel}
          </button>
          </>
          )}
          {item.kind === 'experience' && (
            <button
              type="button"
              className={v5GhostButtonClass}
              onClick={(e) => {
                e.stopPropagation()
                onToggleEvidence()
              }}
            >
              {t('action.evidence')}
            </button>
          )}
          <button
            type="button"
            className={cn(v5GhostButtonClass, 'ml-auto text-v5-tertiary')}
            disabled={disposing}
            onClick={(e) => {
              e.stopPropagation()
              onDismiss()
            }}
          >
            {t('action.dismiss')}
          </button>
        </div>
      </div>
    </article>
  )
}
