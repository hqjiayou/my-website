import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Maximize2, Plug, Search, Settings2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { FormDialog, Spinner } from '@/components/admin'
import { ErrorState, SettingsSaveBar } from '@/components/page'
import {
  MarkdownPromptEditor,
  type MarkdownPromptEditorHandle,
} from '@/components/admin/markdownPromptEditor'
import {
  adminDangerButtonMdClass,
  adminFieldClass,
  adminFormActionsClass,
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
} from '@/components/admin/controls'
import { v5GhostButtonClass, v5SecondaryButtonClass } from '@/components/admin/v5Controls'
import { useUnsavedDirtyKey } from '@/hooks/useUnsavedChangesGuard'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { PermissionGate, useHasPermission } from '@/router/permission'
import type { AiAgentPromptConfig } from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'

import { resolveDraftAfterSave, type PromptDraftFields } from './promptDraftSave'
import { Select } from '@/components/admin/select'

const PROMPT_MAX_LENGTH = 8000

type Draft = PromptDraftFields

function draftFromConfig(config: AiAgentPromptConfig): Draft {
  return {
    systemPrompt: config.systemPrompt ?? '',
    temperature: config.temperature == null ? '' : String(config.temperature),
  }
}

/** temperature 输入解析：空＝null（用 Provider 默认）；非法（非数或超出 0–2）返回 undefined。 */
function parseTemperature(raw: string): number | null | undefined {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < 0 || value > 2) return undefined
  return value
}

/**
 * 智能体 Prompt 工作台：主编辑器 | 辅助参数（Temperature/来源/模板/调试）| 底栏。
 * 保存竞态：请求期间继续编辑保留草稿 B；模板套用清空撤销历史。
 * 写操作互斥：save / load-template / save-as 不可并行，并用 writeSeq 丢弃过期成功回调。
 */
