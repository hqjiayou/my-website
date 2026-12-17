import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import {
  CopyableText,
  DataTable,
  DataTableRowActions,
  FormDialog,
  FormField,
  Spinner,
  StatusTag,
  type DataTableColumn,
  type TableRowAction,
} from '@/components/admin'
import { useDraftDirty } from '@/hooks/useDraftDirty'
import { v5BlockFieldClass, v5DangerButtonClass, v5DangerGhostButtonClass, v5FormActionsClass, v5PrimaryButtonClass, v5SecondaryButtonClass } from '@/components/admin/v5Controls'
import { cn } from '@/lib/cn'
import { PermissionGate } from '@/router/permission'
import type {
  AiModelChannel,
  AiModelChannelType,
  AiModelChannelWriteInput,
  AiModelEntry,
  AiModelEntryWriteInput,
} from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'

import {
  channelModelId,
  channelTypeLabel,
  channelTypeNote,
  draftFromEntry,
  emptyDraft,
  formatEntryUpdatedAt,
  type ModelEntryDraft,
} from './modelEntriesShared'
import { Select } from '@/components/admin/select'
const ALIAS_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/

type ChannelDraft = {
  channelType: string
  displayName: string
  apiKey: string
  baseUrl: string
}

/**
 * API 通道新建/编辑抽屉：新建时选 API_KEY 类型并必填 key；编辑时类型不可改、key 留空即保留。
 * 改 key / 地址由服务端同步到该通道全部条目。
 */
