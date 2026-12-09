import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Settings2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { FormDialog, Spinner } from '@/components/admin'
import { MarkdownPromptEditor } from '@/components/admin/markdownPromptEditor'
import {
  adminDangerButtonMdClass,
  adminFieldClass,
  adminFormActionsClass,
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
} from '@/components/admin/controls'
import { useUnsavedDirtyKey } from '@/hooks/useUnsavedChangesGuard'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { PermissionGate } from '@/router/permission'
import type { AiAgentPromptConfig } from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'

type Draft = {
  systemPrompt: string
  temperature: string
}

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
 * 智能体 Prompt 配置：V3 editorgrid（主编辑 + 248px 参数栏 + SaveBar）。
 * 保存语义与未保存守卫不变；无草稿试跑 API，参数栏标明仅测已保存配置。
 */
export function AgentAiPromptPanel({ agentId }: { agentId: number }) {
  const { t } = useTranslation('aiAdmin')
  const { t: tSites } = useTranslation('sites')
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [templateSelection, setTemplateSelection] = useState('')
  const [templateName, setTemplateName] = useState('')
  const [confirmingLoad, setConfirmingLoad] = useState(false)

  const configQueryKey = ['sites', agentId, 'ai', 'prompt'] as const
  const configQuery = useQuery({
    queryKey: configQueryKey,
    queryFn: () => aiApi.getAgentPromptConfig(agentId),
  })
  const templatesQuery = useQuery({
    queryKey: ['ai', 'prompt-templates'],
    queryFn: () => aiApi.listPromptTemplates(),
  })

  const server = configQuery.data
  const serverDraft = server ? draftFromConfig(server) : null
  const current = draft ?? serverDraft
  const dirty =
    draft != null &&
    serverDraft != null &&
    (draft.systemPrompt !== serverDraft.systemPrompt || draft.temperature !== serverDraft.temperature)
  useUnsavedDirtyKey(`agent-prompt-${agentId}`, dirty)
  const temperatureInvalid = current != null && parseTemperature(current.temperature) === undefined
  const templates = templatesQuery.data ?? []

  const applySavedConfig = (config: AiAgentPromptConfig) => {
    queryClient.setQueryData(configQueryKey, config)
    setDraft(null)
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
      applySavedConfig(config)
      toast.success(t('prompts.saved'))
    },
    onError: (saveError: Error) => toast.error(saveError.message),
  })

  const loadMutation = useMutation({
    mutationFn: () => aiApi.loadAgentPromptTemplate(agentId, Number(templateSelection)),
    onSuccess: (config) => {
      setConfirmingLoad(false)
      applySavedConfig(config)
      toast.success(t('prompts.templateLoaded'))
    },
    onError: (loadError: Error) => toast.error(loadError.message),
  })

  const saveAsMutation = useMutation({
    mutationFn: () => aiApi.saveAgentPromptAsTemplate(agentId, templateName.trim()),
    onSuccess: () => {
      setTemplateName('')
      void queryClient.invalidateQueries({ queryKey: ['ai', 'prompt-templates'] })
      void queryClient.invalidateQueries({ queryKey: configQueryKey })
      void queryClient.invalidateQueries({ queryKey: ['sites'] })
      toast.success(t('prompts.templateSaved'))
    },
    onError: (saveAsError: Error) => toast.error(saveAsError.message),
  })

  function submitDraft() {
    if (!current) return
    const temperature = parseTemperature(current.temperature)
    if (temperature === undefined) return
    saveMutation.mutate({ systemPrompt: current.systemPrompt, temperature })
  }

  if (configQuery.isPending) {
    return <p className="text-sm text-admin-muted">{tSites('aiWorkspace.loading')}</p>
  }
  if (configQuery.isError || !current || !server) {
    return (
      <div className="rounded-lg border border-danger/35 bg-danger-muted px-4 py-3 text-sm text-danger-emphasis" role="alert">
        <p>{configQuery.error instanceof Error ? configQuery.error.message : tSites('aiWorkspace.error')}</p>
        <button type="button" className="admin-focus-ring mt-2 underline" onClick={() => void configQuery.refetch()}>
          {tSites('aiWorkspace.retry')}
        </button>
      </div>
    )
  }

  const sourceName =
    server.promptTemplateId == null
      ? t('prompts.sourceNone')
      : (server.promptTemplateName ?? `#${server.promptTemplateId}`)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <div>
          <h2 className="text-[19px] font-semibold tracking-[-0.25px] text-admin">
            {t('prompts.systemPrompt', { defaultValue: 'System Prompt' })}
          </h2>
          <p className="mt-0.5 text-xs text-admin-muted">{t('prompts.previewUsesSaved')}</p>
        </div>
        <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
          <button
            type="button"
            className={adminSecondaryButtonClass}
            disabled={templateSelection === '' || loadMutation.isPending}
            onClick={() => (templateSelection ? setConfirmingLoad(true) : undefined)}
            title={t('prompts.loadTemplate')}
          >
            {t('prompts.loadTemplate')}
          </button>
        </PermissionGate>
      </div>

      <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_248px]">
        <div className="flex min-h-[320px] min-w-0 flex-col overflow-hidden rounded-[7px] border border-admin">
          <div className="flex h-10 shrink-0 items-center justify-between border-b border-admin bg-admin-surface-muted px-3">
            <b className="text-xs font-semibold text-admin">{t('prompts.systemPrompt')}</b>
            <span className="text-xs text-admin-muted">Markdown</span>
          </div>
          <div className="min-h-0 flex-1">
            <MarkdownPromptEditor
              value={current.systemPrompt}
              onChange={(systemPrompt) => setDraft({ ...current, systemPrompt })}
              ariaLabel={t('prompts.systemPrompt')}
              placeholder={t('prompts.systemPromptHint')}
              className="h-full min-h-[320px]"
            />
          </div>
          <div className="flex h-10 shrink-0 items-center justify-between border-t border-admin bg-admin-surface-muted px-3">
            <span className="text-xs text-admin-muted">{t('prompts.previewUsesSaved')}</span>
            <span className="text-xs tabular-nums text-admin-muted">
              {current.systemPrompt.length} / 8000
            </span>
          </div>
        </div>

        <aside className="min-w-0">
          <div className="mb-5 grid gap-1.5">
            <label className="text-[13px] font-semibold text-admin" htmlFor={`prompt-temp-${agentId}`}>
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
              aria-invalid={temperatureInvalid || undefined}
              onChange={(event) => setDraft({ ...current, temperature: event.target.value })}
            />
            <p className="text-xs text-admin-muted">{t('prompts.temperatureHint')}</p>
            {temperatureInvalid ? (
              <span className="text-xs text-danger-emphasis" role="alert">
                {t('prompts.temperatureInvalid')}
              </span>
            ) : null}
          </div>

          <div className="mb-5 grid gap-1.5">
            <label className="text-[13px] font-semibold text-admin">{t('prompts.sourceLabel')}</label>
            <div className={cn(adminFieldClass, 'flex items-center')}>{sourceName}</div>
            <p className="text-xs text-admin-muted">{t('prompts.sourceCopyHint')}</p>
          </div>

          <div className="mb-5 grid gap-1.5">
            <label className="text-[13px] font-semibold text-admin" htmlFor={`prompt-tpl-${agentId}`}>
              {t('prompts.templateLabel')}
            </label>
            <select
              id={`prompt-tpl-${agentId}`}
              className={adminFieldClass}
              value={templateSelection}
              disabled={templatesQuery.isPending}
              onChange={(event) => setTemplateSelection(event.target.value)}
            >
              <option value="">{t('prompts.templateNone')}</option>
              {templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
            <input
              className={adminFieldClass}
              value={templateName}
              onChange={(event) => setTemplateName(event.target.value)}
              placeholder={t('prompts.templateNamePlaceholder')}
              aria-label={t('prompts.templateNamePlaceholder')}
            />
            <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
              <button
                type="button"
                className={adminSecondaryButtonClass}
                disabled={dirty || templateName.trim() === '' || saveAsMutation.isPending}
                onClick={() => saveAsMutation.mutate()}
              >
                {saveAsMutation.isPending ? <Spinner /> : null}
                {t('prompts.saveAsTemplate')}
              </button>
            </PermissionGate>
            <Link
              to={ROUTES.ai.promptTemplates}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-2 hover:underline"
            >
              <Settings2 className="h-4 w-4" aria-hidden />
              {t('prompts.manageTemplates')}
            </Link>
          </div>

          <div className="grid gap-1.5">
            <label className="text-[13px] font-semibold text-admin">
              {t('prompts.debugBehavior', { defaultValue: '调试行为' })}
            </label>
            <p className="text-xs text-admin-muted">{t('prompts.previewUsesSaved')}</p>
            <Link to={ROUTES.apps.agentDebug(agentId)} className={cn(adminSecondaryButtonClass, 'w-fit')}>
              {tSites('workspace.actions.debug')} ↗
            </Link>
          </div>
        </aside>
      </div>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-admin bg-admin-surface py-3">
        <span className="text-xs text-admin-muted" role="status">
          {dirty ? tSites('aiWorkspace.chainPreset.dirty') : t('prompts.savedState', { defaultValue: '已保存' })}
        </span>
        <div className="flex items-center gap-2">
          {dirty ? (
            <button
              type="button"
              className={adminGhostButtonClass}
              disabled={saveMutation.isPending}
              onClick={() => setDraft(null)}
            >
              {t('prompts.discard')}
            </button>
          ) : null}
          <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
            <button
              type="button"
              className={adminPrimaryButtonClass}
              disabled={!dirty || saveMutation.isPending || temperatureInvalid}
              onClick={submitDraft}
            >
              {saveMutation.isPending ? <Spinner /> : null}
              {t('prompts.save')}
            </button>
          </PermissionGate>
        </div>
      </div>

      {confirmingLoad ? (
        <FormDialog
          title={t('prompts.loadConfirmTitle')}
          closeLabel={t('prompts.loadConfirmCancel')}
          onClose={() => setConfirmingLoad(false)}
          size="s"
          danger
        >
          <p className="text-sm text-admin">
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
              disabled={loadMutation.isPending}
              onClick={() => loadMutation.mutate()}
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
