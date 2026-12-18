import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, ChevronRight, Plus, RefreshCw, X } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { ResourcePickerDrawer, Spinner, StatusTag } from '@/components/admin'
import { ErrorState, SettingsSaveBar } from '@/components/page'
import {
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
} from '@/components/admin/controls'
import { v5SecondaryButtonClass } from '@/components/admin/v5Controls'
import { useUnsavedDirtyKey } from '@/hooks/useUnsavedChangesGuard'
import { useReportFormDialogDirty } from '@/hooks/useFormDialogDirty'
import { cn } from '@/lib/cn'
import { PermissionGate, useHasPermission } from '@/router/permission'
import type { AiMcpSelectionMode, AiPreviewSkill, AiRuntimeLimits } from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'
import { modelIdFromSpec } from '@/utils/modelSpec'

import { SkillCatalogItem } from './agentAiSkillCatalog'

const LIMIT_KEYS: Array<keyof AiRuntimeLimits> = [
  'maxRequests',
  'maxToolCalls',
  'maxTotalTokens',
  'toolTimeoutSeconds',
  'historyMaxChars',
]

const KNOWN_RUNTIME_STATUSES = new Set([
  'READY',
  'LIVE',
  'CONFIGURED',
  'BLOCKED',
  'DISABLED',
  'UNKNOWN',
  'EMPTY',
  'ERROR',
])

function runtimeStatusLabel(t: (key: string) => string, status: string | null): string {
  const code = (status ?? 'UNKNOWN').toUpperCase()
  if (KNOWN_RUNTIME_STATUSES.has(code)) {
    return t(`aiWorkspace.runtime.statusLabels.${code}`)
  }
  return status ?? t('aiWorkspace.runtime.statusUnknown')
}

type StudioSectionHandle = {
  dirty: boolean
  canSave: boolean
  saving: boolean
  save: () => void
  discard: () => void
}

function runtimeStatusTone(status: string | null): 'active' | 'disabled' | 'warning' | 'neutral' {
  if (status === 'READY' || status === 'LIVE' || status === 'CONFIGURED') return 'active'
  if (status === 'DISABLED') return 'disabled'
  if (status == null || status === '') return 'neutral'
  return 'warning'
}

