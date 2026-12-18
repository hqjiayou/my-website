import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Brain, ChevronRight, FileText, Plug, Wrench } from 'lucide-react'
import { lazy, Suspense, useLayoutEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { CapabilityChipGroup, FormDialog, ModelPicker, ModelPickerCapsule, type CapabilityChipItem } from '@/components/admin'
import { RouteFallback } from '@/components/page'
import { adminDangerButtonMdClass, adminFormActionsClass, adminSecondaryButtonClass } from '@/components/admin/controls'
import { useFormDialogIsDirty } from '@/hooks/useFormDialogDirty'
import {
  allowNextStudioCapNavigation,
  setUnsavedDirtyKey,
  STUDIO_CAP_DRAWER_DIRTY_KEY,
} from '@/hooks/unsavedDirtyStore'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import type { AiChainMode, AiMcpSelectionMode, AiModelEntry } from '@/types/ai'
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
function CapabilityDrawerSwitcher({
  tabs,
  activeId,
  ariaLabel,
  onSwitch,
}: {
  tabs: Array<{ id: StudioCapability; label: string }>
  activeId: StudioCapability
  ariaLabel: string
  onSwitch: (id: StudioCapability) => void
}) {
  const { t: tCommon } = useTranslation('common')
  const isDirty = useFormDialogIsDirty()
  const [pendingTab, setPendingTab] = useState<StudioCapability | null>(null)

  if (tabs.length <= 1) return null

  return (
    <>
      <div
        role="tablist"
        aria-label={ariaLabel}
        data-testid="studio-cap-switcher"
        className="flex flex-wrap items-center gap-1 border-b border-admin-subtle pb-2"
      >
        {tabs.map((tab) => {
          const active = activeId === tab.id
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
              onClick={() => {
                if (tab.id === activeId) return
                if (isDirty) {
                  setPendingTab(tab.id)
                  return
                }
                onSwitch(tab.id)
              }}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {pendingTab != null ? (
        <FormDialog
          title={tCommon('unsavedChanges.title')}
          closeLabel={tCommon('unsavedChanges.stay')}
          onClose={() => setPendingTab(null)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">{tCommon('unsavedChanges.body')}</p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setPendingTab(null)}>
              {tCommon('unsavedChanges.stay')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              onClick={() => {
                const target = pendingTab
                setPendingTab(null)
                // 已在此確認放棄：放行隨後的 cap 導航，避免守衛二次彈窗。
                allowNextStudioCapNavigation()
                onSwitch(target)
              }}
            >
              {tCommon('unsavedChanges.leave')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </>
  )
}

/**
 * 抽屜 dirty 橋接：面板經 FormDialog 上報的 dirty 同步登記到未保存守衛 store，
 * 使 cap search 導航（後退/深鏈/編程式）卸載抽屜前也被攔截確認，不只 Esc/遮罩/頁籤。
 * 須渲染在 FormDialog 內（讀其 dirty context）；卸載時自動清除登記。
 */
function CapabilityDrawerDirtyBridge() {
  const isDirty = useFormDialogIsDirty()
  // layout effect：dirty 一上報就在下一次導航判定前登記；卸載清除。
  useLayoutEffect(() => {
    setUnsavedDirtyKey(STUDIO_CAP_DRAWER_DIRTY_KEY, isDirty)
    return () => setUnsavedDirtyKey(STUDIO_CAP_DRAWER_DIRTY_KEY, false)
  }, [isDirty])
  return null
}

function parseStudioCapability(value: string | null): StudioCapability | null {
  if (value === 'tools' || value === 'knowledge' || value === 'models' || value === 'memory') return value
  return null
}

function BuildSection({
  title,
  description,
  action,
  testId,
  children,
}: {
  title: string
  description?: string
  action?: ReactNode
  testId?: string
  children: ReactNode
}) {
  return (
    <section className="space-y-2" data-testid={testId}>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-v5-section font-semibold text-admin">{title}</h2>
          {description ? <p className="mt-0.5 text-v5-sm text-admin-muted">{description}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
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
  const canUpdateModel = useHasPermission(PERMISSION_CODES.aiModelUpdate)
  const canChain = canPrompt || canModel
  const queryClient = useQueryClient()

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

  // ModelPicker 真切換：選中條目升為其模式主用（保留其餘備援序），保存後以服務端
  // 返回的整鏈讀回為準；不再點任何模型都只開抽屉丟選擇（#299 §9-11）。
  const switchPrimaryMutation = useMutation({
    mutationFn: (entry: AiModelEntry) => {
      const mode: AiChainMode = entry.mode === 'CLI' ? 'CLI' : 'KEY'
      const current = mode === 'KEY' ? (chainQuery.data?.keyEntryIds ?? []) : (chainQuery.data?.cliEntryIds ?? [])
      const next = [entry.id, ...current.filter((id) => id !== entry.id)]
      return aiApi.updateAgentChain(site.id, mode, next)
    },
    onSuccess: (saved, entry) => {
      queryClient.setQueryData(queryKeys.sites.ai.chain(site.id), saved)
      void queryClient.invalidateQueries({ queryKey: ['sites', site.id, 'ai'] })
      toast.success(t('studio.build.model.switchedPrimary', { name: entry.displayName || entry.modelSpec }))
    },
    onError: (error: Error) => toast.error(error.message),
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
    // FormDialog 已處理 dirty 確認（或本來不 dirty）：放行這次 cap 導航，不二次彈窗。
    allowNextStudioCapNavigation()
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

  const toolChips: CapabilityChipItem[] = []
  if (canPrompt && !promptConfigQuery.isError && promptConfigQuery.data) {
    for (const id of promptConfigQuery.data.defaultSkillIds) {
      toolChips.push({
        id: `skill:${id}`,
        label: id,
        icon: <Wrench className="h-3 w-3" />,
        tone: 'active',
        mono: true,
      })
    }
  }
  if (canPrompt && !mcpSelectionQuery.isError && mcpSelectionQuery.data) {
    if (mcpSelectionQuery.data.mode === 'CUSTOM') {
      for (const name of mcpSelectionQuery.data.serverNames) {
        toolChips.push({
          id: `mcp:${name}`,
          label: `mcp:${name}`,
          icon: <Plug className="h-3 w-3" />,
          tone: 'active',
          mono: true,
        })
      }
    } else if (mcpSelectionQuery.data.mode === 'INHERIT') {
      toolChips.push({
        id: 'mcp:inherit',
        label: t('studio.build.capabilities.toolsTrailMcpInherit'),
        icon: <Plug className="h-3 w-3" />,
        tone: 'active',
      })
    } else if (mcpSelectionQuery.data.mode === 'OFF') {
      toolChips.push({
        id: 'mcp:off',
        label: t('studio.build.capabilities.toolsTrailMcpOff'),
        icon: <Plug className="h-3 w-3" />,
        tone: 'neutral',
      })
    }
  }

  const linkedBases =
    canKnowledge && !knowledgeBasesQuery.isError && knowledgeBasesQuery.data
      ? knowledgeBasesQuery.data.filter(
          (base) => base.agentId === site.id || base.linkedAgentIds.includes(site.id),
        )
      : []
  const totalLinkedFiles = linkedBases.reduce((acc, base) => acc + (base.documentCount ?? 0), 0)
  const knowledgeChips: CapabilityChipItem[] = [
    ...linkedBases.map((base) => ({
      id: `kb:${base.id}`,
      label: base.name,
      icon: <BookOpen className="h-3 w-3" />,
      tone: 'active' as const,
    })),
    ...(totalLinkedFiles > 0
      ? [
          {
            id: 'kb:files-total',
            label: t('studio.build.capabilities.filesCount', { count: totalLinkedFiles }),
            icon: <FileText className="h-3 w-3" />,
            tone: 'neutral' as const,
          },
        ]
      : []),
  ]

  const memoryChips: CapabilityChipItem[] =
    canPrompt && memorySummaryQuery.data
      ? [
          {
            id: 'memory:mode',
            label: t(memoryModeLabelKey(memorySummaryQuery.data.memoryMode)),
            icon: <Brain className="h-3 w-3" />,
            tone:
              memorySummaryQuery.data.memoryMode === 'ON'
                ? 'active'
                : memorySummaryQuery.data.memoryMode === 'READ_ONLY'
                  ? 'warning'
                  : 'neutral',
          },
        ]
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
        return (
          <ModelPickerCapsule
            key={mode}
            mode={mode}
            label={t('studio.build.model.notConfigured')}
            empty
          />
        )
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
      return (
        <ModelPickerCapsule
          key={mode}
          mode={mode}
          label={label}
          modelSpec={primary?.modelSpec}
          detail={detail}
        />
      )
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
      {/* Build 主面始终保留：抽屉叠在上面，不必「返回」、也不卸 Prompt。
          G3-C 文檔流：內容上限 880（55rem），余寬留白不拉長行寬。 */}
      <div className="@container w-full max-w-[55rem] space-y-5" data-testid="studio-build-doc">
        <BuildSection
          title={t('studio.build.model.title')}
          action={
            canModel && modelEntriesQuery.data && modelEntriesQuery.data.length > 0 ? (
              <ModelPicker
                entries={modelEntriesQuery.data}
                activeEntryIds={[
                  ...(chainQuery.data?.cliEntryIds.slice(0, 1) ?? []),
                  ...(chainQuery.data?.keyEntryIds.slice(0, 1) ?? []),
                ]}
                disabled={!canUpdateModel || switchPrimaryMutation.isPending || chainQuery.isPending}
                onSelect={(entry) => switchPrimaryMutation.mutate(entry)}
                triggerLabel={t('studio.build.model.quickSwitch')}
                searchPlaceholder={t('studio.build.model.searchPlaceholder')}
                emptyLabel={t('studio.build.model.emptyEntries')}
                manageLabel={t('studio.build.model.manageChain')}
                manageHint={t('studio.build.model.manageHint')}
                onManage={() => openCapability('models')}
              />
            ) : undefined
          }
        >
          {modelNode}
        </BuildSection>

        {/* Capabilities 摘要進首屏（#299 G3-C）：編輯器自適應高度可能把完整
            Capabilities 節推到首屏外，先在模型節後給一行摘要，完整節在下方。 */}
        {canPrompt || canKnowledge ? (
          <div
            data-testid="build-capabilities-summary"
            className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 rounded-v5-md border border-admin bg-admin-surface px-3 py-2"
          >
            <span className="shrink-0 text-v5-base font-semibold text-admin">
              {t('studio.build.capabilities.summaryLabel')}
            </span>
            {canPrompt ? (
              <span className="min-w-0 truncate text-v5-sm text-admin-muted">
                {t('studio.build.capabilities.tools')}：{toolsTrail}
              </span>
            ) : null}
            {canKnowledge ? (
              <span className="min-w-0 truncate text-v5-sm text-admin-muted">
                {t('studio.build.capabilities.knowledge')}：{knowledgeTrail}
              </span>
            ) : null}
            {canPrompt ? (
              <span className="min-w-0 truncate text-v5-sm text-admin-muted">
                {t('studio.build.capabilities.memory')}：{memoryTrail}
              </span>
            ) : null}
          </div>
        ) : null}

        <BuildSection
          title={t('studio.build.instructions.title')}
          description={t('studio.build.instructions.saveNotPublish')}
        >
          {canPrompt ? (
            <AgentAiPromptPanel key={site.id} agentId={site.id} hideDebugLink variant="studio" onOpenCapability={(cap) => openCapability(cap)} />
          ) : (
            <p className="text-v5-base text-admin-muted">{t('aiWorkspace.noPermission')}</p>
          )}
        </BuildSection>

        <BuildSection title={t('studio.build.parameters.title')} testId="build-parameters">
          <div className={cn(capsShellClass, 'px-3 py-2.5')}>
            <dl className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] gap-x-3 gap-y-1 text-v5-base">
              <dt className="text-admin-muted">{t('studio.build.parameters.temperatureSaved')}</dt>
              <dd className="min-w-0 text-admin" data-testid="build-temperature-saved">
                {!canPrompt || promptConfigQuery.isError
                  ? t('studio.build.parameters.unknown')
                  : promptConfigQuery.isPending
                    ? t('aiWorkspace.loading')
                    : promptConfigQuery.data?.temperature == null
                      ? t('studio.build.parameters.temperatureDefault')
                      : String(promptConfigQuery.data.temperature)}
              </dd>
            </dl>
            <p className="mt-1.5 text-v5-sm text-admin-muted">{t('studio.build.parameters.temperatureHint')}</p>
          </div>
        </BuildSection>

        <BuildSection title={t('studio.build.capabilities.title')} testId="build-capabilities">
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
                <CapabilityChipGroup
                  className="pl-6"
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
                <CapabilityChipGroup
                  className="pl-6"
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
                <CapabilityChipGroup
                  className="pl-6"
                  items={memoryChips}
                  moreLabel={(count) => t('studio.build.capabilities.moreChips', { count })}
                  testId="studio-cap-memory-chips"
                />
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
            <CapabilityDrawerDirtyBridge />
            <CapabilityDrawerSwitcher
              tabs={drawerTabs}
              activeId={capability}
              ariaLabel={t('studio.build.capabilities.switchView')}
              onSwitch={(id) => openCapability(id, true)}
            />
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
