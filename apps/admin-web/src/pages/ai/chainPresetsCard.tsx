import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowDown, ArrowUp, X } from 'lucide-react'
import { Fragment, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { CopyableText, FormDialog, FormField, Spinner, StatusTag } from '@/components/admin'
import {
  adminDangerButtonMdClass,
  adminDangerGhostButtonSmClass,
  adminFieldClass,
  adminFormActionsClass,
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { useDraftDirty } from '@/hooks/useDraftDirty'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import type { AiChainPreset } from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'

import { entryFaceLabel } from './modelEntriesShared'

type Draft = {
  id: number | null
  name: string
  entryIds: number[]
  version: number | null
}

/**
 * 对话链模板卡（Issue #210 UoW-7 引入，#214 UoW-3 降级为模板库）：模型页维护
 * 命名链模板——成员是有序的模型入口 id 名单，顺序即链序。模板不被 agent
 * 引用：agent 在工作台把模板载入自有链时是拷贝，之后改/删模板不影响 agent。
 * 页头「新建模板」通过 createNonce 打开编辑器（主 CTA 在页壳）。
 */
export function ChainPresetsCard({ createNonce = 0 }: { createNonce?: number }) {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.aiModelUpdate)
  const [draft, setDraft] = useState<Draft | null>(null)
  const draftDirty = useDraftDirty(draft)
  const [deleting, setDeleting] = useState<AiChainPreset | null>(null)

  // 页头 CTA 通过递增 createNonce 打开新建草稿；在 render 中对齐 props，避免 effect 内同步 setState。
  const [seenCreateNonce, setSeenCreateNonce] = useState(createNonce)
  if (createNonce > seenCreateNonce) {
    setSeenCreateNonce(createNonce)
    if (canUpdate) {
      setDraft({ id: null, name: '', entryIds: [], version: null })
    }
  }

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
  const types = channelsQuery.data?.types ?? []

  const catalogReady = !entriesQuery.isPending && !entriesQuery.isError
  const catalogError = entriesQuery.isError || channelsQuery.isError
  const refetchCatalog = () => {
    void entriesQuery.refetch()
    void channelsQuery.refetch()
  }

  // 成员名读作「通道 · 模型」：同一模型 id 在两个通道是两条入口，只看模型名分不出来。
  function entryLabel(entryId: number): string {
    const entry = entryById.get(entryId)
    if (!entry) return `#${entryId}`
    return entryFaceLabel(entry, channels, types, t)
  }

  function modeLabel(mode: 'CLI' | 'KEY' | 'UNKNOWN'): string {
    if (mode === 'CLI') return 'CLI'
    if (mode === 'KEY') return 'KEY'
    return t('settings.chainPresets.unknownMode')
  }

  // 列表呈现按模式分行（DESIGN_SYSTEM §10 组链可视化）：成员按其入口 mode 分组，
  // 组内保持名单原序；缺失入口单独归 UNKNOWN，禁止默认成 KEY。
  function chainGroups(
    preset: AiChainPreset,
  ): Array<{ mode: 'CLI' | 'KEY' | 'UNKNOWN'; entryIds: number[] }> {
    const groups: Array<{ mode: 'CLI' | 'KEY' | 'UNKNOWN'; entryIds: number[] }> = []
    for (const entryId of preset.entryIds) {
      const entry = entryById.get(entryId)
      const mode: 'CLI' | 'KEY' | 'UNKNOWN' = !entry
        ? 'UNKNOWN'
        : entry.mode === 'CLI'
          ? 'CLI'
          : entry.mode === 'KEY'
            ? 'KEY'
            : 'UNKNOWN'
      const group = groups.find((item) => item.mode === mode)
      if (group) {
        group.entryIds.push(entryId)
      } else {
        groups.push({ mode, entryIds: [entryId] })
      }
    }
    return groups
  }

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['ai', 'chain-presets'] })
  }

  const saveMutation = useMutation({
    mutationFn: (value: Draft) =>
      value.id == null
        ? aiApi.createChainPreset({ name: value.name.trim(), entryIds: value.entryIds })
        : aiApi.updateChainPreset(value.id, {
            name: value.name.trim(),
            entryIds: value.entryIds,
            version: value.version ?? undefined,
          }),
    onSuccess: () => {
      setDraft(null)
      invalidate()
      toast.success(t('settings.chainPresets.saved'))
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : t('error')),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => aiApi.deleteChainPreset(id),
    onSuccess: () => {
      setDeleting(null)
      invalidate()
      toast.success(t('settings.chainPresets.deleted'))
    },
    // 业务错误（如成员不存在）：服务端文案原样呈现
    onError: (error) => toast.error(error instanceof Error ? error.message : t('error')),
  })

  function toggleMember(entryId: number) {
    setDraft((current) => {
      if (!current) return current
      const selected = current.entryIds.includes(entryId)
      return {
        ...current,
        entryIds: selected
          ? current.entryIds.filter((id) => id !== entryId)
          : [...current.entryIds, entryId],
      }
    })
  }

  function moveMember(index: number, delta: number) {
    setDraft((current) => {
      if (!current) return current
      const target = index + delta
      if (target < 0 || target >= current.entryIds.length) return current
      const ids = [...current.entryIds]
      const [moved] = ids.splice(index, 1)
      ids.splice(target, 0, moved)
      return { ...current, entryIds: ids }
    })
  }

  return (
    <article className="space-y-4 rounded-xl border border-admin bg-admin-surface p-5">
      <div>
        <h3 className="text-v5-section font-semibold text-admin">{t('settings.chainPresets.title')}</h3>
        <p className="mt-1 text-v5-base text-admin-muted">{t('settings.chainPresets.hint')}</p>
      </div>

      {catalogError ? (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3"
        >
          <AlertCircle className="h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
          <p className="min-w-0 flex-1 text-v5-base text-danger-emphasis">
            {t('settings.chainPresets.catalogLoadFailed')}
          </p>
          <button type="button" className={adminSecondaryButtonSmClass} onClick={refetchCatalog}>
            {t('settings.chainPresets.catalogRetry')}
          </button>
        </div>
      ) : null}

      {presetsQuery.isPending ? (
        <div className="space-y-2" aria-hidden>
          {[1, 2, 3].map((n) => (
            <div key={n} className="admin-skeleton h-14 w-full rounded-v5-md" />
          ))}
        </div>
      ) : presetsQuery.isError ? (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3"
        >
          <AlertCircle className="h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
          <p className="min-w-0 flex-1 text-v5-base text-danger-emphasis">
            {t('settings.chainPresets.loadFailed')}
          </p>
          <button
            type="button"
            className={adminSecondaryButtonSmClass}
            onClick={() => void presetsQuery.refetch()}
          >
            {t('retry')}
          </button>
        </div>
      ) : (presetsQuery.data ?? []).length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-admin px-4 py-10 text-center">
          <p className="text-v5-base font-medium text-admin">{t('settings.chainPresets.empty')}</p>
          <p className="text-v5-sm text-admin-muted">{t('settings.chainPresets.emptyHint')}</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {(presetsQuery.data ?? []).map((preset) => (
            <li
              key={preset.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-admin bg-admin-surface-muted px-3 py-2"
            >
              <span className="text-v5-base font-semibold text-admin">{preset.name}</span>
              <span className="ml-auto flex gap-1">
                <button
                  type="button"
                  className={adminGhostButtonClass}
                  disabled={!canUpdate}
                  onClick={() =>
                    setDraft({
                      id: preset.id,
                      name: preset.name,
                      entryIds: [...preset.entryIds],
                      version: preset.version,
                    })
                  }
                >
                  {t('settings.chainPresets.edit')}
                </button>
                <button
                  type="button"
                  className={adminDangerGhostButtonSmClass}
                  disabled={!canUpdate}
                  onClick={() => setDeleting(preset)}
                >
                  {t('settings.chainPresets.delete')}
                </button>
              </span>
              <div className="basis-full">
                {preset.entryIds.length === 0 ? (
                  <p className="text-v5-base text-admin-muted">{t('settings.chainPresets.noMembers')}</p>
                ) : (
                  <div className="space-y-2">
                    {chainGroups(preset).map((group) => (
                      <div key={group.mode} className="flex flex-wrap items-center gap-2">
                        <span className="w-16 shrink-0 self-center text-v5-sm font-semibold uppercase text-admin-muted">
                          {modeLabel(group.mode)}
                        </span>
                        {group.entryIds.map((entryId, index) => {
                          const entry = entryById.get(entryId)
                          const missing = catalogReady && entry == null
                          const primary = index === 0
                          const disabled = entry != null && !entry.enabled
                          return (
                            <Fragment key={entryId}>
                              {index > 0 ? (
                                <span
                                  className="flex flex-col items-center gap-1 self-center px-1"
                                  aria-hidden
                                >
                                  <span className="w-8 border-t border-admin" />
                                  <span className="whitespace-nowrap text-v5-sm text-admin-muted">
                                    {t('settings.chainPresets.chainTrigger')}
                                  </span>
                                </span>
                              ) : null}
                              <div
                                className={cn(
                                  'rounded-v5-md border border-admin bg-admin-surface px-3 py-2',
                                  primary && !missing && 'border-primary/50 bg-primary/5',
                                  disabled && 'border-dashed opacity-55',
                                  missing && 'border-dashed border-warning/40 bg-warning-muted',
                                )}
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-v5-base font-semibold text-admin">
                                    {entryLabel(entryId)}
                                  </span>
                                  {primary && !missing ? (
                                    <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-v5-sm font-medium text-primary">
                                      {t('settings.chainPrimary')}
                                    </span>
                                  ) : null}
                                  {missing ? (
                                    <StatusTag
                                      status="warning"
                                      tone="warning"
                                      label={t('settings.chainPresets.missingMark')}
                                    />
                                  ) : null}
                                </div>
                                {missing || !entry ? (
                                  <div className="text-v5-sm text-warning-emphasis">
                                    {t('settings.chainPresets.missingHint')}
                                  </div>
                                ) : (
                                  <CopyableText
                                    value={entry.modelSpec}
                                    className="mt-1 font-mono text-v5-sm text-admin-muted"
                                  />
                                )}
                              </div>
                            </Fragment>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {draft ? (
        <FormDialog
          title={
            draft.id == null
              ? t('settings.chainPresets.editorNew')
              : t('settings.chainPresets.editorEdit')
          }
          closeLabel={t('settings.chainPresets.cancel')}
          onClose={() => setDraft(null)}
          dirty={draftDirty}
        >
          <div className="space-y-4">
            <FormField required label={t('settings.chainPresets.name')}>
              <input
                className={adminFieldClass}
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </FormField>
            <div className="space-y-1">
              <span className="text-v5-sm font-medium text-admin-muted">
                {t('settings.chainPresets.candidates')}
              </span>
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-admin p-2">
                {entries.map((entry) => (
                  <label key={entry.id} className="flex cursor-pointer items-center gap-2 text-v5-base text-admin">
                    <input
                      type="checkbox"
                      className="admin-v4-checkbox"
                      checked={draft.entryIds.includes(entry.id)}
                      onChange={() => toggleMember(entry.id)}
                    />
                    <span className={cn(!entry.enabled && 'text-admin-muted')}>
                      {entryLabel(entry.id)}
                      <span className="ml-1 text-v5-sm text-admin-muted">
                        {(entry.mode ?? 'KEY') === 'CLI' ? 'CLI' : 'KEY'}
                        {entry.defaultEntry ? ` · ${t('settings.chainPresets.defaultMark')}` : ''}
                        {entry.enabled ? '' : ` · ${t('settings.chainPresets.disabledMark')}`}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <span className="text-v5-sm font-medium text-admin-muted">
                {t('settings.chainPresets.members')}
              </span>
              {draft.entryIds.length === 0 ? (
                <p className="text-v5-base text-admin-muted">{t('settings.chainPresets.noMembers')}</p>
              ) : (
                <ol className="space-y-1">
                  {draft.entryIds.map((entryId, index) => (
                    <li key={entryId} className="flex items-center gap-2 text-v5-base text-admin">
                      <span className="w-6 text-admin-muted">{index + 1}.</span>
                      <span className="flex-1">{entryLabel(entryId)}</span>
                      <button
                        type="button"
                        className={adminGhostButtonClass}
                        aria-label={t('settings.chainPresets.moveUp')}
                        disabled={index === 0}
                        onClick={() => moveMember(index, -1)}
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        className={adminGhostButtonClass}
                        aria-label={t('settings.chainPresets.moveDown')}
                        disabled={index === draft.entryIds.length - 1}
                        onClick={() => moveMember(index, 1)}
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        className={adminGhostButtonClass}
                        aria-label={t('settings.chainPresets.remove')}
                        onClick={() => toggleMember(entryId)}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            {catalogReady && draft.entryIds.some((entryId) => !entryById.has(entryId)) ? (
              <p className="text-v5-sm text-warning-emphasis" role="alert">
                {t('settings.chainPresets.missingHint')}{' '}
                {draft.entryIds
                  .filter((entryId) => !entryById.has(entryId))
                  .map((entryId) => `#${entryId}`)
                  .join(', ')}
              </p>
            ) : null}
            <div className={adminFormActionsClass}>
              <button
                type="button"
                className={adminSecondaryButtonClass}
                onClick={() => setDraft(null)}
              >
                {t('settings.chainPresets.cancel')}
              </button>
              <button
                type="button"
                className={adminPrimaryButtonClass}
                disabled={
                  !canUpdate ||
                  draft.name.trim() === '' ||
                  saveMutation.isPending ||
                  !catalogReady ||
                  draft.entryIds.some((entryId) => !entryById.has(entryId))
                }
                onClick={() => saveMutation.mutate(draft)}
              >
                {saveMutation.isPending ? <Spinner /> : null}
                {saveMutation.isPending
                  ? t('settings.chainPresets.saving')
                  : t('settings.chainPresets.save')}
              </button>
            </div>
          </div>
        </FormDialog>
      ) : null}

      {deleting ? (
        <FormDialog
          title={t('settings.chainPresets.deleteConfirmTitle')}
          closeLabel={t('settings.chainPresets.cancel')}
          onClose={() => setDeleting(null)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">
            {t('settings.chainPresets.deleteConfirmBody', { name: deleting.name })}
          </p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              onClick={() => setDeleting(null)}
            >
              {t('settings.chainPresets.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(deleting.id)}
            >
              {deleteMutation.isPending ? <Spinner /> : null}
              {t('settings.chainPresets.delete')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </article>
  )
}
