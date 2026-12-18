import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowDown, ArrowUp, ChevronRight, Pencil, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { CopyableText, FilterTabs, FormDialog, ResourcePickerDrawer, Spinner, StatusTag } from '@/components/admin'
import {
  adminDangerButtonMdClass,
  adminFieldClass,
  adminFormActionsClass,
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { useUnsavedDirtyKey } from '@/hooks/useUnsavedChangesGuard'
import { useReportFormDialogDirty } from '@/hooks/useFormDialogDirty'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { PermissionGate, useHasPermission } from '@/router/permission'
import type {
  AiAgentChain,
  AiChainMode,
  AiChainPreset,
  AiModelChannel,
  AiModelChannelType,
  AiModelEntry,
} from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'

import { channelLabel, entryFaceLabel } from '@/pages/ai/modelEntriesShared'
import { modelIdFromSpec } from '@/utils/modelSpec'
import { Select } from '@/components/admin/select'

const ROW_ORDER: AiChainMode[] = ['CLI', 'KEY']

function serverIds(chain: AiAgentChain | undefined, mode: AiChainMode): number[] {
  if (!chain) return []
  return mode === 'KEY' ? chain.keyEntryIds : chain.cliEntryIds
}

interface ChainModeRowProps {
  agentId: number
  mode: AiChainMode
  chain: AiAgentChain | undefined
  chainPending: boolean
  entries: AiModelEntry[]
  entryById: Map<number, AiModelEntry>
  entriesPending: boolean
  entriesError: boolean
  channels: AiModelChannel[]
  channelTypes: AiModelChannelType[]
  presets: AiChainPreset[]
  presetsPending: boolean
}

/**
 * 单个模式的链：编号竖列表，序号即回退顺序，1 号为主用；已停用入口半透明。
 * 列表下方是该模式自己的增删/保存，模板载入与另存收在折叠区。
 */
function ChainModeRow({
  agentId,
  mode,
  chain,
  chainPending,
  entries,
  entryById,
  entriesPending,
  entriesError,
  channels,
  channelTypes,
  presets,
  presetsPending,
}: ChainModeRowProps) {
  const { t } = useTranslation('sites')
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.aiModelUpdate)
  // 草稿为 null 表示跟随服务端值；编辑后才落草稿，保存/载入成功后回到跟随。
  const [draft, setDraftState] = useState<number[] | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [templateSelection, setTemplateSelection] = useState('')
  const [templateName, setTemplateName] = useState('')
  const [confirmingLoad, setConfirmingLoad] = useState(false)

  const chainQueryKey = ['sites', agentId, 'ai', 'chain'] as const
  const serverList = serverIds(chain, mode)
  const currentIds = draft ?? serverList
  const dirty = draft != null && draft.join(',') !== serverList.join(',')
  useUnsavedDirtyKey(`agent-chain-${agentId}-${mode}`, dirty)
  useReportFormDialogDirty(dirty)
  const modeEntries = entries.filter((entry) => (entry.mode ?? 'KEY') === mode)
  // 缺失/異模式判定等目錄載入完成且成功後才跑，載入中不誤報失效（#299 §9-12）。
  const catalogReady = !entriesPending && !entriesError
  const missingCount = catalogReady
    ? currentIds.filter((entryId) => !entryById.has(entryId)).length
    : 0
  const hasMissing = missingCount > 0
  const wrongModeMembers = catalogReady
    ? currentIds
        .map((entryId) => entryById.get(entryId))
        .filter((entry): entry is AiModelEntry => entry != null && (entry.mode ?? 'KEY') !== mode)
    : []
  const hasWrongMode = wrongModeMembers.length > 0

  const moveMember = (index: number, delta: number) => {
    const target = index + delta
    if (target < 0 || target >= currentIds.length) return
    const ids = [...currentIds]
    const [moved] = ids.splice(index, 1)
    ids.splice(target, 0, moved)
    setDraftState(ids)
  }

  const applySavedChain = (saved: AiAgentChain) => {
    queryClient.setQueryData(chainQueryKey, saved)
    setDraftState(null)
    void queryClient.invalidateQueries({ queryKey: ['sites', agentId, 'ai'] })
  }

  const saveMutation = useMutation({
    mutationFn: () => aiApi.updateAgentChain(agentId, mode, currentIds),
    onSuccess: (saved) => {
      applySavedChain(saved)
      toast.success(t('aiWorkspace.chainPreset.saved'))
    },
    onError: (saveError: Error) => toast.error(saveError.message),
  })

  const loadMutation = useMutation({
    mutationFn: () => aiApi.loadAgentChainTemplate(agentId, mode, Number(templateSelection)),
    onSuccess: (saved) => {
      setConfirmingLoad(false)
      const preset = presets.find((item) => item.id === Number(templateSelection))
      const sourceIds = preset?.entryIds ?? []
      const loadedIds = serverIds(saved, mode)
      applySavedChain(saved)
      if (sourceIds.length > loadedIds.length) {
        toast.warning(
          t('aiWorkspace.chainPreset.templateLoadedPartial', {
            kept: loadedIds.length,
            dropped: sourceIds.length - loadedIds.length,
          }),
        )
      } else {
        toast.success(t('aiWorkspace.chainPreset.templateLoaded'))
      }
    },
    onError: (loadError: Error) => toast.error(loadError.message),
  })

  const saveAsMutation = useMutation({
    mutationFn: () => aiApi.saveAgentChainAsTemplate(agentId, mode, templateName.trim()),
    onSuccess: () => {
      setTemplateName('')
      void queryClient.invalidateQueries({ queryKey: ['ai', 'chain-presets'] })
      toast.success(t('aiWorkspace.chainPreset.templateSaved'))
    },
    onError: (saveAsError: Error) => toast.error(saveAsError.message),
  })

  return (
    <div className="space-y-3">
      {chainPending ? (
        <div className="space-y-2" aria-hidden>
          {[0, 1].map((index) => (
            <div key={index} className="h-12 animate-pulse rounded-lg border border-admin bg-admin-surface-muted" />
          ))}
        </div>
      ) : currentIds.length === 0 ? (
        <p className="rounded-lg border border-dashed border-admin px-4 py-6 text-center text-v5-base text-admin-muted">
          {t('aiWorkspace.chainPreset.noMembers')}
        </p>
      ) : (
        <ol className="divide-y divide-border overflow-hidden rounded-lg border border-admin">
          {currentIds.map((entryId, index) => {
            const entry = entryById.get(entryId)
            const isPrimary = index === 0
            const channel = entry?.channelId == null
              ? null
              : channels.find((item) => item.id === entry.channelId) ?? null
            const channelName = channel ? channelLabel(channel, t) : null
            const entryName = entry
              ? entry.displayName.trim() || modelIdFromSpec(entry.modelSpec) || entry.modelSpec
              : `#${entryId}`
            const modelId = entry ? modelIdFromSpec(entry.modelSpec) : null
            const editHref =
              entry?.channelId != null
                ? `${ROUTES.ai.modelEntries}?channel=${entry.channelId}`
                : ROUTES.ai.modelEntries
            return (
              <li
                key={entryId}
                tabIndex={canUpdate ? 0 : undefined}
                aria-label={t('aiWorkspace.chainPreset.memberAria', {
                  order: index + 1,
                  name: entryName,
                })}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 outline-none focus-visible:bg-admin-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                  isPrimary && 'bg-primary/5',
                  entry && !entry.enabled && 'opacity-55',
                )}
                onKeyDown={(event) => {
                  // 只在行本身聚焦時排序：按鈕/連結/複製/輸入框冒泡上來的方向鍵不觸發，
                  // IME 組字與修飾鍵組合也不攔（#299 §9-12）。
                  if (!canUpdate || event.target !== event.currentTarget) return
                  if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return
                  if (event.key === 'ArrowUp') {
                    event.preventDefault()
                    moveMember(index, -1)
                  } else if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    moveMember(index, 1)
                  }
                }}
              >
                <span
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-v5-sm font-semibold tabular-nums',
                    isPrimary ? 'bg-primary text-primary-foreground' : 'bg-admin-surface-muted text-admin-muted',
                  )}
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {channelName ? (
                      <span className="shrink-0 rounded-md bg-admin-surface-muted px-1.5 py-0.5 text-v5-sm text-admin-muted">
                        {channelName}
                      </span>
                    ) : null}
                    <span className="truncate text-v5-base font-medium text-admin">{entryName}</span>
                    <span className="shrink-0 rounded-md border border-admin px-1.5 py-0.5 font-mono text-v5-label uppercase text-admin-muted">
                      {entry?.mode ?? mode}
                    </span>
                    {isPrimary ? (
                      <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-v5-sm font-medium text-primary">
                        {t('aiWorkspace.chainPreset.primaryMark')}
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-admin-surface-muted px-1.5 py-0.5 text-v5-sm font-medium text-admin-muted">
                        {t('aiWorkspace.chainPreset.followupMark')}
                      </span>
                    )}
                    {!entry && catalogReady ? (
                      <StatusTag status="warning" tone="warning" label={t('aiWorkspace.chainPreset.missingMark')} />
                    ) : !entry ? null : !entry.enabled ? (
                      <StatusTag status="DISABLED" tone="danger" label={t('aiWorkspace.chainPreset.disabledMark')} />
                    ) : (
                      <StatusTag status="ACTIVE" tone="active" label={t('status.ACTIVE')} />
                    )}
                  </div>
                  {entry ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <CopyableText
                        value={modelId ?? entry.modelSpec}
                        copyValue={entry.modelSpec}
                        className="font-mono text-v5-sm text-admin-muted"
                      />
                    </div>
                  ) : catalogReady ? (
                    <div className="text-v5-sm text-warning-emphasis">{t('aiWorkspace.chainPreset.missingHint')}</div>
                  ) : null}
                </div>
                <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
                  <div className="flex shrink-0 gap-0.5">
                    <button
                      type="button"
                      className={adminGhostButtonClass}
                      aria-label={t('aiWorkspace.chainPreset.moveUp')}
                      title={t('aiWorkspace.chainPreset.moveUp')}
                      disabled={index === 0}
                      onClick={() => moveMember(index, -1)}
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      className={adminGhostButtonClass}
                      aria-label={t('aiWorkspace.chainPreset.moveDown')}
                      title={t('aiWorkspace.chainPreset.moveDown')}
                      disabled={index === currentIds.length - 1}
                      onClick={() => moveMember(index, 1)}
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    {entry ? (
                      <Link
                        to={editHref}
                        className={adminGhostButtonClass}
                        aria-label={t('aiWorkspace.chainPreset.editEntry')}
                        title={t('aiWorkspace.chainPreset.editEntry')}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                      </Link>
                    ) : null}
                    <button
                      type="button"
                      className={adminGhostButtonClass}
                      aria-label={t('aiWorkspace.chainPreset.remove')}
                      title={t('aiWorkspace.chainPreset.remove')}
                      onClick={() => setDraftState(currentIds.filter((id) => id !== entryId))}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                </PermissionGate>
              </li>
            )
          })}
        </ol>
      )}

      {hasMissing ? (
        <p className="text-v5-sm text-warning-emphasis" role="status">
          {t('aiWorkspace.chainPreset.missingBlockSave', { count: missingCount })}
        </p>
      ) : null}
      {hasWrongMode ? (
        <p className="text-v5-sm text-warning-emphasis" role="alert">
          {t('aiWorkspace.chainPreset.wrongModeBlockSave', {
            mode,
            names: wrongModeMembers
              .map((entry) => `${entry.displayName || entry.modelSpec} (${entry.mode ?? 'KEY'})`)
              .join(', '),
          })}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
          <button
            type="button"
            className={adminSecondaryButtonClass}
            disabled={chainPending || entriesPending || !canUpdate}
            onClick={() => setPickerOpen(true)}
          >
            <Plus className="h-4 w-4" aria-hidden />
            {t('aiWorkspace.chainPreset.addFromPicker')}
          </button>
          <span className="text-v5-sm text-admin-muted">{t('aiWorkspace.chainPreset.keyboardHint')}</span>
        </PermissionGate>
        <div className="ml-auto flex items-center gap-2">
          {dirty ? (
            <>
              <span className="text-v5-sm font-medium text-warning-emphasis" role="status">
                {t('aiWorkspace.chainPreset.dirty')}
              </span>
              <button
                type="button"
                className={adminGhostButtonClass}
                disabled={saveMutation.isPending}
                onClick={() => setDraftState(null)}
              >
                {t('aiWorkspace.chainPreset.discard')}
              </button>
            </>
          ) : null}
          <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
            <button
              type="button"
              className={adminPrimaryButtonClass}
              disabled={!dirty || saveMutation.isPending || hasMissing || hasWrongMode || !catalogReady}
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending ? <Spinner /> : null}
              {saveMutation.isPending ? t('aiWorkspace.chainPreset.saving') : t('aiWorkspace.chainPreset.save')}
            </button>
          </PermissionGate>
        </div>
      </div>

      <ResourcePickerDrawer
        open={pickerOpen}
        title={t('aiWorkspace.chainPreset.pickerTitle', { mode })}
        description={t('aiWorkspace.chainPreset.pickerHint')}
        items={modeEntries}
        getId={(entry) => String(entry.id)}
        getAccessibleName={(entry) => entryFaceLabel(entry, channels, channelTypes, t) || `#${entry.id}`}
        alreadySelectedIds={currentIds.map(String)}
        alreadySelectedLabel={t('aiWorkspace.chainPreset.alreadyInChain')}
        disabledReason={(entry) =>
          entry.enabled ? null : t('aiWorkspace.chainPreset.disabledMark')
        }
        searchText={(entry) => `${entry.displayName} ${entry.modelSpec} ${entry.mode}`}
        columns={[
          {
            id: 'name',
            header: t('aiWorkspace.chainPreset.colName'),
            cell: (entry) => (
              <div>
                <div className="font-medium text-admin">{entryFaceLabel(entry, channels, channelTypes, t)}</div>
                {entry.defaultEntry ? (
                  <span className="text-v5-sm text-admin-muted">{t('aiWorkspace.chainPreset.platformDefaultHint')}</span>
                ) : null}
              </div>
            ),
          },
          {
            id: 'spec',
            header: t('aiWorkspace.chainPreset.colSpec'),
            cell: (entry) => (
              <span className="font-mono text-v5-sm">{modelIdFromSpec(entry.modelSpec)}</span>
            ),
          },
          {
            id: 'mode',
            header: t('aiWorkspace.chainPreset.colMode'),
            cell: (entry) => entry.mode ?? mode,
          },
          {
            id: 'status',
            header: t('aiWorkspace.chainPreset.colStatus'),
            cell: (entry) =>
              entry.enabled ? t('status.ACTIVE') : t('aiWorkspace.chainPreset.disabledMark'),
          },
        ]}
        isLoading={entriesPending}
        confirmLabel={t('aiWorkspace.chainPreset.add')}
        onConfirm={(ids) => {
          const next = [...currentIds]
          for (const id of ids) {
            const numeric = Number(id)
            if (!Number.isFinite(numeric) || next.includes(numeric)) continue
            const entry = entryById.get(numeric)
            if (!entry || !entry.enabled) continue
            next.push(numeric)
          }
          setDraftState(next)
          setPickerOpen(false)
        }}
        onClose={() => setPickerOpen(false)}
      />

      <details className="group border-t border-admin pt-3">
        <summary className="admin-focus-ring cursor-pointer list-none text-v5-sm font-medium text-admin-muted hover:text-admin">
          <span className="inline-flex items-center gap-1">
            <ChevronRight className="h-3.5 w-3.5 transition group-open:rotate-90" aria-hidden />
            {t('aiWorkspace.chainPreset.templateLabel')}
          </span>
        </summary>
        <div className="mt-2 flex flex-wrap items-center gap-2">
        <Select
          className={adminFieldClass}
          style={{ maxWidth: 260 }}
          value={templateSelection}
          disabled={presetsPending}
          onChange={(event) => setTemplateSelection(event.target.value)}
          aria-label={t('aiWorkspace.chainPreset.templateLabel')}
        >
          <option value="">{t('aiWorkspace.chainPreset.templateNone')}</option>
          {presets.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.name}
            </option>
          ))}
        </Select>
        <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
          <button
            type="button"
            className={adminSecondaryButtonClass}
            disabled={templateSelection === '' || loadMutation.isPending}
            onClick={() => setConfirmingLoad(true)}
          >
            {t('aiWorkspace.chainPreset.loadTemplate')}
          </button>
        </PermissionGate>
        <input
          className={adminFieldClass}
          style={{ maxWidth: 200 }}
          value={templateName}
          onChange={(event) => setTemplateName(event.target.value)}
          placeholder={t('aiWorkspace.chainPreset.templateNamePlaceholder')}
          aria-label={t('aiWorkspace.chainPreset.templateNamePlaceholder')}
        />
        <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
          <button
            type="button"
            className={adminSecondaryButtonClass}
            disabled={dirty || templateName.trim() === '' || saveAsMutation.isPending}
            onClick={() => saveAsMutation.mutate()}
          >
            {saveAsMutation.isPending ? <Spinner /> : null}
            {t('aiWorkspace.chainPreset.saveAsTemplate')}
          </button>
        </PermissionGate>
        </div>
      </details>

      {confirmingLoad ? (
        <FormDialog
          title={t('aiWorkspace.chainPreset.loadConfirmTitle')}
          closeLabel={t('aiWorkspace.chainPreset.loadConfirmCancel')}
          onClose={() => setConfirmingLoad(false)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">
            {t('aiWorkspace.chainPreset.loadConfirmBody', {
              name: presets.find((preset) => preset.id === Number(templateSelection))?.name ?? '',
              mode,
            })}
          </p>
          {(() => {
            const preset = presets.find((item) => item.id === Number(templateSelection))
            const dropped = (preset?.entryIds ?? []).filter((entryId) => {
              const entry = entryById.get(entryId)
              return !entry || (entry.mode ?? 'KEY') !== mode
            })
            if (!catalogReady) {
              return (
                <p className="mt-3 text-v5-sm text-warning-emphasis" role="status">
                  {t('aiWorkspace.chainPreset.loadCatalogPending')}
                </p>
              )
            }
            return dropped.length > 0 ? (
              <p className="mt-3 text-v5-sm text-warning-emphasis" role="alert">
                {t('aiWorkspace.chainPreset.loadDroppedMembers', {
                  mode,
                  names: dropped
                    .map((entryId) => {
                      const entry = entryById.get(entryId)
                      return entry
                        ? `${entry.displayName || entry.modelSpec} (${entry.mode ?? 'KEY'})`
                        : `#${entryId}`
                    })
                    .join(', '),
                })}
              </p>
            ) : null
          })()}
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              onClick={() => setConfirmingLoad(false)}
            >
              {t('aiWorkspace.chainPreset.loadConfirmCancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={loadMutation.isPending || !catalogReady}
              onClick={() => loadMutation.mutate()}
            >
              {loadMutation.isPending ? <Spinner /> : null}
              {t('aiWorkspace.chainPreset.loadConfirmAction')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}

/**
 * 对话链编辑器：CLI / KEY 各有一份有序名单，分段切换只编当前模式。
 * 两个模式同时挂载、非当前的隐藏，切换分段不丢未保存草稿。
 */
export function AgentAiChainPresetSection({ agentId }: { agentId: number }) {
  const { t } = useTranslation('sites')
  const { t: tCommon } = useTranslation('common')
  const [activeMode, setActiveMode] = useState<AiChainMode>('CLI')

  const chainQuery = useQuery({
    queryKey: ['sites', agentId, 'ai', 'chain'],
    queryFn: () => aiApi.getAgentChain(agentId),
  })
  const presetsQuery = useQuery({
    queryKey: ['ai', 'chain-presets'],
    queryFn: () => aiApi.listChainPresets(),
  })
  const entriesQuery = useQuery({
    queryKey: queryKeys.ai.modelEntries,
    queryFn: () => aiApi.listModelEntries(),
  })
  const channelsQuery = useQuery({
    queryKey: queryKeys.ai.modelChannels,
    queryFn: () => aiApi.listModelChannels(),
  })

  const entries = entriesQuery.data ?? []
  const entryById = new Map(entries.map((entry) => [entry.id, entry]))
  const channels = channelsQuery.data?.channels ?? []
  const channelTypes = channelsQuery.data?.types ?? []
  const presets = presetsQuery.data ?? []
  const cliCount = chainQuery.data?.cliEntryIds.length ?? 0
  const keyCount = chainQuery.data?.keyEntryIds.length ?? 0

  const retryLoad = () => {
    if (chainQuery.isError) void chainQuery.refetch()
    if (entriesQuery.isError) void entriesQuery.refetch()
  }

  return (
    <div className="space-y-4">
      {chainQuery.isError || entriesQuery.isError ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3" role="alert">
          <AlertCircle className="h-4.5 w-4.5 shrink-0 text-danger-emphasis" aria-hidden />
          <p className="min-w-0 flex-1 text-v5-base text-danger-emphasis">
            {t('aiWorkspace.chainPreset.loadError')}
          </p>
          <button
            type="button"
            className={cn(adminSecondaryButtonSmClass, 'shrink-0')}
            onClick={retryLoad}
          >
            {tCommon('table.retry')}
          </button>
        </div>
      ) : (
        <>
          <FilterTabs
            tabs={ROW_ORDER.map((mode) => ({
              key: mode,
              label: mode,
              count: mode === 'CLI' ? cliCount : keyCount,
            }))}
            activeKey={activeMode}
            onChange={(key) => setActiveMode(key as AiChainMode)}
          />
          {ROW_ORDER.map((rowMode) => (
            <div key={`${agentId}-${rowMode}`} className={rowMode === activeMode ? '' : 'hidden'}>
              <ChainModeRow
                agentId={agentId}
                mode={rowMode}
                chain={chainQuery.data}
                chainPending={chainQuery.isPending}
                entries={entries}
                entryById={entryById}
                entriesPending={entriesQuery.isPending}
                entriesError={entriesQuery.isError}
                channels={channels}
                channelTypes={channelTypes}
                presets={presets}
                presetsPending={presetsQuery.isPending}
              />
            </div>
          ))}
        </>
      )}
    </div>
  )
}
