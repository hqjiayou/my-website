import { useQuery } from '@tanstack/react-query'
import { BookOpen, Brain, ChevronRight, Plug } from 'lucide-react'
import { lazy, Suspense, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useOutletContext, useSearchParams } from 'react-router-dom'

import { aiApi } from '@/api/apps/aiApi'
import { FormDialog } from '@/components/admin'
import { RouteFallback } from '@/components/page'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import type { AiChainMode, AiMcpSelectionMode } from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'
import { modelIdFromSpec } from '@/utils/modelSpec'

import { AgentAiPromptPanel } from '../agentAiPromptPanel'
import type { AgentWorkspaceOutletContext } from '../agentWorkspaceLayout'
import { AgentConfigMemoryPanel } from './AgentConfigMemoryPanel'
import { memoryModeLabelKey } from './memoryModes'

const AgentConfigToolsPage = lazy(() =>
  import('./AgentConfigToolsPage').then((m) => ({ default: m.AgentConfigToolsPage })),
)
const AgentConfigKnowledgePage = lazy(() =>
  import('./AgentConfigKnowledgePage').then((m) => ({ default: m.AgentConfigKnowledgePage })),
)
const AgentConfigModelsPage = lazy(() =>
  import('./AgentConfigModelsPage').then((m) => ({ default: m.AgentConfigModelsPage })),
)

const CHAIN_ORDER: AiChainMode[] = ['CLI', 'KEY']

const STUDIO_CAP_PARAM = 'cap'
type StudioCapability = 'tools' | 'knowledge' | 'models' | 'memory'

/** 原型 .caps：共享边框 + 行间分割，避免每行一张独立卡。 */
const capsShellClass = 'overflow-hidden rounded-v5-md border border-admin bg-admin-surface'
const capRowClass =
  'flex w-full flex-col gap-1.5 border-b border-admin-subtle px-3 py-2.5 text-left last:border-b-0'
const capChipClass =
  'inline-flex max-w-[11rem] items-center truncate rounded-v5-sm border border-admin bg-admin-surface-muted px-1.5 py-0.5 font-mono text-v5-label text-admin'

function parseStudioCapability(value: string | null): StudioCapability | null {
  if (value === 'tools' || value === 'knowledge' || value === 'models' || value === 'memory') return value
  return null
}

/** 原型 .field-label：小字号分区标签，动作靠右，不抢 Instructions 主视觉。 */
function BuildSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-v5-section font-semibold text-admin">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}

function ModeChip({ mode, label, detail }: { mode: AiChainMode; label: string; detail?: string }) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-baseline gap-1.5">
      <span className="shrink-0 text-v5-label font-semibold uppercase tracking-[0.04em] text-admin-muted">{mode}</span>
      <span className="min-w-0 truncate text-v5-base font-medium text-admin">{label}</span>
      {detail ? <span className="hidden min-w-0 truncate text-v5-sm text-admin-muted sm:inline">{detail}</span> : null}
    </span>
  )
}

const MAX_VISIBLE_CHIPS = 4

function CapabilityChipStrip({
  items,
  moreLabel,
  testId,
}: {
  items: string[]
  moreLabel: (count: number) => string
  testId: string
}) {
  if (items.length === 0) return null
  const shown = items.slice(0, MAX_VISIBLE_CHIPS)
  const overflow = items.length - shown.length
  return (
    <span className="flex flex-wrap items-center gap-1 pl-6" data-testid={testId}>
      {shown.map((name) => (
        <span key={name} className={capChipClass} title={name}>
          {name}
        </span>
      ))}
      {overflow > 0 ? (
        <span className="inline-flex items-center rounded-v5-sm border border-admin-subtle px-1.5 py-0.5 text-v5-label tabular-nums text-admin-muted">
          {moreLabel(overflow)}
        </span>
      ) : null}
    </span>
  )
}

function mcpTrailLabel(
  t: (key: string, options?: Record<string, unknown>) => string,
  mode: AiMcpSelectionMode | undefined,
  serverNames: string[] | undefined,
) {
  if (mode === 'OFF') return t('studio.build.capabilities.toolsTrailMcpOff')
  if (mode === 'CUSTOM') {
    return t('studio.build.capabilities.toolsTrailMcpCustom', { count: serverNames?.length ?? 0 })
  }
  return t('studio.build.capabilities.toolsTrailMcpInherit')
}

