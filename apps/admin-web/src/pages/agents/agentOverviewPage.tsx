import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowRight, BookOpen, ChevronRight, Code, MessageSquare, Wrench, Zap } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useOutletContext } from 'react-router-dom'

import { aiApi, SITE_STATUS } from '@/api'
import { StatusTag } from '@/components/admin'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useHasPermission } from '@/router/permission'
import type { AiChainMode, AiModelEntry, AiRuntimeLimits } from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { isApiError } from '@/utils/http/apiError'
import { queryKeys } from '@/utils/http/queryKeys'
import { modelIdFromSpec } from '@/utils/modelSpec'

import type { AgentWorkspaceOutletContext } from './agentWorkspaceLayout'

function isForbiddenError(error: unknown) {
  return isApiError(error) && (error.status === 403 || error.code === 1003)
}

const CHAIN_ORDER: AiChainMode[] = ['CLI', 'KEY']
const HARNESS_FILES = ['background', 'guardrails', 'toolGuidance'] as const
const LIMIT_KEYS: Array<keyof AiRuntimeLimits> = ['maxRequests', 'maxToolCalls', 'maxTotalTokens']
const KNOWLEDGE_PREVIEW = 4
const RECENT_CONVERSATIONS = 5

type ChainSlot = { id: number; entry: AiModelEntry | null }

type IssueItem = {
  id: string
  label: string
  to: string
  actionLabel: string
}

/** 概览卡：标题行（图标 + 标题 + 右侧徽标）→ 内容 → 底部跳转。 */
function OverviewCard({
  icon: Icon,
  title,
  badge,
  to,
  linkLabel,
  className,
  children,
}: {
  icon: typeof Zap
  title: string
  badge?: ReactNode
  to: string
  linkLabel: string
  className?: string
  children: ReactNode
}) {
  return (
    <article className={cn('flex flex-col rounded-xl border border-admin bg-admin-surface', className)}>
      <header className="flex items-center gap-2 px-4 pt-3.5">
        <Icon className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
        <h2 className="text-sm font-semibold text-admin">{title}</h2>
        {badge ? <span className="ml-auto">{badge}</span> : null}
      </header>
      <div className="min-w-0 flex-1 px-4 py-3">{children}</div>
      <Link
        to={to}
        className="admin-focus-ring flex items-center gap-1 border-t border-admin px-4 py-2 text-xs font-semibold text-primary hover:bg-admin-surface-muted"
      >
        {linkLabel}
        <ChevronRight className="h-3.5 w-3.5" aria-hidden />
      </Link>
    </article>
  )
}

function ChainPill({ index, slot, missingLabel }: { index: number; slot: ChainSlot; missingLabel: string }) {
  const entry = slot.entry
  const name = entry ? entry.displayName : `#${slot.id}`
  const model = entry ? modelIdFromSpec(entry.modelSpec) : missingLabel
  const primary = index === 0
  return (
    <span
      className={cn(
        'inline-flex min-w-0 max-w-[16rem] items-center gap-1.5 rounded-lg border px-2 py-1',
        primary && entry ? 'border-primary/50 bg-primary/5' : 'border-admin bg-admin-surface',
        (!entry || !entry.enabled) && 'border-dashed opacity-60',
      )}
      title={`${name} · ${model}`}
    >
      <span
        className={cn(
          'flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums',
          primary ? 'bg-primary text-primary-foreground' : 'bg-admin-surface-muted text-admin-muted',
        )}
      >
        {index + 1}
      </span>
      <span className="truncate text-xs font-medium text-admin">{name}</span>
      {model !== name ? (
        <span className={cn('truncate font-mono text-[11px]', entry ? 'text-admin-muted' : 'text-warning-emphasis')}>
          {model}
        </span>
      ) : null}
    </span>
  )
}