/** hideDebugLink：Studio 右栏已常驻 Playground，不再提供「运行调试」跳转。 */
/** variant=studio：Build 内嵌——主视觉是编辑器；Temperature/模板收入可折叠「高级」。 */
export function AgentAiPromptPanel({
  agentId,
  hideDebugLink = false,
  variant = 'default',
  onOpenCapability,
}: {
  agentId: number
  hideDebugLink?: boolean
  variant?: 'default' | 'studio'
  onOpenCapability?: (cap: 'tools' | 'knowledge' | 'memory' | 'models') => void
}) {
  const { t } = useTranslation('aiAdmin')
  const { t: tSites } = useTranslation('sites')
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.aiPromptUpdate)
  const studio = variant === 'studio'
  const [searchParams, setSearchParams] = useSearchParams()
  const promptDrawerOpen = studio && searchParams.get('prompt') === 'editor'
  const setPromptDrawer = (open: boolean) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (open) {
          next.delete('cap')
          next.set('prompt', 'editor')
        } else {
          next.delete('prompt')
        }
        return next
      },
      { replace: !open },
    )
  }
  const [draft, setDraft] = useState<Draft | null>(null)
  const [templateSelection, setTemplateSelection] = useState('')
  const [templateName, setTemplateName] = useState('')
  const [confirmingLoad, setConfirmingLoad] = useState(false)
  const [documentEpoch, setDocumentEpoch] = useState(0)
  const submittedRef = useRef<Draft | null>(null)
  const serverDraftRef = useRef<Draft | null>(null)
  /** 单调递增；每次发起写操作前 +1，成功回调仅在仍持有最新序号时落库到 UI。 */
  const writeSeqRef = useRef(0)
  const saveSeqRef = useRef(0)
  const loadSeqRef = useRef(0)
  const saveAsSeqRef = useRef(0)
  const editorRef = useRef<MarkdownPromptEditorHandle>(null)

  const configQueryKey = ['sites', agentId, 'ai', 'prompt'] as const
  const configQuery = useQuery({
    queryKey: configQueryKey,
    queryFn: () => aiApi.getAgentPromptConfig(agentId),
  })
  const skillCatalogQuery = useQuery({
    queryKey: ['ai', 'skill-catalog'],
    queryFn: () => aiApi.getSkillCatalog(),
    enabled: studio,
    retry: false,
  })
  const previewSkillsQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'preview', 'skills'],
    queryFn: () => aiApi.listPreviewSkills(agentId),
    enabled: studio,
    retry: false,
  })
  const mcpSelectionQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'mcp-selection'],
    queryFn: () => aiApi.getMcpSelection(agentId),
    enabled: studio,
    retry: false,
  })

  const templatesQuery = useQuery({
    queryKey: ['ai', 'prompt-templates'],
    queryFn: () => aiApi.listPromptTemplates(),
  })

  const server = configQuery.data
  const serverDraft = server ? draftFromConfig(server) : null
  // 供事件回调里的 setDraft 更新器读取最新服务端草稿；在 effect 里同步，不在渲染期写 ref。
  useEffect(() => {
    serverDraftRef.current = serverDraft
  })
  const current = draft ?? serverDraft
  const dirty =
    canUpdate &&
    draft != null &&
    serverDraft != null &&
    (draft.systemPrompt !== serverDraft.systemPrompt || draft.temperature !== serverDraft.temperature)
  useUnsavedDirtyKey(`agent-prompt-${agentId}`, dirty)
  const temperatureInvalid = current != null && parseTemperature(current.temperature) === undefined
  const templates = templatesQuery.data ?? []
  const charCount = current?.systemPrompt.length ?? 0
  const nearLimit = charCount >= PROMPT_MAX_LENGTH
  const overSoftWarn = charCount >= PROMPT_MAX_LENGTH - 200

  const bumpDocumentEpoch = () => setDocumentEpoch((epoch) => epoch + 1)

  const writeServerConfig = (config: AiAgentPromptConfig) => {
    queryClient.setQueryData(configQueryKey, config)
    void queryClient.invalidateQueries({ queryKey: ['sites'] })
  }

  const saveMutation = useMutation({
    mutationFn: (value: { systemPrompt: string; temperature: number | null }) =>
      aiApi.updateAgentPromptConfig(agentId, {
        systemPrompt: value.systemPrompt.trim() === '' ? null : value.systemPrompt,
        temperature: value.temperature,
        defaultSkillIds: server?.defaultSkillIds ?? [],
      }),
    onSuccess: (config) => {
      if (saveSeqRef.current !== writeSeqRef.current) {
        submittedRef.current = null
        return
      }
      writeServerConfig(config)
      const submitted = submittedRef.current
      const serverNext = draftFromConfig(config)
      setDraft((prev) =>
        submitted == null ? null : resolveDraftAfterSave(submitted, serverNext, prev),
      )
      submittedRef.current = null
      toast.success(t('prompts.saved'))
    },
    onError: (saveError: Error) => {
      if (saveSeqRef.current === writeSeqRef.current) {
        submittedRef.current = null
      }
      toast.error(saveError.message)
    },
  })

  const loadMutation = useMutation({
    mutationFn: () => aiApi.loadAgentPromptTemplate(agentId, Number(templateSelection)),
    onSuccess: (config) => {
      if (loadSeqRef.current !== writeSeqRef.current) return
      setConfirmingLoad(false)
      writeServerConfig(config)
      setDraft(null)
      bumpDocumentEpoch()
      toast.success(t('prompts.templateLoaded'))
    },
    onError: (loadError: Error) => toast.error(loadError.message),
  })

  const saveAsMutation = useMutation({
    mutationFn: () => aiApi.saveAgentPromptAsTemplate(agentId, templateName.trim()),
    onSuccess: () => {
      if (saveAsSeqRef.current !== writeSeqRef.current) return
      setTemplateName('')
      void queryClient.invalidateQueries({ queryKey: ['ai', 'prompt-templates'] })
      void queryClient.invalidateQueries({ queryKey: configQueryKey })
      void queryClient.invalidateQueries({ queryKey: ['sites'] })
      toast.success(t('prompts.templateSaved'))
    },
    onError: (saveAsError: Error) => toast.error(saveAsError.message),
  })

  const writeBusy =
    saveMutation.isPending || loadMutation.isPending || saveAsMutation.isPending

  function submitDraft() {
    if (!canUpdate || !current || writeBusy) return
    const temperature = parseTemperature(current.temperature)
    if (temperature === undefined) return
    const seq = ++writeSeqRef.current
    saveSeqRef.current = seq
    submittedRef.current = { ...current }
    saveMutation.mutate({ systemPrompt: current.systemPrompt, temperature })
  }

  function discardDraft() {
    if (writeBusy) return
    setDraft(null)
    bumpDocumentEpoch()
  }

  function confirmLoadTemplate() {
    if (!canUpdate || writeBusy || templateSelection === '') return
    const seq = ++writeSeqRef.current
    loadSeqRef.current = seq
    loadMutation.mutate()
  }

  function submitSaveAsTemplate() {
    if (!canUpdate || writeBusy || dirty || templateName.trim() === '') return
    const seq = ++writeSeqRef.current
    saveAsSeqRef.current = seq
    saveAsMutation.mutate()
  }

  function openFind() {
    editorRef.current?.openFind()
  }

  if (configQuery.isPending) {
    return <p className="text-v5-base text-admin-muted">{tSites('aiWorkspace.loading')}</p>
  }
  if (configQuery.isError || !current || !server) {
    return (
      // V5 复审 N5：共享错误态，本地化标题 + 重试，英文原文（如 Bad Gateway）收进「查看详情」
      <ErrorState
        compact
        detail={configQuery.error instanceof Error ? configQuery.error.message : null}
        onRetry={() => void configQuery.refetch()}
      />
    )
  }

  const sourceName =
    server.promptTemplateId == null
      ? t('prompts.sourceNone')
      : (server.promptTemplateName ?? `#${server.promptTemplateId}`)

  const statusLabel = !canUpdate
    ? t('prompts.readOnly')
    : saveMutation.isPending
      ? t('prompts.saving')
      : dirty
        ? tSites('aiWorkspace.chainPreset.dirty')
        : t('prompts.savedState')

  const onTemperatureChange = (temperature: string) => {
    if (!canUpdate || loadMutation.isPending) return
    setDraft((prev) => {
      const base = prev ?? serverDraftRef.current
      if (base == null) return { systemPrompt: '', temperature }
      if (base.temperature === temperature) return prev
      return { ...base, temperature }
    })
  }
  const parsedTemp = parseTemperature(current.temperature)
  // Build 参数行：Temperature 常驻可见（不再藏在「高级」里）；文本输入 + 滑块，无原生数字微调箭头。
  const studioTemperatureRow = (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-admin-subtle bg-admin-surface px-2.5 py-2"
      data-testid="studio-temperature-row"
    >
      <label className="text-v5-sm font-medium text-admin" htmlFor={`prompt-temp-${agentId}`}>
        {t('prompts.temperatureShort')}
      </label>
      <input
        id={`prompt-temp-${agentId}`}
        className="admin-focus-ring h-v5-md w-16 rounded-v5-sm border border-admin bg-admin-surface px-2 text-v5-base tabular-nums text-admin placeholder:text-admin-muted aria-[invalid=true]:border-danger"
        type="text"
        inputMode="decimal"
        value={current.temperature}
        placeholder={t('prompts.temperaturePlaceholder')}
        title={t('prompts.temperatureHint')}
        disabled={!canUpdate || loadMutation.isPending}
        readOnly={!canUpdate || loadMutation.isPending}
        aria-invalid={temperatureInvalid || undefined}
        onChange={(event) => onTemperatureChange(event.target.value)}
      />
      <input
        type="range"
        min={0}
        max={2}
        step={0.1}
        aria-label={t('prompts.temperature')}
        className="h-v5-md w-32 accent-primary"
        value={parsedTemp == null ? 1 : parsedTemp}
        disabled={!canUpdate || loadMutation.isPending}
        onChange={(event) => onTemperatureChange(event.target.value)}
      />
      <span className="min-w-0 text-v5-sm text-admin-muted">{t('prompts.temperatureHint')}</span>
      {temperatureInvalid ? (
        <span className="w-full text-v5-sm text-danger-emphasis" role="alert">
          {t('prompts.temperatureInvalid')}
        </span>
      ) : null}
    </div>
  )

  const openToolsDrawer = () => {
    if (onOpenCapability) {
      onOpenCapability('tools')
      return
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('prompt')
        next.set('cap', 'tools')
        return next
      },
      { replace: false },
    )
  }

  const boundSkillIds = server.defaultSkillIds ?? []
  const boundSkillSet = new Set(boundSkillIds.map((id) => id.toLowerCase()))
  const catalogSkillIds =
    (skillCatalogQuery.data?.skills ?? []).length > 0
      ? (skillCatalogQuery.data?.skills ?? []).map((s) => s.id)
      : (previewSkillsQuery.data ?? []).map((s) => s.id)
  const promptLower = current.systemPrompt.toLowerCase()
  const unboundSet = new Set<string>()
  if (studio && current.systemPrompt.trim() !== '') {
    for (const id of catalogSkillIds) {
      if (id.length < 3 || boundSkillSet.has(id.toLowerCase())) continue
      const escaped = id.replace(/[.*+?^$()|[\]\\]/g, '\\  const advancedFields = (')
      if (new RegExp(`(^|[^a-z0-9_-])${escaped}($|[^a-z0-9_-])`, 'i').test(promptLower)) {
        unboundSet.add(id)
      }
    }
    for (const match of current.systemPrompt.matchAll(/(?:^|[\s(])(?:@|tool:)([a-z][a-z0-9_-]{2,})/gi)) {
      const name = match[1]
      if (!boundSkillSet.has(name.toLowerCase())) {
        unboundSet.add(name)
      }
    }
  }
  const unboundSkills = Array.from(unboundSet)
  const mcpData = mcpSelectionQuery.data
  const mcpChipLabel =
    mcpData?.mode === 'CUSTOM'
      ? mcpData.serverNames.map((n) => `mcp:${n}`).join(', ')
      : mcpData?.mode === 'OFF'
        ? tSites('studio.build.capabilities.toolsTrailMcpOff')
        : mcpData?.mode === 'INHERIT'
          ? tSites('studio.build.capabilities.toolsTrailMcpInherit')
          : null

  const studioToolsStrip = (
    <div
      className="flex flex-col gap-1.5 border-t border-admin-subtle bg-admin-surface px-2.5 py-2"
      data-testid="studio-prompt-tools-strip"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-v5-sm font-medium text-admin-muted">
          <Plug className="h-3.5 w-3.5" aria-hidden />
          {t('prompts.boundToolsLabel')}
        </span>
        {boundSkillIds.length > 0 ? (
          boundSkillIds.map((id) => (
            <button
              key={id}
              type="button"
              onClick={openToolsDrawer}
              className="admin-focus-ring inline-flex items-center rounded-v5-sm border border-admin bg-admin-surface-muted px-1.5 py-0.5 font-mono text-v5-label text-admin transition hover:bg-admin-surface"
            >
              {id}
            </button>
          ))
        ) : (
          <button
            type="button"
            onClick={openToolsDrawer}
            className="admin-focus-ring text-v5-sm text-admin-muted underline-offset-2 hover:text-admin hover:underline"
          >
            {t('prompts.boundToolsEmpty')}
          </button>
        )}
        {mcpChipLabel ? (
          <button
            type="button"
            onClick={openToolsDrawer}
            className="admin-focus-ring inline-flex items-center rounded-v5-sm border border-admin-subtle px-1.5 py-0.5 text-v5-label text-admin-muted transition hover:border-admin hover:text-admin"
          >
            {mcpChipLabel}
          </button>
        ) : null}
      </div>
      {unboundSkills.length > 0 ? (
        <div
          role="status"
          data-testid="studio-prompt-unbound-warning"
          className="flex flex-wrap items-center justify-between gap-2 rounded-v5-sm border border-warning/40 bg-warning-muted px-2.5 py-1.5 text-v5-sm text-warning-emphasis"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {t('prompts.unboundWarning', { names: unboundSkills.join(', ') })}
          </span>
          <button
            type="button"
            className={v5SecondaryButtonClass}
            onClick={openToolsDrawer}
          >
            {t('prompts.bindNow')}
          </button>
        </div>
      ) : null}
    </div>
  )

  const advancedFields = (
    <div className={cn('space-y-5', studio ? 'pt-2' : '')}>
      {studio ? null : (
      <div className="grid gap-1.5">
        <label className="text-v5-base font-semibold text-admin" htmlFor={`prompt-temp-${agentId}`}>
          {t('prompts.temperature')}
        </label>
        <input
          id={`prompt-temp-${agentId}`}
          className={cn(adminFieldClass)}
          type="number"
          min={0}
          max={2}
          step={0.1}
          value={current.temperature}
          placeholder={t('prompts.temperaturePlaceholder')}
          title={t('prompts.temperatureHint')}
          disabled={!canUpdate || loadMutation.isPending}
          readOnly={!canUpdate || loadMutation.isPending}
          aria-invalid={temperatureInvalid || undefined}
          onChange={(event) => {
            if (!canUpdate || loadMutation.isPending) return
            const temperature = event.target.value
            setDraft((prev) => {
              const base = prev ?? serverDraftRef.current
              if (base == null) return { systemPrompt: '', temperature }
              if (base.temperature === temperature) return prev
              return { ...base, temperature }
            })
          }}
        />
        <p className="text-v5-sm text-admin-muted">{t('prompts.temperatureHint')}</p>
        {temperatureInvalid ? (
          <span className="text-v5-sm text-danger-emphasis" role="alert">
            {t('prompts.temperatureInvalid')}
          </span>
        ) : null}
      </div>
      )}

      <div className={cn('grid gap-1.5', studio && 'sm:grid-cols-[200px_minmax(0,1fr)] sm:items-start sm:gap-4')}>
        <label className="text-v5-base font-semibold text-admin sm:pt-1">{t('prompts.sourceLabel')}</label>
        <div className="grid gap-1">
          <div className={cn(adminFieldClass, 'flex items-center')}>{sourceName}</div>
          <p className="text-v5-sm text-admin-muted">{t('prompts.sourceCopyHint')}</p>
        </div>
      </div>

      <div className={cn('grid gap-1.5', studio && 'sm:grid-cols-[200px_minmax(0,1fr)] sm:items-start sm:gap-4')}>
        <label className="text-v5-base font-semibold text-admin sm:pt-1" htmlFor={`prompt-tpl-${agentId}`}>
          {t('prompts.templateLabel')}
        </label>
        <div className="grid gap-2">
        <Select
          id={`prompt-tpl-${agentId}`}
          className={adminFieldClass}
          value={templateSelection}
          disabled={!canUpdate || templatesQuery.isPending || writeBusy}
          onChange={(event) => setTemplateSelection(event.target.value)}
        >
          <option value="">{t('prompts.templateNone')}</option>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </Select>
        {canUpdate ? (
          <>
            {/* studio：顶栏无 Apply，收入高级区；default：Apply 仍在顶栏，此处不重复。 */}
            {studio ? (
              <div className="flex flex-wrap items-center gap-2">
                <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
                  <button
                    type="button"
                    className={adminSecondaryButtonClass}
                    disabled={templateSelection === '' || writeBusy}
                    onClick={() => (templateSelection && !writeBusy ? setConfirmingLoad(true) : undefined)}
                    title={t('prompts.loadTemplate')}
                  >
                    {t('prompts.loadTemplate')}
                  </button>
                </PermissionGate>
              </div>
            ) : null}
            <input
              className={adminFieldClass}
              value={templateName}
              onChange={(event) => setTemplateName(event.target.value)}
              placeholder={t('prompts.templateNamePlaceholder')}
              aria-label={t('prompts.templateNamePlaceholder')}
              disabled={writeBusy}
            />
            <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
              <button
                type="button"
                className={cn(adminSecondaryButtonClass, 'w-fit')}
                disabled={dirty || templateName.trim() === '' || writeBusy}
                onClick={submitSaveAsTemplate}
              >
                {saveAsMutation.isPending ? <Spinner /> : null}
                {t('prompts.saveAsTemplate')}
              </button>
            </PermissionGate>
          </>
        ) : null}
        <Link
          to={ROUTES.ai.promptTemplates}
          className="admin-touch-link inline-flex items-center gap-1.5 text-v5-base font-medium text-primary underline-offset-2 hover:underline"
        >
          <Settings2 className="h-4 w-4" aria-hidden />
          {t('prompts.manageTemplates')}
        </Link>
        </div>
      </div>

      {studio ? null : (
      <div className="grid gap-1.5">
        <label className="text-v5-base font-semibold text-admin">{t('prompts.debugBehavior')}</label>
        <p className="text-v5-sm text-admin-muted">{t('prompts.previewUsesSaved')}</p>
        {hideDebugLink ? null : (
          <Link to={ROUTES.apps.agent(agentId)} className={cn(adminSecondaryButtonClass, 'w-fit')}>
            {tSites('workspace.actions.debug')} ↗
          </Link>
        )}
      </div>
      )}
    </div>
  )

  return (
    <div className={cn('flex flex-col gap-4', studio ? 'min-h-0' : 'min-h-0 flex-1')}>
      {studio ? null : (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-v5-title font-semibold tracking-[-0.25px] text-admin">
              {t('prompts.systemPrompt')}
            </h2>
            <p className="mt-0.5 text-v5-sm text-admin-muted">{t('prompts.previewUsesSaved')}</p>
          </div>
          {canUpdate ? (
            <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
              <button
                type="button"
                className={adminSecondaryButtonClass}
                disabled={templateSelection === '' || writeBusy}
                onClick={() => (templateSelection && !writeBusy ? setConfirmingLoad(true) : undefined)}
                title={t('prompts.loadTemplate')}
              >
                {t('prompts.loadTemplate')}
              </button>
            </PermissionGate>
          ) : null}
        </div>
      )}

      <div
        className={cn(
          'grid min-h-0 grid-cols-1',
          studio ? 'gap-3' : 'gap-5 flex-1',
          !studio && '@[44rem]:grid-cols-[minmax(0,1fr)_248px]',
        )}
      >
        <div
          className={cn(
            'flex min-w-0 flex-col overflow-hidden border border-admin',
            // studio：外壳随「高级」增高；编辑区固定高度且只让 CodeMirror 滚，禁止外层再出一条滚动条。
            studio ? 'shrink-0 rounded-md' : 'min-h-[320px] rounded-v5-md',
          )}
        >
          <div
            className={cn(
              'flex shrink-0 items-center justify-between gap-2 border-b border-admin bg-admin-surface-muted px-2.5',
              studio ? 'h-v5-md' : 'h-v5-row px-3',
            )}
          >
            {studio ? (
              // 已保存由顶栏 Draft 表达；此处只在未保存 / 保存中 / 只读时显示，避免双「已保存」。
              !canUpdate || dirty || saveMutation.isPending ? (
                <span className="min-w-0 truncate text-v5-sm text-admin-muted" role="status">
                  {statusLabel}
                </span>
              ) : (
                <span className="min-w-0" />
              )
            ) : (
              <b className="text-v5-sm font-semibold text-admin">{t('prompts.systemPrompt')}</b>
            )}
            <div className="flex shrink-0 items-center gap-1.5">
              {studio ? null : <span className="hidden text-v5-sm text-admin-muted sm:inline">Markdown</span>}
              {canUpdate ? (
                <button
                  type="button"
                  className={v5GhostButtonClass}
                  onClick={openFind}
                  title={t('prompts.findShortcut')}
                >
                  <Search className="h-3.5 w-3.5" aria-hidden />
                  {t('prompts.find')}
                </button>
              ) : null}
              {studio ? (
                <button
                  type="button"
                  className={v5GhostButtonClass}
                  onClick={() => setPromptDrawer(true)}
                  title={t('prompts.expandEditor')}
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden />
                  {t('prompts.expandEditor')}
                </button>
              ) : null}
            </div>
          </div>
          <div
            className={cn(
              'min-h-0',
              // studio：固定编辑视口；default：外层 pane 滚，编辑器可撑高。
              studio ? 'overflow-hidden' : 'admin-pane-scroll flex-1',
            )}
          >
            <MarkdownPromptEditor
              ref={editorRef}
              value={current.systemPrompt}
              onChange={(systemPrompt) => {
                if (!canUpdate || loadMutation.isPending) return
                setDraft((prev) => {
                  const base = prev ?? serverDraftRef.current
                  if (base == null) return { systemPrompt, temperature: '' }
                  if (base.systemPrompt === systemPrompt) return prev
                  return { ...base, systemPrompt }
                })
              }}
              ariaLabel={t('prompts.systemPrompt')}
              placeholder={t('prompts.systemPromptHint')}
              maxLength={PROMPT_MAX_LENGTH}
              documentEpoch={documentEpoch}
              readOnly={!canUpdate || loadMutation.isPending}
              className={studio ? undefined : 'h-full min-h-[320px]'}
              minHeightClassName={studio ? 'min-h-0' : undefined}
              showLineNumbers={!studio}
              autoHeight={studio}
            />
          </div>
          <div
            className={cn(
              'flex shrink-0 items-center border-t border-admin bg-admin-surface-muted px-2.5',
              studio ? 'h-7 justify-end' : 'h-10 justify-between px-3',
            )}
          >
            {studio ? null : <span className="text-v5-sm text-admin-muted">{t('prompts.editorHint')}</span>}
            <span
              className={cn(
                'text-v5-sm tabular-nums',
                nearLimit ? 'text-danger-emphasis' : overSoftWarn ? 'text-warning-emphasis' : 'text-admin-muted',
              )}
              role="status"
            >
              {t('prompts.charCount', { count: charCount, max: PROMPT_MAX_LENGTH })}
            </span>
          </div>
          {studio ? studioToolsStrip : null}
          {studio ? studioTemperatureRow : null}
          {studio ? (
            // 收进指令卡底边：不再漂在卡外被底边裁切；展开只加高本卡。
            <details className="border-t border-admin-subtle bg-admin-surface">
              <summary className="admin-focus-ring flex min-h-11 cursor-pointer list-none items-center px-2.5 py-2 text-v5-sm font-medium text-admin-muted marker:content-none hover:text-admin sm:min-h-0 [&::-webkit-details-marker]:hidden">
                <span className="inline-flex items-center gap-1.5">
                  <Settings2 className="h-3.5 w-3.5" aria-hidden />
                  {t('prompts.advanced')}
                </span>
              </summary>
              <div className="max-w-xl px-2.5 pb-3">{advancedFields}</div>
            </details>
          ) : null}
        </div>

        {studio ? null : <aside className="admin-pane-scroll min-w-0">{advancedFields}</aside>}
      </div>

      {studio ? null : (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-admin bg-admin-surface py-3">
          <span className="text-v5-sm text-admin-muted" role="status">
            {statusLabel}
          </span>
          {canUpdate ? (
            <div className="flex items-center gap-2">
              {dirty ? (
                <button
                  type="button"
                  className={adminGhostButtonClass}
                  disabled={writeBusy}
                  onClick={discardDraft}
                >
                  {t('prompts.discard')}
                </button>
              ) : null}
              <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
                <button
                  type="button"
                  className={adminPrimaryButtonClass}
                  disabled={!dirty || writeBusy || temperatureInvalid}
                  onClick={submitDraft}
                >
                  {saveMutation.isPending ? <Spinner /> : null}
                  {saveMutation.isPending ? t('prompts.saving') : t('prompts.save')}
                </button>
              </PermissionGate>
            </div>
          ) : null}
        </div>
      )}

      {studio && canUpdate ? (
        <SettingsSaveBar
          id={`agent-prompt-bar-${agentId}`}
          dirty={dirty}
          saving={saveMutation.isPending}
          onSave={() => {
            if (temperatureInvalid || writeBusy) return
            submitDraft()
          }}
          onDiscard={discardDraft}
        />
      ) : null}

      {promptDrawerOpen ? (
        <FormDialog
          title={t('prompts.editorDrawerTitle')}
          closeLabel={t('prompts.loadConfirmCancel')}
          onClose={() => setPromptDrawer(false)}
          placement="end"
          wide
        >
          {/* 与 Build 共用同一份草稿：关闭抽屉不丢改动，保存仍走底部保存栏 / ⌘S。 */}
          <div className="flex h-full min-h-0 flex-col gap-2" data-testid="prompt-editor-drawer">
            <div className="min-h-0 flex-1 overflow-hidden rounded-v5-md border border-admin">
              <MarkdownPromptEditor
                value={current.systemPrompt}
                onChange={(systemPrompt) => {
                  if (!canUpdate || loadMutation.isPending) return
                  setDraft((prev) => {
                    const base = prev ?? serverDraftRef.current
                    if (base == null) return { systemPrompt, temperature: '' }
                    if (base.systemPrompt === systemPrompt) return prev
                    return { ...base, systemPrompt }
                  })
                }}
                ariaLabel={t('prompts.editorDrawerTitle')}
                placeholder={t('prompts.systemPromptHint')}
                maxLength={PROMPT_MAX_LENGTH}
                documentEpoch={documentEpoch}
                readOnly={!canUpdate || loadMutation.isPending}
                className="h-full"
                minHeightClassName="min-h-[60vh]"
                showLineNumbers={false}
              />
            </div>
            <div className="overflow-hidden rounded-v5-md border border-admin-subtle">{studioToolsStrip}</div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-v5-sm text-admin-muted" role="status">{statusLabel}</span>
              <span className="text-v5-sm tabular-nums text-admin-muted">
                {t('prompts.charCount', { count: charCount, max: PROMPT_MAX_LENGTH })}
              </span>
            </div>
            {dirty ? (
              <div className="flex justify-end gap-2">
                <button type="button" className={v5GhostButtonClass} disabled={writeBusy} onClick={discardDraft}>
                  {t('prompts.discard')}
                </button>
                <button
                  type="button"
                  className={v5SecondaryButtonClass}
                  disabled={writeBusy || temperatureInvalid}
                  onClick={submitDraft}
                >
                  {saveMutation.isPending ? <Spinner /> : null}
                  {saveMutation.isPending ? t('prompts.saving') : t('prompts.save')}
                </button>
              </div>
            ) : null}
          </div>
        </FormDialog>
      ) : null}

      {confirmingLoad ? (
        <FormDialog
          title={t('prompts.loadConfirmTitle')}
          closeLabel={t('prompts.loadConfirmCancel')}
          onClose={() => setConfirmingLoad(false)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">
            {t('prompts.loadConfirmBody', {
              name: templates.find((template) => template.id === Number(templateSelection))?.name ?? '',
            })}
          </p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              onClick={() => setConfirmingLoad(false)}
            >
              {t('prompts.loadConfirmCancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={writeBusy}
              onClick={confirmLoadTemplate}
            >
              {loadMutation.isPending ? <Spinner /> : null}
              {t('prompts.loadConfirmAction')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}
