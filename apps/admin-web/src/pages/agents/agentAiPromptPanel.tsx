import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Settings2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { FormDialog, Spinner } from '@/components/admin'
import {
  adminDangerButtonMdClass,
  adminFieldClass,
  adminFilterFieldClass,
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
 * 智能体 Prompt 配置（Issue #214 UoW-4）：本地副本（systemPrompt＋temperature）存 agent 行，
 * 保存即生效（正式对话/试聊同口径）。模板只提供拷贝：「套用」覆写本地副本并刷新来源留痕，
 * 「另存为模板」把已保存的副本存入模板库。默认技能集在「技能 / MCP」页维护，
 * 这里保存时原样回传服务端的 defaultSkillIds，不改动它。
 */
export function AgentAiPromptPanel({ agentId }: { agentId: number }) {
  const { t } = useTranslation('aiAdmin')
  const { t: tSites } = useTranslation('sites')
  const queryClient = useQueryClient()
  // 草稿为 null 表示跟随服务端值；编辑后才落草稿，保存/套用成功后回到跟随。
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
    <div className="space-y-4">
      <div className="space-y-1">
        <p className="text-xs text-admin-muted">
          {t('prompts.sourceLabel')}
          <span className="ml-1.5 font-medium text-admin">{sourceName}</span>
        </p>
        <p className="text-xs text-admin-muted">{t('prompts.sourceCopyHint')}</p>
        <p className="text-xs text-admin-muted">{t('prompts.previewUsesSaved')}</p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2 text-xs text-admin-muted">
          {t('prompts.temperature')}
          <input
            className={cn(adminFilterFieldClass, 'w-24')}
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
        </label>
        {temperatureInvalid ? (
          <span className="text-xs text-danger-emphasis" role="alert">
            {t('prompts.temperatureInvalid')}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {dirty ? (
            <>
              <span className="text-xs font-medium text-warning-emphasis" role="status">
                {tSites('aiWorkspace.chainPreset.dirty')}
              </span>
              <button
                type="button"
                className={adminGhostButtonClass}
                disabled={saveMutation.isPending}
                onClick={() => setDraft(null)}
              >
                {t('prompts.discard')}
              </button>
            </>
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

      <div>
        <textarea
          className={cn(adminFieldClass, 'min-h-[26rem] font-mono text-sm leading-6')}
          rows={18}
          maxLength={8000}
          value={current.systemPrompt}
          aria-label={t('prompts.systemPrompt')}
          placeholder={t('prompts.systemPromptHint')}
          onChange={(event) => setDraft({ ...current, systemPrompt: event.target.value })}
        />
        <p className="mt-1 text-right text-xs tabular-nums text-admin-muted">
          {current.systemPrompt.length} / 8000
        </p>
      </div>

      <details className="group border-t border-admin pt-3">
        <summary className="admin-focus-ring cursor-pointer list-none text-xs font-medium text-admin-muted hover:text-admin">
          <span className="inline-flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5 transition group-open:rotate-90" aria-hidden />
            {t('prompts.templateLabel')}
          </span>
        </summary>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            className={adminFilterFieldClass}
            value={templateSelection}
            disabled={templatesQuery.isPending}
            onChange={(event) => setTemplateSelection(event.target.value)}
            aria-label={t('prompts.templateLabel')}
          >
            <option value="">{t('prompts.templateNone')}</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
          <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              disabled={templateSelection === '' || loadMutation.isPending}
              onClick={() => setConfirmingLoad(true)}
            >
              {t('prompts.loadTemplate')}
            </button>
          </PermissionGate>
          <input
            className={adminFilterFieldClass}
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
      </details>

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