function formatRelativeTime(value: string | null | undefined, emptyLabel: string) {
  if (!value) return emptyLabel
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** 概览：真实配置与健康摘要；无成功率/延迟/成本等伪造指标。 */
export function AgentOverviewPage() {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const canPrompt = useHasPermission(PERMISSION_CODES.aiPromptRead)
  const canKnowledge = useHasPermission(PERMISSION_CODES.aiKbList)
  const canConversations = useHasPermission(PERMISSION_CODES.aiConversationList)
  const canModel = useHasPermission(PERMISSION_CODES.aiModelRead)
  const canChain = canPrompt || canModel

  const runtimeQuery = useQuery({
    queryKey: ['sites', site.id, 'ai', 'runtime'],
    queryFn: () => aiApi.getRuntime(site.id),
    enabled: canPrompt,
  })
  const skillsQuery = useQuery({
    queryKey: ['sites', site.id, 'ai', 'preview', 'skills'],
    queryFn: () => aiApi.listPreviewSkills(site.id),
    enabled: canPrompt && runtimeQuery.data?.reachable === true,
  })
  const promptConfigQuery = useQuery({
    queryKey: ['sites', site.id, 'ai', 'prompt'],
    queryFn: () => aiApi.getAgentPromptConfig(site.id),
    enabled: canPrompt,
  })
  const chainQuery = useQuery({
    queryKey: ['sites', site.id, 'ai', 'chain'],
    queryFn: () => aiApi.getAgentChain(site.id),
    enabled: canChain,
  })
  const modelEntriesQuery = useQuery({
    queryKey: queryKeys.ai.modelEntries,
    queryFn: () => aiApi.listModelEntries(),
    enabled: canChain,
  })
  const knowledgeQuery = useQuery({
    queryKey: queryKeys.ai.knowledgeBases,
    queryFn: () => aiApi.listAllKnowledgeBases(),
    enabled: canKnowledge,
  })
  const conversationsQuery = useQuery({
    queryKey: queryKeys.sites.ai.conversations(site.id, { pageNum: 1, pageSize: RECENT_CONVERSATIONS }),
    queryFn: () => aiApi.listConversations(site.id, { pageNum: 1, pageSize: RECENT_CONVERSATIONS }),
    enabled: canConversations,
  })

  const loadingNode = <p className="text-sm text-admin-muted">{t('agentOverview.loading')}</p>
  const errorNode = <p className="text-sm text-danger-emphasis">{t('agentOverview.loadError')}</p>
  const forbiddenNode = <p className="text-sm text-admin-muted">{t('agentOverview.noPermission')}</p>
  const unavailableNode = <p className="text-sm text-admin-muted">{t('agentOverview.unavailable')}</p>

  // 模型链
  const entryById = new Map((modelEntriesQuery.data ?? []).map((entry) => [entry.id, entry]))
  const chainRows = CHAIN_ORDER.map((mode) => {
    const ids = chainQuery.data ? (mode === 'KEY' ? chainQuery.data.keyEntryIds : chainQuery.data.cliEntryIds) : []
    return { mode, slots: ids.map((id) => ({ id, entry: entryById.get(id) ?? null })) }
  })
  const chainEmpty = chainRows.every((row) => row.slots.length === 0)
  const hasMissing = chainRows.some((row) => row.slots.some((slot) => slot.entry == null))
  let modelNode: ReactNode
  if (!canChain || isForbiddenError(chainQuery.error) || isForbiddenError(modelEntriesQuery.error)) {
    modelNode = forbiddenNode
  } else if (chainQuery.isPending || modelEntriesQuery.isPending) {
    modelNode = loadingNode
  } else if (chainQuery.isError || modelEntriesQuery.isError) {
    modelNode = errorNode
  } else {
    modelNode = (
      <div className="space-y-3">
        {chainRows.map((row) => (
          <div key={row.mode} className="flex items-start gap-3">
            <span className="w-9 shrink-0 pt-1 text-xs font-semibold text-admin-muted">{row.mode}</span>
            {row.slots.length === 0 ? (
              <span className="pt-1 text-xs text-admin-muted">{t('agentOverview.model.notConfigured')}</span>
            ) : (
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {row.slots.map((slot, index) => (
                  <Fragment key={slot.id}>
                    {index > 0 ? <ArrowRight className="h-3 w-3 shrink-0 text-admin-muted" aria-hidden /> : null}
                    <ChainPill index={index} slot={slot} missingLabel={t('agentOverview.model.missingEntry')} />
                  </Fragment>
                ))}
              </div>
            )}
          </div>
        ))}
        <p className={cn('text-xs', hasMissing ? 'text-warning-emphasis' : 'text-admin-muted')}>
          {hasMissing ? t('agentOverview.model.missingHint') : t('agentOverview.model.legend')}
        </p>
      </div>
    )
  }

  // Prompt
  const promptConfig = promptConfigQuery.data
  const promptText = promptConfig?.systemPrompt?.trim() || null
  const promptConfigured =
    promptConfig != null && (promptConfig.promptTemplateId != null || promptText != null || promptConfig.temperature != null)
  let promptNode: ReactNode
  if (!canPrompt || isForbiddenError(promptConfigQuery.error)) {
    promptNode = forbiddenNode
  } else if (promptConfigQuery.isPending) {
    promptNode = loadingNode
  } else if (promptConfigQuery.isError) {
    promptNode = errorNode
  } else if (!promptConfigured) {
    promptNode = <p className="text-sm text-admin-muted">{t('agentOverview.prompt.notConfigured')}</p>
  } else {
    promptNode = (
      <div className="space-y-1.5">
        {promptConfig?.promptTemplateName ? (
          <p className="truncate text-xs text-admin-muted">
            {t('agentOverview.prompt.fromTemplate', { name: promptConfig.promptTemplateName })}
          </p>
        ) : (
          <p className="text-xs text-admin-muted">{t('agentOverview.prompt.localCopy')}</p>
        )}
        {promptText ? (
          <p className="line-clamp-3 text-xs leading-5 text-admin">{promptText}</p>
        ) : (
          <p className="text-xs text-admin-muted">{t('agentOverview.prompt.empty')}</p>
        )}
      </div>
    )
  }

  // 知识空间
  const linkedSpaces =
    knowledgeQuery.data?.filter((base) => base.agentId === site.id || base.linkedAgentIds.includes(site.id)) ?? []
  let knowledgeNode: ReactNode
  if (!canKnowledge || isForbiddenError(knowledgeQuery.error)) {
    knowledgeNode = forbiddenNode
  } else if (knowledgeQuery.isPending) {
    knowledgeNode = loadingNode
  } else if (knowledgeQuery.isError) {
    knowledgeNode = errorNode
  } else if (linkedSpaces.length === 0) {
    knowledgeNode = <p className="text-sm text-admin-muted">{t('agentOverview.knowledge.none')}</p>
  } else {
    knowledgeNode = (
      <ul className="space-y-1">
        {linkedSpaces.slice(0, KNOWLEDGE_PREVIEW).map((base) => (
          <li key={base.id} className="flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate text-admin">{base.name}</span>
            <span className="shrink-0 tabular-nums text-admin-muted">
              {t('list.subscriptions.documents', { count: base.documentCount })}
            </span>
          </li>
        ))}
        {linkedSpaces.length > KNOWLEDGE_PREVIEW ? (
          <li className="text-xs text-admin-muted">
            {t('agentOverview.knowledge.more', { count: linkedSpaces.length - KNOWLEDGE_PREVIEW })}
          </li>
        ) : null}
      </ul>
    )
  }

  // 可确认异常（仅真实信号，无健康度评分）
  const issues: IssueItem[] = []
  if (site.status === SITE_STATUS.DISABLED) {
    issues.push({
      id: 'disabled',
      label: t('agentOverview.health.disabled'),
      to: ROUTES.apps.agentSettings(site.id),
      actionLabel: t('agentOverview.actions.openSettings'),
    })
  }
  if (canChain && chainQuery.isSuccess && modelEntriesQuery.isSuccess) {
    if (chainEmpty) {
      issues.push({
        id: 'chain-empty',
        label: t('agentOverview.health.chainEmpty'),
        to: ROUTES.apps.agentConfigModels(site.id),
        actionLabel: t('agentOverview.actions.openRuntime'),
      })
    } else if (hasMissing) {
      issues.push({
        id: 'chain-missing',
        label: t('agentOverview.health.chainMissing'),
        to: ROUTES.apps.agentConfigModels(site.id),
        actionLabel: t('agentOverview.actions.fixModels'),
      })
    }
  }
  if (canPrompt && promptConfigQuery.isSuccess && !promptConfigured) {
    issues.push({
      id: 'prompt',
      label: t('agentOverview.health.promptEmpty'),
      to: ROUTES.apps.agentConfigPrompt(site.id),
      actionLabel: t('agentOverview.actions.openPrompt'),
    })
  }
  if (canPrompt && runtimeQuery.isSuccess && !runtimeQuery.data?.reachable) {
    issues.push({
      id: 'runtime',
      label: t('agentOverview.health.runtimeUnreachable'),
      to: ROUTES.apps.agentConfigTools(site.id),
      actionLabel: t('agentOverview.actions.openTools'),
    })
  }

  // 最近会话
  let recentNode: ReactNode
  if (!canConversations) {
    recentNode = forbiddenNode
  } else if (conversationsQuery.isPending) {
    recentNode = loadingNode
  } else if (conversationsQuery.isError) {
    recentNode = isForbiddenError(conversationsQuery.error) ? forbiddenNode : errorNode
  } else if ((conversationsQuery.data?.records.length ?? 0) === 0) {
    recentNode = unavailableNode
  } else {
    recentNode = (
      <ul className="space-y-1.5">
        {conversationsQuery.data!.records.map((item) => {
          const title = item.title?.trim() || t('agentOverview.recent.untitled')
          const sourceLabel =
            item.source === 'ADMIN_PREVIEW'
              ? t('agentOverview.recent.preview')
              : t('agentOverview.recent.user')
          return (
            <li key={item.id} className="flex items-baseline justify-between gap-2 text-xs">
              <span className="min-w-0 truncate text-admin">
                {title}
                <span className="ml-1.5 text-admin-muted">{sourceLabel}</span>
              </span>
              <span className="shrink-0 tabular-nums text-admin-muted">
                {formatRelativeTime(item.lastMessageAt ?? item.createdAt, t('agentOverview.unavailable'))}
              </span>
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-admin bg-admin-surface px-4 py-2.5">
        <span className="text-xs text-admin-muted">{t('agentOverview.health.status')}</span>
        <StatusTag status={site.status} label={t(`status.${site.status}`, { defaultValue: site.status })} />
        <span className="text-xs text-admin-muted">·</span>
        <span className="font-mono text-xs text-admin-muted">{site.agentCode}</span>
        {canPrompt && runtimeQuery.isSuccess ? (
          <>
            <span className="text-xs text-admin-muted">·</span>
            <span
              className={cn(
                'text-xs',
                runtimeQuery.data.reachable ? 'text-admin-muted' : 'text-warning-emphasis',
              )}
            >
              {runtimeQuery.data.reachable
                ? t('agentOverview.health.runtimeOk')
                : t('agentOverview.health.runtimeUnreachable')}
            </span>
          </>
        ) : null}
      </div>

      {issues.length > 0 ? (
        <div className="rounded-xl border border-warning/40 bg-warning-muted/40 px-4 py-3" role="status">
          <div className="mb-2 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-warning-emphasis" aria-hidden />
            <h2 className="text-sm font-semibold text-admin">{t('agentOverview.health.issuesTitle')}</h2>
          </div>
          <ul className="space-y-1.5">
            {issues.map((issue) => (
              <li key={issue.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-admin">{issue.label}</span>
                <Link to={issue.to} className="admin-focus-ring font-semibold text-primary hover:underline">
                  {issue.actionLabel}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <OverviewCard
          icon={Zap}
          title={t('agentOverview.cards.modelChain')}
          to={ROUTES.apps.agentConfigModels(site.id)}
          linkLabel={hasMissing ? t('agentOverview.actions.fixModels') : t('agentOverview.actions.openRuntime')}
          className="lg:col-span-2"
        >
          {modelNode}
        </OverviewCard>
        <OverviewCard
          icon={Code}
          title={t('agentOverview.cards.prompt')}
          badge={
            canPrompt && promptConfigQuery.isSuccess ? (
              <StatusTag
                status={promptConfigured ? SITE_STATUS.ACTIVE : SITE_STATUS.DISABLED}
                label={t(promptConfigured ? 'agentOverview.prompt.configured' : 'agentOverview.prompt.notConfigured')}
              />
            ) : null
          }
          to={ROUTES.apps.agentConfigPrompt(site.id)}
          linkLabel={t('agentOverview.actions.openPrompt')}
        >
          {promptNode}
        </OverviewCard>
        <OverviewCard
          icon={BookOpen}
          title={t('agentOverview.cards.knowledge')}
          badge={
            canKnowledge && knowledgeQuery.isSuccess ? (
              <span className="text-xs tabular-nums text-admin-muted">{linkedSpaces.length}</span>
            ) : null
          }
          to={ROUTES.apps.agentConfigKnowledge(site.id)}
          linkLabel={t('agentOverview.actions.openKnowledge')}
        >
          {knowledgeNode}
        </OverviewCard>
      </div>

      {canPrompt ? (
        <CapabilityStrip
          agentId={site.id}
          runtimePending={runtimeQuery.isPending}
          runtimeError={runtimeQuery.isError}
          runtime={runtimeQuery.data}
          defaultSkillCount={promptConfig?.defaultSkillIds.length ?? null}
          loadedSkillCount={skillsQuery.data?.length ?? null}
        />
      ) : null}

      {canConversations ? (
        <OverviewCard
          icon={MessageSquare}
          title={t('agentOverview.cards.recentRuns')}
          to={ROUTES.apps.agentRuns(site.id)}
          linkLabel={t('agentOverview.actions.openRuns')}
        >
          {recentNode}
        </OverviewCard>
      ) : null}
    </section>
  )
}

function CapabilityStrip({
  agentId,
  runtimePending,
  runtimeError,
  runtime,
  defaultSkillCount,
  loadedSkillCount,
}: {
  agentId: number
  runtimePending: boolean
  runtimeError: boolean
  runtime: Awaited<ReturnType<typeof aiApi.getRuntime>> | undefined
  defaultSkillCount: number | null
  loadedSkillCount: number | null
}) {
  const { t } = useTranslation('sites')
  const status = runtime?.reachable ? runtime.status : null

  let body: ReactNode
  if (runtimePending) {
    body = <p className="px-4 py-3 text-sm text-admin-muted">{t('agentOverview.loading')}</p>
  } else if (runtimeError) {
    body = <p className="px-4 py-3 text-sm text-danger-emphasis">{t('agentOverview.loadError')}</p>
  } else if (!status) {
    body = <p className="px-4 py-3 text-sm text-danger-emphasis">{t('agentOverview.model.unreachable')}</p>
  } else {
    const enabledMcp = status.mcpServers.filter((server) => server.enabled)
    body = (
      <div className="grid divide-y divide-border sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        <div className="space-y-1.5 px-4 py-3">
          <p className="text-xs text-admin-muted">{t('agentOverview.harness.skills')}</p>
          <p className="text-sm font-semibold tabular-nums text-admin">
            {defaultSkillCount != null && defaultSkillCount > 0
              ? t('agentOverview.harness.defaultSkills', { count: defaultSkillCount })
              : t('agentOverview.harness.platformSkills', { count: loadedSkillCount ?? 0 })}
          </p>
        </div>
        <div className="space-y-1.5 px-4 py-3">
          <p className="text-xs text-admin-muted">{t('agentOverview.harness.mcp')}</p>
          {enabledMcp.length === 0 ? (
            <p className="text-sm text-admin-muted">{t('agentOverview.harness.noMcp')}</p>
          ) : (
            <p className="truncate font-mono text-sm text-admin" title={enabledMcp.map((s) => s.name).join(', ')}>
              {enabledMcp.map((server) => server.name).join(', ')}
            </p>
          )}
        </div>
        <div className="space-y-1.5 px-4 py-3">
          <p className="text-xs text-admin-muted">{t('agentOverview.harness.title')}</p>
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {HARNESS_FILES.map((key) => {
              const on = status.harness?.[key] === true
              return (
                <li key={key} className="flex items-center gap-1.5 text-xs" title={t(`agentOverview.harness.${key}`)}>
                  <span
                    className={cn('h-1.5 w-1.5 rounded-full', on ? 'bg-admin-success' : 'bg-warning')}
                    aria-hidden
                  />
                  <span className={on ? 'text-admin' : 'text-warning-emphasis'}>{t(`agentOverview.harness.${key}`)}</span>
                </li>
              )
            })}
          </ul>
        </div>
        <div className="space-y-1.5 px-4 py-3">
          <p className="text-xs text-admin-muted">{t('aiWorkspace.runtime.limits.title')}</p>
          <dl className="space-y-0.5">
            {LIMIT_KEYS.map((key) => (
              <div key={key} className="flex items-baseline justify-between gap-2 text-xs">
                <dt className="truncate text-admin-muted">{t(`aiWorkspace.runtime.limits.${key}`)}</dt>
                <dd className="font-mono tabular-nums text-admin">
                  {status.limits[key] ?? t('aiWorkspace.runtime.limits.unlimited')}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    )
  }

  return (
    <article className="overflow-hidden rounded-xl border border-admin bg-admin-surface">
      <header className="flex items-center gap-2 border-b border-admin px-4 py-2.5">
        <Wrench className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
        <h2 className="text-sm font-semibold text-admin">{t('agentOverview.cards.capabilities')}</h2>
        <Link
          to={ROUTES.apps.agentConfigTools(agentId)}
          className="admin-focus-ring ml-auto inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
        >
          {t('agentOverview.actions.openTools')}
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </header>
      {body}
    </article>
  )
}