function McpReadyProbe({ agentId }: { agentId: number }) {
  const { t } = useTranslation('sites')
  const probeQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'mcp-ready'],
    queryFn: () => aiApi.probeMcp(agentId),
    enabled: false,
  })
  const probe = probeQuery.data

  return (
    <div className="pt-1">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={cn(v5SecondaryButtonClass, 'shrink-0 gap-1.5')}
          disabled={probeQuery.isFetching}
          onClick={() => void probeQuery.refetch()}
        >
          <Activity className={cn('h-3.5 w-3.5', probeQuery.isFetching && 'animate-pulse')} aria-hidden />
          {probeQuery.isFetching ? t('aiWorkspace.runtime.mcpReady.probing') : t('aiWorkspace.runtime.mcpReady.probe')}
        </button>
        {probeQuery.isError ? (
          <p className="text-v5-sm text-danger-emphasis" role="alert">
            {t('aiWorkspace.runtime.mcpReady.loadError')}
          </p>
        ) : null}
        {probe && !probe.reachable ? (
          <p className="text-v5-sm text-warning-emphasis">
            {t('aiWorkspace.runtime.mcpReady.unreachable', { code: probe.errorCode ?? 'SYSTEM_ERROR' })}
          </p>
        ) : null}
        {probe?.reachable && probe.probe ? (
          <p className={cn('text-v5-sm font-medium', probe.probe.ok ? 'text-success-emphasis' : 'text-danger-emphasis')}>
            {t(probe.probe.ok ? 'aiWorkspace.runtime.mcpReady.ok' : 'aiWorkspace.runtime.mcpReady.failed')}
          </p>
        ) : null}
      </div>
      {probe?.reachable && probe.probe && probe.probe.servers.length > 0 ? (
        <ul className="mt-2 space-y-1.5">
          {probe.probe.servers.map((server) => (
            <li key={server.name} className="flex justify-between gap-2 text-v5-sm">
              <span className="truncate font-mono text-admin">{server.name}</span>
              <span className={server.ok ? 'text-success-emphasis' : 'text-danger-emphasis'}>
                {server.ok
                  ? t('aiWorkspace.runtime.mcpReady.tools', { count: server.toolCount ?? 0 })
                  : (server.error ?? t('aiWorkspace.runtime.mcpReady.failed'))}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/**
 * Agent 自有默认技能集：与 Prompt 副本同存 agent 行、同一个保存接口。
 * 这里只改 defaultSkillIds，systemPrompt / temperature 原样回传服务端值。
 */
function DefaultSkillsSection({
  agentId,
  studio = false,
  onStudioState,
}: {
  agentId: number
  studio?: boolean
  onStudioState?: (handle: StudioSectionHandle) => void
}) {
  const { t } = useTranslation('aiAdmin')
  const { t: tSites } = useTranslation('sites')
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<string[] | null>(null)
  const [modesDraft, setModesDraft] = useState<Record<string, string> | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)

  const configQueryKey = ['sites', agentId, 'ai', 'prompt'] as const
  const configQuery = useQuery({
    queryKey: configQueryKey,
    queryFn: () => aiApi.getAgentPromptConfig(agentId),
  })
  const catalogQuery = useQuery({
    queryKey: ['ai', 'skill-catalog'],
    queryFn: () => aiApi.getSkillCatalog(),
  })
  const previewSkillsQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'preview', 'skills'],
    queryFn: () => aiApi.listPreviewSkills(agentId),
  })

  const server = configQuery.data
  const serverIds = server?.defaultSkillIds ?? []
  const current = draft ?? serverIds
  const serverModes = server?.toolPermissionModes ?? {}
  const currentModes = modesDraft ?? serverModes
  const modesDirty =
    modesDraft != null && JSON.stringify(modesDraft) !== JSON.stringify(serverModes)
  const dirty = (draft != null && draft.join(',') !== serverIds.join(',')) || modesDirty
  useUnsavedDirtyKey(studio ? `studio-cap-drawer-skills-${agentId}` : `agent-skills-${agentId}`, dirty)
  // 在 Studio 能力抽屉里时，向抽屉上报未保存草稿，Esc / 关闭前先确认
  useReportFormDialogDirty(dirty)

  const skillCatalog: AiPreviewSkill[] = useMemo(() => {
    const fromPlatform = catalogQuery.data?.skills ?? []
    if (fromPlatform.length > 0) {
      return fromPlatform.map((skill) => ({ id: skill.id, description: skill.description, version: skill.version }))
    }
    return previewSkillsQuery.data ?? []
  }, [catalogQuery.data, previewSkillsQuery.data])
  const catalogById = useMemo(() => new Map(skillCatalog.map((skill) => [skill.id, skill])), [skillCatalog])

  const saveMutation = useMutation({
    mutationFn: (ids: string[]) =>
      aiApi.updateAgentPromptConfig(agentId, {
        systemPrompt: server?.systemPrompt ?? null,
        temperature: server?.temperature ?? null,
        defaultSkillIds: ids,
        toolPermissionModes: currentModes,
      }),
    onSuccess: (config) => {
      queryClient.setQueryData(configQueryKey, config)
      setDraft(null)
      setModesDraft(null)
      void queryClient.invalidateQueries({ queryKey: ['sites'] })
      toast.success(t('prompts.skillsSaved'))
    },
    onError: (saveError: Error) => toast.error(saveError.message),
  })

  const saveRef = useRef(() => saveMutation.mutate(current))
  const discardRef = useRef(() => { setDraft(null); setModesDraft(null) })
  useEffect(() => {
    saveRef.current = () => saveMutation.mutate(current)
    discardRef.current = () => { setDraft(null); setModesDraft(null) }
  })

  useEffect(() => {
    if (!studio || !onStudioState) return
    onStudioState({
      dirty,
      canSave: true,
      saving: saveMutation.isPending,
      save: () => saveRef.current(),
      discard: () => discardRef.current(),
    })
  }, [studio, onStudioState, dirty, saveMutation.isPending])

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-v5-base font-semibold text-admin">{t('prompts.defaultSkills')}</h3>
        <span className="text-v5-sm text-admin-muted">{t('prompts.defaultSkillsHint')}</span>
        <div className="ml-auto flex items-center gap-2">
          {!studio && dirty ? (
            <>
              <span className="text-v5-sm font-medium text-warning-emphasis" role="status">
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
            {current.length > 0 ? (
              <button
                type="button"
                className={cn(v5SecondaryButtonClass, 'min-h-11 sm:min-h-0')}
                disabled={!server}
                onClick={() => setPickerOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                {t('prompts.pickSkills')}
              </button>
            ) : null}
            {studio ? null : (
              <button
                type="button"
                className={adminPrimaryButtonClass}
                disabled={!dirty || saveMutation.isPending}
                onClick={() => saveMutation.mutate(current)}
              >
                {saveMutation.isPending ? <Spinner /> : null}
                {t('prompts.save')}
              </button>
            )}
          </PermissionGate>
        </div>
      </div>

      {configQuery.isPending ? (
        <p className="text-v5-sm text-admin-muted">{tSites('aiWorkspace.loading')}</p>
      ) : configQuery.isError ? (
        <ErrorState
          title={tSites('aiWorkspace.runtime.skillsLoadError')}
          detail={configQuery.error instanceof Error ? configQuery.error.message : null}
          onRetry={() => void configQuery.refetch()}
        />
      ) : current.length === 0 ? (
        <div
          className="flex flex-col items-start gap-2 rounded-v5-md border border-dashed border-admin bg-admin-surface-muted/40 p-3"
          data-testid="studio-skills-empty"
        >
          <p className="text-v5-base font-medium text-admin">{tSites('aiWorkspace.runtime.skillsEmptyTitle')}</p>
          <p className="text-v5-sm text-admin-muted">{tSites('aiWorkspace.runtime.skillsEmptyHint')}</p>
          <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
            <button
              type="button"
              className={cn(v5SecondaryButtonClass, 'min-h-11 sm:min-h-0')}
              disabled={!server}
              onClick={() => setPickerOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {t('prompts.pickSkills')}
            </button>
          </PermissionGate>
        </div>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {current.map((skillId) => {
            const meta = catalogById.get(skillId)
            return (
              <li
                key={skillId}
                title={meta?.description ?? t('prompts.skillMissing')}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 font-mono text-v5-sm',
                  meta ? 'border-admin text-admin' : 'border-warning/40 bg-warning-muted text-warning-emphasis',
                )}
              >
                {skillId}
                {meta?.version ? <span className="text-admin-muted">v{meta.version}</span> : null}
                <span className="ml-1 inline-flex gap-0.5" role="group" aria-label={skillId} data-tool-mode={skillId}>
                  {(['RUN', 'APPROVAL', 'OFF'] as const).map((mode) => {
                    const active = (currentModes[skillId] ?? 'RUN') === mode
                    return (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={active}
                        data-mode={mode}
                        className={cn(
                          'rounded-full px-1.5 py-0.5 text-v5-label',
                          active
                            ? mode === 'OFF'
                              ? 'bg-v5-danger-muted font-medium text-v5-danger'
                              : mode === 'APPROVAL'
                                ? 'bg-v5-warning-muted font-medium text-v5-warning'
                                : 'bg-v5-selected font-medium text-v5-text'
                            : 'text-v5-tertiary hover:bg-v5-hover',
                        )}
                        onClick={() => {
                          const next = { ...currentModes }
                          if (mode === 'RUN') delete next[skillId]
                          else next[skillId] = mode
                          setModesDraft(next)
                        }}
                      >
                        {t(`prompts.toolModes.${mode.toLowerCase()}`)}
                      </button>
                    )
                  })}
                </span>
                <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
                  <button
                    type="button"
                    className="admin-focus-ring rounded-full p-0.5 text-admin-muted hover:bg-admin-surface-muted hover:text-admin"
                    aria-label={`${t('prompts.removeSkill')} ${skillId}`}
                    onClick={() => setDraft(current.filter((id) => id !== skillId))}
                  >
                    <X className="h-3 w-3" aria-hidden />
                  </button>
                </PermissionGate>
              </li>
            )
          })}
        </ul>
      )}

      {current.length > 0 ? (
        <p className="text-v5-sm text-v5-tertiary">{t('prompts.toolModes.hint')}</p>
      ) : null}
      <ResourcePickerDrawer
        open={pickerOpen}
        title={t('prompts.skillPickerTitle')}
        description={t('prompts.skillPickerHint')}
        items={skillCatalog}
        getId={(skill) => skill.id}
        getAccessibleName={(skill) => (skill.version ? `${skill.id} v${skill.version}` : skill.id)}
        initialSelectedIds={current.filter((id) => catalogById.has(id))}
        alreadySelectedIds={[]}
        alreadySelectedSelectable
        searchText={(skill) => `${skill.id} ${skill.description ?? ''} ${skill.version ?? ''}`}
        columns={[
          {
            id: 'id',
            header: t('prompts.skillColId'),
            cell: (skill) => (
              <SkillCatalogItem id={skill.id} version={skill.version} description={skill.description} />
            ),
          },
          {
            id: 'version',
            header: t('prompts.skillColVersion'),
            cell: (skill) => skill.version ?? '—',
          },
        ]}
        isLoading={catalogQuery.isPending && previewSkillsQuery.isPending}
        isError={catalogQuery.isError && previewSkillsQuery.isError}
        errorMessage={t('prompts.catalogUnavailable')}
        onRetry={() => {
          void catalogQuery.refetch()
          void previewSkillsQuery.refetch()
        }}
        confirmLabel={t('prompts.applySkills')}
        onConfirm={(ids) => {
          const known = ids.filter((id) => catalogById.has(id))
          const preservedUnknown = current.filter((id) => !catalogById.has(id))
          setDraft([...known, ...preservedUnknown])
          setPickerOpen(false)
        }}
        onClose={() => setPickerOpen(false)}
      />
    </section>
  )
}

/**
 * MCP per-agent 选择（Issue #192 UoW-4）：三态（继承全局/不使用/自定义子集）＋生效集预览。
 * 配置在 Java 侧，与 agent-services 是否可达无关，不可达时也渲染。全局注册表优先读
 * mcp-config（名字＋启停）；无读权限时退回运行时状态里的服务器名单。
 * CUSTOM 与全局启用集取交集：全局已删/已禁的名字自动失效，预览与后端组装口径一致。
 */
function McpSelectionSection({
  agentId,
  fallbackServers,
  studio = false,
  onStudioState,
}: {
  agentId: number
  fallbackServers: Array<{ name: string; enabled: boolean }>
  studio?: boolean
  onStudioState?: (handle: StudioSectionHandle) => void
}) {
  const { t } = useTranslation('sites')
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<{ mode: AiMcpSelectionMode; serverNames: string[] } | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)

  const selectionQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'mcp-selection'],
    queryFn: () => aiApi.getMcpSelection(agentId),
  })
  const registryQuery = useQuery({
    queryKey: ['ai', 'mcp-config'],
    queryFn: () => aiApi.getMcpConfig(),
    retry: false,
  })

  const saved = selectionQuery.data
  const mode = draft?.mode ?? saved?.mode ?? 'INHERIT'
  const selected = draft?.serverNames ?? saved?.serverNames ?? []

  const registry = useMemo(
    () =>
      registryQuery.data
        ? registryQuery.data.servers.map((server) => ({
            name: server.name,
            enabled: server.enabled,
            transport: server.transport,
          }))
        : fallbackServers.map((server) => ({ ...server, transport: null as string | null })),
    [fallbackServers, registryQuery.data],
  )
  const enabledNames = registry.filter((server) => server.enabled).map((server) => server.name)
  const staleNames = selected.filter((name) => !registry.some((server) => server.name === name))
  const effective =
    mode === 'INHERIT'
      ? enabledNames
      : mode === 'OFF'
        ? []
        : selected.filter((name) => enabledNames.includes(name))
  const customEmpty = mode === 'CUSTOM' && selected.length === 0
  const serverDirty =
    saved != null &&
    (mode !== saved.mode ||
      (mode === 'CUSTOM' &&
        (selected.length !== saved.serverNames.length ||
          selected.some((name) => !saved.serverNames.includes(name)))))
  useUnsavedDirtyKey(studio ? `studio-cap-drawer-mcp-${agentId}` : `agent-mcp-${agentId}`, serverDirty)
  useReportFormDialogDirty(serverDirty)

  const saveMutation = useMutation({
    mutationFn: () =>
      aiApi.updateMcpSelection(agentId, {
        mode,
        serverNames: mode === 'CUSTOM' ? selected : [],
      }),
    onSuccess: () => {
      setDraft(null)
      toast.success(t('aiWorkspace.runtime.mcpSelection.saved'))
      void queryClient.invalidateQueries({ queryKey: ['sites', agentId, 'ai', 'mcp-selection'] })
      // MCP 选择属于工作副本；Versions / Publish 提示读的快照要随之失效。
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.workingCopySnapshot(agentId) })
      queryClient.removeQueries({ queryKey: ['sites', agentId, 'ai', 'mcp-ready'] })
    },
    onError: (saveError: Error) => toast.error(saveError.message),
  })

  const saveRef = useRef(() => saveMutation.mutate())
  const discardRef = useRef(() => setDraft(null))
  useEffect(() => {
    saveRef.current = () => saveMutation.mutate()
    discardRef.current = () => setDraft(null)
  })

  useEffect(() => {
    if (!studio || !onStudioState) return
    onStudioState({
      dirty: serverDirty,
      canSave: !customEmpty,
      saving: saveMutation.isPending,
      save: () => saveRef.current(),
      discard: () => discardRef.current(),
    })
  }, [studio, onStudioState, serverDirty, customEmpty, saveMutation.isPending])

  const modes: Array<{ value: AiMcpSelectionMode; label: string; hint: string }> = [
    {
      value: 'INHERIT',
      label: t('aiWorkspace.runtime.mcpSelection.modeInherit'),
      hint: t('aiWorkspace.runtime.mcpSelection.modeInheritHint'),
    },
    {
      value: 'OFF',
      label: t('aiWorkspace.runtime.mcpSelection.modeOff'),
      hint: t('aiWorkspace.runtime.mcpSelection.modeOffHint'),
    },
    {
      value: 'CUSTOM',
      label: t('aiWorkspace.runtime.mcpSelection.modeCustom'),
      hint: t('aiWorkspace.runtime.mcpSelection.modeCustomHint'),
    },
  ]

  return (
    <section className="space-y-3 border-t border-admin pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-v5-base font-semibold text-admin">{t('aiWorkspace.runtime.mcpSelection.title')}</h3>
        <div className="ml-auto flex items-center gap-2">
          {!studio && serverDirty ? (
            <>
              <span className="text-v5-sm font-medium text-warning-emphasis" role="status">
                {t('aiWorkspace.chainPreset.dirty')}
              </span>
              <button
                type="button"
                className={adminGhostButtonClass}
                disabled={saveMutation.isPending}
                onClick={() => setDraft(null)}
              >
                {t('aiWorkspace.runtime.mcpSelection.discard')}
              </button>
            </>
          ) : null}
          {studio ? null : (
            <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
              <button
                type="button"
                className={adminPrimaryButtonClass}
                disabled={saveMutation.isPending || customEmpty || !serverDirty}
                onClick={() => saveMutation.mutate()}
              >
                {saveMutation.isPending ? <Spinner /> : null}
                {saveMutation.isPending
                  ? t('aiWorkspace.runtime.mcpSelection.saving')
                  : t('aiWorkspace.runtime.mcpSelection.save')}
              </button>
            </PermissionGate>
          )}
        </div>
      </div>

      {selectionQuery.isPending ? (
        <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.loading')}</p>
      ) : selectionQuery.isError ? (
        <ErrorState
          title={t('aiWorkspace.runtime.mcpSelection.loadError')}
          detail={selectionQuery.error instanceof Error ? selectionQuery.error.message : null}
          onRetry={() => void selectionQuery.refetch()}
        />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {modes.map((item) => (
              <label
                key={item.value}
                className={cn(
                  'flex min-h-11 cursor-pointer items-center gap-2 rounded-v5-sm border px-3 py-2 text-v5-sm sm:min-h-0',
                  mode === item.value
                    ? 'border-primary/50 bg-primary/10 font-medium text-admin'
                    : 'border-admin bg-admin-surface text-admin-muted',
                )}
              >
                <input
                  type="radio"
                  name={`mcp-selection-mode-${agentId}`}
                  className="admin-v4-radio"
                  checked={mode === item.value}
                  onChange={() => setDraft({ mode: item.value, serverNames: selected })}
                />
                <span>
                  {item.label}
                  <span className="block font-normal text-admin-muted">{item.hint}</span>
                </span>
              </label>
            ))}
          </div>

          {mode === 'CUSTOM' ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <PermissionGate code={PERMISSION_CODES.aiPromptUpdate}>
                  <button
                    type="button"
                    className={adminSecondaryButtonClass}
                    onClick={() => setPickerOpen(true)}
                  >
                    <Plus className="h-4 w-4" aria-hidden />
                    {t('aiWorkspace.runtime.mcpSelection.pickServers')}
                  </button>
                </PermissionGate>
                {selected.length === 0 ? (
                  <p className="text-v5-sm text-warning-emphasis">
                    {t('aiWorkspace.runtime.mcpSelection.customEmpty')}
                  </p>
                ) : null}
              </div>
              {selected.length > 0 ? (
                <ul className="flex flex-wrap gap-1.5">
                  {selected.map((name) => {
                    const row = registry.find((server) => server.name === name)
                    const enabled = row?.enabled === true
                    return (
                      <li key={name}>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-admin px-2 py-1 font-mono text-v5-sm">
                          {name}
                          {!row ? (
                            <StatusTag
                              status="warning"
                              tone="warning"
                              label={t('aiWorkspace.runtime.mcpSelection.missingTag')}
                            />
                          ) : !enabled ? (
                            <StatusTag
                              status="DISABLED"
                              tone="danger"
                              label={t('aiWorkspace.runtime.mcpSelection.disabledTag')}
                            />
                          ) : (
                            <StatusTag
                              status="ACTIVE"
                              tone="active"
                              label={t('aiWorkspace.runtime.mcpSelection.platformEnabledTag')}
                            />
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              ) : null}
            </div>
          ) : null}

          {staleNames.length > 0 ? (
            <p className="text-v5-sm text-warning-emphasis">
              {t('aiWorkspace.runtime.mcpSelection.staleNames', { names: staleNames.join(', ') })}
            </p>
          ) : null}

          <p className="text-v5-sm text-admin-muted">
            {t('aiWorkspace.runtime.mcpSelection.effective')}：
            {effective.length > 0 ? (
              <span className="font-mono text-admin">{effective.join(', ')}</span>
            ) : (
              t('aiWorkspace.runtime.mcpSelection.effectiveEmpty')
            )}
          </p>
        </div>
      )}

      <ResourcePickerDrawer
        open={pickerOpen}
        title={t('aiWorkspace.runtime.mcpSelection.pickerTitle')}
        description={t('aiWorkspace.runtime.mcpSelection.pickerHint')}
        items={registry}
        getId={(server) => server.name}
        getAccessibleName={(server) => server.name}
        initialSelectedIds={selected}
        alreadySelectedSelectable
        disabledReason={(server) =>
          server.enabled ? null : t('aiWorkspace.runtime.mcpSelection.disabledTag')
        }
        searchText={(server) => `${server.name} ${server.transport ?? ''}`}
        columns={[
          {
            id: 'name',
            header: t('aiWorkspace.runtime.mcpSelection.colName'),
            cell: (server) => <span className="font-mono text-v5-sm">{server.name}</span>,
          },
          {
            id: 'transport',
            header: t('aiWorkspace.runtime.mcpSelection.colTransport'),
            cell: (server) => server.transport ?? '—',
          },
          {
            id: 'status',
            header: t('aiWorkspace.runtime.mcpSelection.colStatus'),
            cell: (server) =>
              server.enabled
                ? t('aiWorkspace.runtime.mcpSelection.platformEnabledTag')
                : t('aiWorkspace.runtime.mcpSelection.disabledTag'),
          },
        ]}
        isLoading={registryQuery.isPending}
        isError={registryQuery.isError && fallbackServers.length === 0}
        errorMessage={t('aiWorkspace.runtime.mcpSelection.registryEmpty')}
        onRetry={() => void registryQuery.refetch()}
        confirmLabel={t('aiWorkspace.runtime.mcpSelection.applyDraft')}
        onConfirm={(ids) => {
          setDraft({ mode: 'CUSTOM', serverNames: ids })
          setPickerOpen(false)
        }}
        onClose={() => setPickerOpen(false)}
      />
    </section>
  )
}

function StatusCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5 px-3 py-2.5">
      <p className="text-v5-sm text-admin-muted">{label}</p>
      {children}
    </div>
  )
}

/**
 * agent-services 当前实际生效的运行态（只读，不含凭证）：Provider / 检索 / MCP / 预算 / 已加载技能。
 * 与上面的可编辑配置分开，避免把只读状态误当作配置入口。
 */
function RuntimeStatusSection({ agentId }: { agentId: number }) {
  const { t } = useTranslation('sites')
  const runtimeQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'runtime'],
    queryFn: () => aiApi.getRuntime(agentId),
  })
  const skillsQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'preview', 'skills'],
    queryFn: () => aiApi.listPreviewSkills(agentId),
    enabled: runtimeQuery.data?.reachable === true,
  })
  const runtime = runtimeQuery.data
  const status = runtime?.reachable ? runtime.status : null

  return (
    <section className="space-y-3 border-t border-admin pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-v5-base font-semibold text-admin">{t('aiWorkspace.runtime.statusTitle')}</h3>
        <span className="rounded-full bg-admin-surface-muted px-2 py-0.5 text-v5-sm font-medium text-admin-muted">
          {t('aiWorkspace.runtime.readonlyBadge')}
        </span>
        <button
          type="button"
          className={cn(adminGhostButtonClass, 'ml-auto gap-1.5')}
          disabled={runtimeQuery.isFetching}
          onClick={() => void runtimeQuery.refetch()}
        >
          <RefreshCw className={cn('h-3.5 w-3.5', runtimeQuery.isFetching && 'animate-spin')} aria-hidden />
          {t('aiWorkspace.runtime.refresh')}
        </button>
      </div>

      {runtimeQuery.isPending ? (
        <p className="text-v5-base text-admin-muted">{t('aiWorkspace.loading')}</p>
      ) : runtimeQuery.isError ? (
        <ErrorState
          title={t('aiWorkspace.runtime.loadError')}
          detail={runtimeQuery.error instanceof Error ? runtimeQuery.error.message : null}
          onRetry={() => void runtimeQuery.refetch()}
        />
      ) : !status ? (
        <p className="rounded-lg border border-warning/30 bg-warning-muted px-3 py-2 text-v5-base text-warning-emphasis" role="alert">
          {t('aiWorkspace.runtime.unreachable', { code: runtime?.errorCode ?? 'SYSTEM_ERROR' })}
        </p>
      ) : (
        <>
          <div className="grid divide-y divide-border rounded-v5-md border border-admin sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <StatusCell label={t('aiWorkspace.runtime.provider')}>
              <div className="flex items-center gap-2">
                <span className="truncate font-mono text-v5-base text-admin">
                  {status.provider ? modelIdFromSpec(status.provider) : '—'}
                </span>
                <StatusTag
                  className="ml-auto"
                  status={status.providerStatus ?? 'UNKNOWN'}
                  label={runtimeStatusLabel(t, status.providerStatus)}
                  tone={runtimeStatusTone(status.providerStatus)}
                />
              </div>
              {status.fallbackProviders.length > 0 ? (
                <p className="truncate text-v5-sm text-admin-muted">
                  {t('aiWorkspace.runtime.fallbacks', {
                    ids: status.fallbackProviders.map(modelIdFromSpec).join(', '),
                  })}
                </p>
              ) : null}
            </StatusCell>
            <StatusCell label={t('aiWorkspace.runtime.retrieval')}>
              <StatusTag
                status={status.retrievalStatus ?? 'UNKNOWN'}
                label={runtimeStatusLabel(t, status.retrievalStatus)}
                tone={runtimeStatusTone(status.retrievalStatus)}
              />
              {status.retrievalStatus === 'BLOCKED' && status.retrievalBlockedReason ? (
                <p className="text-v5-sm text-warning-emphasis">{status.retrievalBlockedReason}</p>
              ) : null}
            </StatusCell>
            <StatusCell label="MCP">
              <div className="flex flex-wrap items-center gap-2">
                <StatusTag
                  status={status.mcpStatus ?? 'UNKNOWN'}
                  label={runtimeStatusLabel(t, status.mcpStatus)}
                  tone={runtimeStatusTone(status.mcpStatus)}
                />
                {status.mcpServers.length > 0 ? (
                  <span className="truncate font-mono text-v5-sm text-admin-muted">
                    {status.mcpServers.filter((server) => server.enabled).map((server) => server.name).join(', ')}
                  </span>
                ) : null}
              </div>
              <McpReadyProbe agentId={agentId} />
            </StatusCell>
          </div>

          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-v5-sm sm:grid-cols-2">
            {LIMIT_KEYS.map((key) => (
              <div key={key} className="flex items-baseline justify-between gap-2">
                <dt className="text-admin-muted">{t(`aiWorkspace.runtime.limits.${key}`)}</dt>
                <dd className="font-mono font-medium tabular-nums text-admin">
                  {status.limits[key] ?? t('aiWorkspace.runtime.limits.unlimited')}
                </dd>
              </div>
            ))}
          </dl>

          <details className="group">
            <summary className="admin-focus-ring flex min-h-11 cursor-pointer list-none items-center text-v5-sm font-medium text-admin-muted hover:text-admin sm:min-h-0">
              <span className="inline-flex items-center gap-1">
                <ChevronRight className="h-3.5 w-3.5 transition group-open:rotate-90" aria-hidden />
                {t('aiWorkspace.runtime.loadedSkills', { count: skillsQuery.data?.length ?? 0 })}
              </span>
            </summary>
            {skillsQuery.isPending ? (
              <p className="mt-2 text-v5-sm text-admin-muted">{t('aiWorkspace.loading')}</p>
            ) : skillsQuery.isError ? (
              <p className="mt-2 text-v5-sm text-danger-emphasis" role="alert">
                {t('aiWorkspace.preview.skills.error')}
              </p>
            ) : skillsQuery.data.length === 0 ? (
              <p className="mt-2 text-v5-sm text-admin-muted">{t('aiWorkspace.preview.skills.empty')}</p>
            ) : (
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {skillsQuery.data.map((skill) => (
                  <li key={skill.id} className="rounded-v5-md border border-admin px-3 py-2">
                    <SkillCatalogItem id={skill.id} version={skill.version} description={skill.description} />
                  </li>
                ))}
              </ul>
            )}
          </details>
        </>
      )}
    </section>
  )
}