/** Build 中栏：Model / Instructions / Capabilities；配置用右侧抽屉，Build 主面不卸、不「返回」。 */
export function AgentStudioBuildPane() {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const [searchParams, setSearchParams] = useSearchParams()
  const capability = parseStudioCapability(searchParams.get(STUDIO_CAP_PARAM))
  const canPrompt = useHasPermission(PERMISSION_CODES.aiPromptRead)
  const canKnowledge = useHasPermission(PERMISSION_CODES.aiKbList)
  const canModel = useHasPermission(PERMISSION_CODES.aiModelRead)
  const canChain = canPrompt || canModel

  const chainQuery = useQuery({
    queryKey: queryKeys.sites.ai.chain(site.id),
    queryFn: () => aiApi.getAgentChain(site.id),
    enabled: canChain,
  })
  const modelEntriesQuery = useQuery({
    queryKey: queryKeys.ai.modelEntries,
    queryFn: () => aiApi.listModelEntries(),
    enabled: canChain,
  })
  const promptConfigQuery = useQuery({
    queryKey: queryKeys.sites.ai.prompt(site.id),
    queryFn: () => aiApi.getAgentPromptConfig(site.id),
    enabled: canPrompt,
  })
  const mcpSelectionQuery = useQuery({
    queryKey: queryKeys.sites.ai.mcpSelection(site.id),
    queryFn: () => aiApi.getMcpSelection(site.id),
    enabled: canPrompt,
  })
  const memorySummaryQuery = useQuery({
    queryKey: queryKeys.sites.ai.memorySummary(site.id),
    queryFn: () => aiApi.getMemorySummary(site.id),
    enabled: canPrompt,
  })
  const knowledgeBasesQuery = useQuery({
    queryKey: queryKeys.sites.ai.knowledgeBases(site.id),
    queryFn: () => aiApi.listKnowledgeBases(site.id),
    enabled: canKnowledge,
  })

  const openCapability = (next: StudioCapability, replace = false) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        params.delete('prompt')
        params.set(STUDIO_CAP_PARAM, next)
        return params
      },
      { replace },
    )
  }

  const closeCapability = () => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev)
        params.delete(STUDIO_CAP_PARAM)
        return params
      },
      { replace: true },
    )
  }

  const capabilityTitle =
    capability === 'tools'
      ? t('studio.build.capabilities.tools')
      : capability === 'knowledge'
        ? t('studio.build.capabilities.knowledge')
        : capability === 'models'
          ? t('studio.build.model.title')
          : capability === 'memory'
            ? t('studio.build.capabilities.memory')
            : null

  const entryById = new Map((modelEntriesQuery.data ?? []).map((entry) => [entry.id, entry]))

  const memoryTrail = memorySummaryQuery.isPending
    ? t('aiWorkspace.loading')
    : memorySummaryQuery.data
      ? t('studio.build.capabilities.memoryTrail', {
          mode: t(memoryModeLabelKey(memorySummaryQuery.data.memoryMode)),
          count: memorySummaryQuery.data.memoryCount,
        })
      : ''

  let toolsTrail = t('studio.build.capabilities.toolsHint')
  if (canPrompt) {
    if (promptConfigQuery.isPending || mcpSelectionQuery.isPending) {
      toolsTrail = t('aiWorkspace.loading')
    } else if (!promptConfigQuery.isError && !mcpSelectionQuery.isError) {
      const skillCount = promptConfigQuery.data?.defaultSkillIds.length ?? 0
      toolsTrail = t('studio.build.capabilities.toolsTrail', {
        skills: t('studio.build.capabilities.toolsTrailSkills', { count: skillCount }),
        mcp: mcpTrailLabel(t, mcpSelectionQuery.data?.mode, mcpSelectionQuery.data?.serverNames),
      })
    }
  }

  let knowledgeTrail = t('studio.build.capabilities.knowledgeHint')
  if (canKnowledge) {
    if (knowledgeBasesQuery.isPending) {
      knowledgeTrail = t('aiWorkspace.loading')
    } else if (!knowledgeBasesQuery.isError && knowledgeBasesQuery.data) {
      const linkedCount = knowledgeBasesQuery.data.filter(
        (base) => base.agentId === site.id || base.linkedAgentIds.includes(site.id),
      ).length
      knowledgeTrail = t('studio.build.capabilities.knowledgeTrail', { count: linkedCount })
    }
  }

  const toolChips: string[] = []
  if (canPrompt && !promptConfigQuery.isError && promptConfigQuery.data) {
    toolChips.push(...promptConfigQuery.data.defaultSkillIds)
  }
  if (canPrompt && !mcpSelectionQuery.isError && mcpSelectionQuery.data) {
    if (mcpSelectionQuery.data.mode === 'CUSTOM') {
      toolChips.push(...mcpSelectionQuery.data.serverNames.map((n) => `mcp:${n}`))
    } else if (mcpSelectionQuery.data.mode === 'INHERIT') {
      toolChips.push(t('studio.build.capabilities.toolsTrailMcpInherit'))
    } else if (mcpSelectionQuery.data.mode === 'OFF') {
      toolChips.push(t('studio.build.capabilities.toolsTrailMcpOff'))
    }
  }
  const knowledgeChips: string[] =
    canKnowledge && !knowledgeBasesQuery.isError && knowledgeBasesQuery.data
      ? knowledgeBasesQuery.data
          .filter((base) => base.agentId === site.id || base.linkedAgentIds.includes(site.id))
          .map((base) => base.name)
      : []

  const drawerTabs: Array<{ id: StudioCapability; label: string }> = [
    ...(canModel ? [{ id: 'models' as const, label: t('studio.build.model.title') }] : []),
    ...(canPrompt ? [{ id: 'tools' as const, label: t('studio.build.capabilities.tools') }] : []),
    ...(canKnowledge ? [{ id: 'knowledge' as const, label: t('studio.build.capabilities.knowledge') }] : []),
    ...(canPrompt ? [{ id: 'memory' as const, label: t('studio.build.capabilities.memory') }] : []),
  ]

  let modelNode: ReactNode
  if (!canChain) {
    modelNode = <p className="text-v5-base text-admin-muted">{t('studio.build.model.noPermission')}</p>
  } else if (chainQuery.isPending || modelEntriesQuery.isPending) {
    modelNode = <p className="text-v5-base text-admin-muted">{t('aiWorkspace.loading')}</p>
  } else if (chainQuery.isError || modelEntriesQuery.isError) {
    modelNode = <p className="text-v5-base text-danger-emphasis">{t('studio.build.model.loadFailed')}</p>
  } else {
    const segments = CHAIN_ORDER.map((mode) => {
      const ids = mode === 'KEY' ? chainQuery.data.keyEntryIds : chainQuery.data.cliEntryIds
      if (ids.length === 0) {
        return <ModeChip key={mode} mode={mode} label={t('studio.build.model.notConfigured')} />
      }
      const primary = entryById.get(ids[0])
      const label = primary ? primary.displayName : `#${ids[0]}`
      const modelId = primary ? modelIdFromSpec(primary.modelSpec) : ''
      const idDistinct =
        modelId !== '' && modelId.localeCompare(label, undefined, { sensitivity: 'accent' }) !== 0
      const detailParts = [
        idDistinct ? modelId : null,
        ids.length > 1 ? `+${ids.length - 1}` : null,
      ].filter(Boolean)
      const detail = detailParts.length > 0 ? detailParts.join(' · ') : undefined
      return <ModeChip key={mode} mode={mode} label={label} detail={detail} />
    })

    const summary = (
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        {segments[0]}
        <span className="hidden text-admin-muted sm:inline" aria-hidden>
          ·
        </span>
        {segments[1]}
      </div>
    )

    modelNode = canModel ? (
      <button
        type="button"
        aria-label={t('studio.build.model.manage')}
        className={cn(
          capsShellClass,
          'admin-focus-ring flex w-full items-center gap-2 px-3 py-2.5 transition hover:bg-admin-surface-muted',
        )}
        onClick={() => openCapability('models')}
      >
        {summary}
        <ChevronRight className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
      </button>
    ) : (
      <div className={cn(capsShellClass, 'flex w-full items-center gap-2 px-3 py-2.5')}>{summary}</div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Build 主面始终保留：抽屉叠在上面，不必「返回」、也不卸 Prompt。 */}
      <div className="@container space-y-5">
        <BuildSection title={t('studio.build.model.title')}>{modelNode}</BuildSection>

        <BuildSection title={t('studio.build.instructions.title')}>
          {canPrompt ? (
            <AgentAiPromptPanel key={site.id} agentId={site.id} hideDebugLink variant="studio" onOpenCapability={(cap) => openCapability(cap)} />
          ) : (
            <p className="text-v5-base text-admin-muted">{t('aiWorkspace.noPermission')}</p>
          )}
        </BuildSection>

        <BuildSection title={t('studio.build.capabilities.title')}>
          <div className={capsShellClass}>
            {canPrompt ? (
              <button
                type="button"
                className={cn(capRowClass, 'admin-focus-ring transition hover:bg-admin-surface-muted')}
                onClick={() => openCapability('tools')}
              >
                <span className="flex w-full items-center gap-2">
                  <Plug className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
                  <span className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
                    <span className="shrink-0 text-v5-base font-medium text-admin">{t('studio.build.capabilities.tools')}</span>
                    <span className="min-w-0 truncate text-v5-sm text-admin-muted" data-testid="studio-cap-tools-trail">
                      {toolsTrail}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
                </span>
                <CapabilityChipStrip
                  items={toolChips}
                  moreLabel={(count) => t('studio.build.capabilities.moreChips', { count })}
                  testId="studio-cap-tools-chips"
                />
              </button>
            ) : null}
            {canKnowledge ? (
              <button
                type="button"
                className={cn(capRowClass, 'admin-focus-ring transition hover:bg-admin-surface-muted')}
                onClick={() => openCapability('knowledge')}
              >
                <span className="flex w-full items-center gap-2">
                  <BookOpen className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
                  <span className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
                    <span className="shrink-0 text-v5-base font-medium text-admin">
                      {t('studio.build.capabilities.knowledge')}
                    </span>
                    <span className="min-w-0 truncate text-v5-sm text-admin-muted" data-testid="studio-cap-knowledge-trail">
                      {knowledgeTrail}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
                </span>
                <CapabilityChipStrip
                  items={knowledgeChips}
                  moreLabel={(count) => t('studio.build.capabilities.moreChips', { count })}
                  testId="studio-cap-knowledge-chips"
                />
              </button>
            ) : null}
            {canPrompt ? (
              <button
                type="button"
                className={cn(capRowClass, 'admin-focus-ring transition hover:bg-admin-surface-muted')}
                onClick={() => openCapability('memory')}
              >
                <span className="flex w-full items-center gap-2">
                  <Brain className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
                  <span className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
                    <span className="shrink-0 text-v5-base font-medium text-admin">{t('studio.build.capabilities.memory')}</span>
                    <span className="min-w-0 truncate text-v5-sm text-admin-muted" data-testid="studio-cap-memory-trail">
                      {memoryTrail}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
                </span>
              </button>
            ) : null}
          </div>
        </BuildSection>
      </div>

      {capability != null && capabilityTitle != null ? (
        <FormDialog
          title={capabilityTitle}
          closeLabel={t('studio.build.capabilities.closeDrawer')}
          onClose={closeCapability}
          placement="end"
        >
          <div data-testid="studio-capability-panel" className="flex min-h-0 flex-col gap-3">
            {drawerTabs.length > 1 ? (
              <div
                role="tablist"
                aria-label={t('studio.build.capabilities.switchView')}
                data-testid="studio-cap-switcher"
                className="flex flex-wrap items-center gap-1 border-b border-admin-subtle pb-2"
              >
                {drawerTabs.map((tab) => {
                  const active = capability === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={cn(
                        'admin-focus-ring inline-flex min-h-11 items-center rounded-v5-sm px-2.5 text-v5-sm font-medium transition sm:min-h-0 sm:h-v5-sm',
                        active
                          ? 'bg-admin-surface-muted text-admin'
                          : 'text-admin-muted hover:bg-admin-surface-muted/60 hover:text-admin',
                      )}
                      onClick={() => openCapability(tab.id, true)}
                    >
                      {tab.label}
                    </button>
                  )
                })}
              </div>
            ) : null}
            <Suspense fallback={<RouteFallback />}>
              {capability === 'tools' ? (
                <AgentConfigToolsPage variant="studio" />
              ) : capability === 'knowledge' ? (
                <AgentConfigKnowledgePage variant="studio" />
              ) : capability === 'memory' ? (
                <AgentConfigMemoryPanel agentId={site.id} />
              ) : (
                <AgentConfigModelsPage variant="studio" />
              )}
            </Suspense>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}