export function ModelChannelFormDialog({
  types,
  channel,
  initialType,
  onClose,
  onSaved,
}: {
  /** 只含 API_KEY 类型。 */
  types: AiModelChannelType[]
  channel: AiModelChannel | null
  initialType: string
  onClose: () => void
  onSaved: (channel: AiModelChannel) => void
}) {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const [touched, setTouched] = useState(false)
  const [draft, setDraft] = useState<ChannelDraft>(() =>
    channel
      ? {
          channelType: channel.channelType,
          displayName: channel.displayName,
          apiKey: '',
          baseUrl: channel.baseUrl ?? '',
        }
      : {
          channelType: initialType,
          displayName: channelTypeLabel(initialType, t),
          apiKey: '',
          baseUrl: '',
        },
  )
  const draftDirty = useDraftDirty(draft)

  const saveMutation = useMutation({
    mutationFn: (body: AiModelChannelWriteInput) =>
      channel ? aiApi.updateModelChannel(channel.id, body) : aiApi.createModelChannel(body),
    onSuccess: (saved) => {
      toast.success(t('modelChannels.channelSaved'))
      void queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelChannels })
      void queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelEntries })
      onSaved(saved)
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const nameInvalid = touched && draft.displayName.trim() === ''
  const keyInvalid = touched && channel == null && draft.apiKey.trim() === ''
  const baseUrlHint =
    draft.channelType === 'OPENAI_API'
      ? t('modelChannels.baseUrlOpenaiHint')
      : draft.channelType === 'AZURE_OPENAI'
        ? t('modelChannels.baseUrlAzureHint')
        : t('settings.baseUrlHint')

  function submit() {
    if (draft.displayName.trim() === '' || (channel == null && draft.apiKey.trim() === '')) {
      setTouched(true)
      return
    }
    const body: AiModelChannelWriteInput = {
      channelType: draft.channelType,
      displayName: draft.displayName.trim(),
      baseUrl: draft.baseUrl.trim() || null,
      version: channel?.version ?? null,
    }
    if (draft.apiKey.trim()) body.apiKey = draft.apiKey.trim()
    saveMutation.mutate(body)
  }

  return (
    <FormDialog
      title={channel ? t('modelChannels.editChannel') : t('modelChannels.addChannelTitle')}
      description={
        channel ? t('modelChannels.propagateHint') : t('modelChannels.addChannelDescription')
      }
      closeLabel={t('settings.cancel')}
      // 新建用居中弹窗（短表单）；编辑仍用右侧抽屉，改 key 时有传播说明要对照。
      placement={channel ? 'end' : 'center'}
      onClose={() => {
        if (saveMutation.isPending) return
        onClose()
      }}
      dirty={draftDirty}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="space-y-4">
          <FormField required label={t('modelChannels.channelType')} help={channelTypeNote(draft.channelType, t)}>
            <Select
              className={v5BlockFieldClass}
              value={draft.channelType}
              disabled={channel != null}
              onChange={(event) => {
                const nextType = event.target.value
                const keepName =
                  draft.displayName.trim() !== '' && draft.displayName !== channelTypeLabel(draft.channelType, t)
                setDraft({
                  ...draft,
                  channelType: nextType,
                  displayName: keepName ? draft.displayName : channelTypeLabel(nextType, t),
                })
              }}
            >
              {types.map((type) => (
                <option key={type.type} value={type.type}>
                  {channelTypeLabel(type.type, t)}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField
            required
            label={t('modelChannels.displayName')}
            error={nameInvalid ? t('modelChannels.displayNameRequired') : undefined}
          >
            <input
              className={v5BlockFieldClass}
              value={draft.displayName}
              aria-invalid={nameInvalid}
              onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
            />
          </FormField>
          <FormField
            required={channel == null}
            label={t('settings.apiKey')}
            help={channel?.apiKeyHint ? t('settings.apiKeyHint', { hint: channel.apiKeyHint }) : undefined}
            error={keyInvalid ? t('modelChannels.apiKeyRequired') : undefined}
          >
            <input
              className={v5BlockFieldClass}
              type="password"
              autoComplete="new-password"
              value={draft.apiKey}
              aria-invalid={keyInvalid}
              placeholder={channel ? t('settings.apiKeyKeep') : ''}
              onChange={(event) => setDraft({ ...draft, apiKey: event.target.value })}
            />
          </FormField>
          <FormField label={t('settings.baseUrl')} help={baseUrlHint}>
            <input
              className={v5BlockFieldClass}
              value={draft.baseUrl}
              placeholder="https://"
              onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
            />
          </FormField>
        </div>
        <div className={v5FormActionsClass}>
          <button type="button" className={v5SecondaryButtonClass} onClick={onClose}>
            {t('settings.cancel')}
          </button>
          <button type="submit" className={v5PrimaryButtonClass} disabled={saveMutation.isPending}>
            {saveMutation.isPending ? <Spinner /> : null}
            {saveMutation.isPending ? t('settings.saving') : t('settings.save')}
          </button>
        </div>
      </form>
    </FormDialog>
  )
}

type KeyPaneProps = {
  type: AiModelChannelType
  channel: AiModelChannel
  /** 只含 API_KEY 类型，供编辑抽屉的类型下拉。 */
  apiTypes: AiModelChannelType[]
  entries: AiModelEntry[]
  entriesLoading: boolean
  entriesError: boolean
  entriesErrorMessage?: string
  onRetryEntries: () => void
  canUpdate: boolean
  onDeleted: () => void
}

/**
 * API 通道详情：凭据卡（key 只显示末尾提示、地址、编辑/删除）＋本通道模型的可编辑表。
 * 条目表单不再收 key / 地址 / 模式：三者都取自通道。
 */
export function ModelChannelKeyPane({
  type,
  channel,
  apiTypes,
  entries,
  entriesLoading,
  entriesError,
  entriesErrorMessage,
  onRetryEntries,
  canUpdate,
  onDeleted,
}: KeyPaneProps) {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const [editingChannel, setEditingChannel] = useState(false)
  const [deletingChannel, setDeletingChannel] = useState(false)
  const [draft, setDraft] = useState<ModelEntryDraft | null>(null)
  const entryDraftDirty = useDraftDirty(draft)
  const [formTouched, setFormTouched] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<AiModelEntry | null>(null)

  function invalidateEntries() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelEntries })
    void queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelChannels })
  }

  const saveMutation = useMutation({
    mutationFn: (input: { id: number | null; body: AiModelEntryWriteInput }) =>
      input.id == null ? aiApi.createModelEntry(input.body) : aiApi.updateModelEntry(input.id, input.body),
    onSuccess: () => {
      toast.success(t('settings.saved'))
      setDraft(null)
      setFormTouched(false)
      invalidateEntries()
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const setDefaultMutation = useMutation({
    mutationFn: (entry: AiModelEntry) =>
      aiApi.updateModelEntry(entry.id, {
        channelId: channel.id,
        displayName: entry.displayName,
        modelSpec: entry.modelSpec,
        embeddingSpec: entry.embeddingSpec,
        enabled: true,
        defaultEntry: true,
        alias: entry.alias ?? null,
        version: entry.version,
      }),
    onSuccess: () => {
      toast.success(t('settings.defaultSet'))
      invalidateEntries()
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const deleteEntryMutation = useMutation({
    mutationFn: (id: number) => aiApi.deleteModelEntry(id),
    onSuccess: () => {
      toast.success(t('settings.deleted'))
      setDeleteTarget(null)
      setDraft(null)
      invalidateEntries()
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const deleteChannelMutation = useMutation({
    mutationFn: () => aiApi.deleteModelChannel(channel.id),
    onSuccess: () => {
      toast.success(t('modelChannels.channelDeleted'))
      setDeletingChannel(false)
      invalidateEntries()
      onDeleted()
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const { mutate: setDefault, isPending: setDefaultPending } = setDefaultMutation

  const columns = useMemo<DataTableColumn<AiModelEntry>[]>(
    () => [
      {
        id: 'model',
        header: t('modelChannels.columns.model'),
        className: 'min-w-56',
        cell: (row) => {
          const modelId = channelModelId(row.modelSpec, type)
          return (
            <div className="flex min-w-0 items-center gap-2 whitespace-nowrap">
              <span className="shrink-0 font-medium text-admin">{row.displayName || modelId}</span>
              {row.displayName && row.displayName !== modelId ? (
                <CopyableText value={row.modelSpec} className="min-w-0 font-mono text-v5-sm text-admin-muted" />
              ) : null}
            </div>
          )
        },
        sortable: true,
        sortValue: (row) => row.displayName || row.modelSpec,
      },
      {
        id: 'alias',
        header: t('modelChannels.columns.alias'),
        cell: (row) =>
          row.alias ? (
            <span className="font-mono text-v5-sm text-admin">{row.alias}</span>
          ) : (
            <span className="text-v5-sm text-admin-muted">—</span>
          ),
      },
      {
        id: 'embedding',
        header: t('modelChannels.columns.embedding'),
        cell: (row) =>
          row.embeddingSpec ? (
            <CopyableText value={row.embeddingSpec} className="max-w-64 font-mono text-v5-sm text-admin" />
          ) : (
            <span className="text-v5-sm text-admin-muted">—</span>
          ),
      },
      {
        id: 'enabled',
        header: t('modelChannels.columns.enabled'),
        cell: (row) =>
          row.enabled ? (
            <StatusTag status="ACTIVE" tone="active" label={t('modelManagement.enabledYes')} />
          ) : (
            <StatusTag status="DISABLED" tone="disabled" label={t('settings.disabledBadge')} />
          ),
      },
      {
        id: 'default',
        header: t('modelChannels.columns.default'),
        cell: (row) =>
          row.defaultEntry ? (
            <span className="rounded-md bg-admin-surface-muted px-1.5 py-0.5 text-v5-label font-medium text-admin-muted">
              {t('settings.defaultBadgeKey')}
            </span>
          ) : (
            <span className="text-v5-sm text-admin-muted">—</span>
          ),
      },
      {
        id: 'updatedAt',
        header: t('modelChannels.columns.updatedAt'),
        cell: (row) => (
          <span className="whitespace-nowrap text-v5-sm tabular-nums text-admin-muted">
            {formatEntryUpdatedAt(row.updatedAt)}
          </span>
        ),
        sortable: true,
        sortValue: (row) => row.updatedAt ?? '',
      },
      {
        id: 'actions',
        header: t('modelChannels.columns.actions'),
        className: 'w-12 text-right',
        headerClassName: 'text-right',
        cell: (row) => {
          if (!canUpdate) return null
          const actions: Array<TableRowAction<AiModelEntry>> = [
            {
              id: 'edit',
              label: t('modelManagement.actions.edit'),
              onSelect: (item) => {
                setFormTouched(false)
                setDraft(draftFromEntry(item, channel.id, type))
              },
            },
          ]
          if (row.enabled && !row.defaultEntry) {
            actions.push({
              id: 'setDefault',
              label: t('settings.setDefault'),
              onSelect: (item) => setDefault(item),
              disabled: setDefaultPending,
            })
          }
          actions.push({
            id: 'delete',
            label: t('settings.remove'),
            danger: true,
            onSelect: (item) => setDeleteTarget(item),
          })
          return <DataTableRowActions row={row} actions={actions} />
        },
      },
    ],
    [canUpdate, channel.id, setDefault, setDefaultPending, t, type],
  )

  const aliasTrimmed = draft?.alias.trim() ?? ''
  const aliasInvalid = aliasTrimmed !== '' && !ALIAS_PATTERN.test(aliasTrimmed.toLowerCase())
  const modelIdInvalid = formTouched && draft != null && draft.modelId.trim() === ''

  function submitDraft() {
    if (!draft || !canUpdate) return
    if (draft.modelId.trim() === '') {
      setFormTouched(true)
      return
    }
    const modelId = draft.modelId.trim()
    saveMutation.mutate({
      id: draft.id,
      body: {
        channelId: draft.channelId,
        displayName: draft.displayName.trim() || modelId,
        modelSpec: modelId,
        embeddingSpec: draft.embeddingSpec.trim() || null,
        enabled: draft.enabled,
        defaultEntry: draft.defaultEntry,
        alias: aliasTrimmed || null,
        version: draft.version,
      },
    })
  }

  const deleteBlocked = channel.entryCount > 0

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-admin-subtle px-6 py-4">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-v5-section text-v5-text">
            <span className="truncate">{channel.displayName}</span>
            <span className="rounded-md bg-admin-surface-muted px-1.5 py-0.5 text-v5-label font-medium text-admin-muted">
              {t('modelChannels.authApiKey')}
            </span>
          </h2>
          <p className="mt-1 text-v5-base text-admin-muted">
            {channelTypeLabel(type.type, t)} · {t('modelChannels.protocolPrefix')}{' '}
            <CopyableText value={type.protocolPrefix} className="font-mono text-v5-sm" />
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-v5-sm text-admin-muted">
            <span className="inline-flex items-center gap-1.5">
              <span>{t('settings.apiKey')}</span>
              {channel.apiKeyConfigured ? (
                <span className="rounded-md bg-admin-surface-muted px-1.5 py-0.5 font-mono text-v5-sm text-admin-muted">
                  {channel.apiKeyHint || t('modelManagement.keyConfigured')}
                </span>
              ) : (
                <StatusTag status="warning" tone="warning" label={t('modelManagement.keyMissing')} />
              )}
            </span>
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <span className="shrink-0">{t('settings.baseUrl')}</span>
              {channel.baseUrl ? (
                <CopyableText value={channel.baseUrl} className="max-w-72 truncate font-mono text-v5-sm" />
              ) : (
                <span>{t('modelChannels.baseUrlDefault')}</span>
              )}
            </span>
          </p>
        </div>
        <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" className={v5SecondaryButtonClass} onClick={() => setEditingChannel(true)}>
              {t('modelChannels.editChannel')}
            </button>
            <span title={deleteBlocked ? t('modelChannels.deleteBlocked', { count: channel.entryCount }) : undefined}>
              <button
                type="button"
                className={v5DangerGhostButtonClass}
                disabled={deleteBlocked}
                onClick={() => setDeletingChannel(true)}
              >
                {t('modelChannels.deleteChannel')}
              </button>
            </span>
          </div>
        </PermissionGate>
      </div>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5">
          <h3 className="text-v5-base font-semibold text-admin">
            {t('modelChannels.modelsTitle')}{' '}
            <span className="font-normal text-admin-muted">{entries.length}</span>
          </h3>
          <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
            <button
              type="button"
              className={v5PrimaryButtonClass}
              onClick={() => {
                setFormTouched(false)
                setDraft(emptyDraft(channel.id, false))
              }}
            >
              <Plus className="h-4 w-4" />
              {t('modelChannels.addModel')}
            </button>
          </PermissionGate>
        </div>
        <DataTable
          density="default"
          className="rounded-none border-0 border-t border-admin-subtle"
          columns={columns}
          data={entries}
          rowKey={(row) => row.id}
          isLoading={entriesLoading}
          isError={entriesError}
          errorMessage={entriesErrorMessage}
          onRetry={onRetryEntries}
          emptyMessage={t('modelChannels.keyModelsEmpty')}
          emptyDescription={canUpdate ? t('modelChannels.keyModelsEmptyHint') : undefined}
          onRowClick={
            canUpdate
              ? (row) => {
                  setFormTouched(false)
                  setDraft(draftFromEntry(row, channel.id, type))
                }
              : undefined
          }
        />
      </section>

      {editingChannel ? (
        <ModelChannelFormDialog
          types={apiTypes}
          channel={channel}
          initialType={channel.channelType}
          onClose={() => setEditingChannel(false)}
          onSaved={() => setEditingChannel(false)}
        />
      ) : null}

      {draft ? (
        <FormDialog
          title={draft.id == null ? t('modelChannels.addModel') : t('modelChannels.editModel')}
          description={channel.displayName}
          closeLabel={t('settings.cancel')}
          placement="end"
          onClose={() => {
            if (saveMutation.isPending) return
            setDraft(null)
          }}
          dirty={entryDraftDirty}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault()
              submitDraft()
            }}
          >
            <div className="space-y-4">
              <FormField
                required
                label={t('modelChannels.modelId')}
                help={t('modelChannels.modelIdHint', { prefix: type.protocolPrefix })}
                error={modelIdInvalid ? t('modelChannels.modelIdRequired') : undefined}
              >
                <input
                  className={cn(v5BlockFieldClass, 'font-mono')}
                  value={draft.modelId}
                  aria-invalid={modelIdInvalid}
                  placeholder={t('modelChannels.modelIdPlaceholder')}
                  onChange={(event) => setDraft({ ...draft, modelId: event.target.value })}
                />
              </FormField>
              <FormField label={t('modelChannels.displayName')} help={t('modelChannels.displayNameHint')}>
                <input
                  className={v5BlockFieldClass}
                  value={draft.displayName}
                  placeholder={draft.modelId.trim()}
                  onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
                />
              </FormField>
              <FormField
                label={t('settings.alias')}
                help={t('settings.aliasHint')}
                error={aliasInvalid ? t('settings.aliasInvalid') : undefined}
              >
                <input
                  className={v5BlockFieldClass}
                  value={draft.alias}
                  aria-invalid={aliasInvalid}
                  onChange={(event) => setDraft({ ...draft, alias: event.target.value })}
                />
              </FormField>
              <FormField label={t('settings.embeddingSpec')} help={t('settings.embeddingSpecHint')}>
                <input
                  className={v5BlockFieldClass}
                  value={draft.embeddingSpec}
                  onChange={(event) => setDraft({ ...draft, embeddingSpec: event.target.value })}
                />
              </FormField>
              {draft.sourceAgentId != null ? (
                <p className="text-v5-base text-admin-muted">
                  {t('settings.entryProvenanceNote', { id: draft.sourceAgentId })}
                </p>
              ) : null}
              <label className="flex items-center gap-2 text-v5-base text-admin">
                <input
                  type="checkbox"
                  className="admin-v4-checkbox"
                  checked={draft.enabled}
                  onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
                />
                {t('settings.enabled')}
              </label>
              <label className="flex items-center gap-2 text-v5-base text-admin">
                <input
                  type="checkbox"
                  className="admin-v4-checkbox"
                  checked={draft.defaultEntry}
                  onChange={(event) => setDraft({ ...draft, defaultEntry: event.target.checked })}
                />
                {t('settings.defaultEntry')}
              </label>
            </div>
            <div className={v5FormActionsClass}>
              <button type="button" className={v5SecondaryButtonClass} onClick={() => setDraft(null)}>
                {t('settings.cancel')}
              </button>
              <button type="submit" disabled={saveMutation.isPending || aliasInvalid} className={v5PrimaryButtonClass}>
                {saveMutation.isPending ? <Spinner /> : null}
                {saveMutation.isPending ? t('settings.saving') : t('settings.save')}
              </button>
            </div>
          </form>
        </FormDialog>
      ) : null}

      {deleteTarget ? (
        <FormDialog
          title={t('settings.deleteConfirmTitle')}
          closeLabel={t('settings.cancel')}
          onClose={() => setDeleteTarget(null)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">
            {t('settings.deleteConfirmBody', {
              name: deleteTarget.displayName.trim() || deleteTarget.modelSpec,
            })}
          </p>
          <div className={v5FormActionsClass}>
            <button type="button" className={v5SecondaryButtonClass} onClick={() => setDeleteTarget(null)}>
              {t('settings.cancel')}
            </button>
            <button
              type="button"
              className={v5DangerButtonClass}
              disabled={deleteEntryMutation.isPending}
              onClick={() => deleteEntryMutation.mutate(deleteTarget.id)}
            >
              {deleteEntryMutation.isPending ? <Spinner /> : null}
              {t('settings.remove')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      {deletingChannel ? (
        <FormDialog
          title={t('modelChannels.deleteChannel')}
          closeLabel={t('settings.cancel')}
          onClose={() => setDeletingChannel(false)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">{t('modelChannels.deleteChannelBody', { name: channel.displayName })}</p>
          <div className={v5FormActionsClass}>
            <button type="button" className={v5SecondaryButtonClass} onClick={() => setDeletingChannel(false)}>
              {t('settings.cancel')}
            </button>
            <button
              type="button"
              className={v5DangerButtonClass}
              disabled={deleteChannelMutation.isPending}
              onClick={() => deleteChannelMutation.mutate()}
            >
              {deleteChannelMutation.isPending ? <Spinner /> : null}
              {t('modelChannels.deleteChannel')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}