/**
 * Agent「技能 / MCP」：上半是本 Agent 可编辑的默认技能与 MCP 选择，下半是只读运行态。
 * MCP 选择存在 Java 侧，agent-services 不可达时也照常可编辑。
 */
const EMPTY_HANDLE: StudioSectionHandle = {
  dirty: false,
  canSave: true,
  saving: false,
  save: () => {},
  discard: () => {},
}

export function AgentAiRuntimePanel({
  agentId,
  variant = 'default',
}: {
  agentId: number
  variant?: 'default' | 'studio'
}) {
  const studio = variant === 'studio'
  const canUpdate = useHasPermission(PERMISSION_CODES.aiPromptUpdate)
  const runtimeQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'runtime'],
    queryFn: () => aiApi.getRuntime(agentId),
  })
  const fallbackServers = runtimeQuery.data?.status?.mcpServers ?? []

  const [skillsHandle, setSkillsHandle] = useState<StudioSectionHandle>(EMPTY_HANDLE)
  const [mcpHandle, setMcpHandle] = useState<StudioSectionHandle>(EMPTY_HANDLE)
  const onSkillsState = useCallback((h: StudioSectionHandle) => setSkillsHandle(h), [])
  const onMcpState = useCallback((h: StudioSectionHandle) => setMcpHandle(h), [])

  const anyDirty = skillsHandle.dirty || mcpHandle.dirty
  const anySaving = skillsHandle.saving || mcpHandle.saving
  const canSubmit =
    canUpdate &&
    (!skillsHandle.dirty || skillsHandle.canSave) &&
    (!mcpHandle.dirty || mcpHandle.canSave)

  return (
    <div className="space-y-4">
      <DefaultSkillsSection agentId={agentId} studio={studio} onStudioState={onSkillsState} />
      <McpSelectionSection
        agentId={agentId}
        fallbackServers={fallbackServers}
        studio={studio}
        onStudioState={onMcpState}
      />
      <RuntimeStatusSection agentId={agentId} />
      {studio ? (
        <SettingsSaveBar
          id={`agent-tools-bar-${agentId}`}
          dirty={anyDirty}
          saving={anySaving}
          canSave={canUpdate}
          saveDisabled={!canSubmit}
          onSave={() => {
            if (skillsHandle.dirty) skillsHandle.save()
            if (mcpHandle.dirty) mcpHandle.save()
          }}
          onDiscard={() => {
            skillsHandle.discard()
            mcpHandle.discard()
          }}
        />
      ) : null}
    </div>
  )
}

