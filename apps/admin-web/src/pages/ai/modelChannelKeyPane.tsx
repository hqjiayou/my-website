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
import {
  adminDangerButtonMdClass,
  adminDangerGhostButtonMdClass,
  adminFieldClass,
  adminFormActionsClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
} from '@/components/admin/controls'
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
import { ProviderIcon } from './providerIcon'
import { brandTileClass } from './proxyServicesShared'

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
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <div className="space-y-4">
          <FormField required label={t('modelChannels.channelType')} help={channelTypeNote(draft.channelType, t)}>
            <select
              className={adminFieldClass}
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
            </select>
          </FormField>
          <FormField
            required
            label={t('modelChannels.displayName')}
            error={nameInvalid ? t('modelChannels.displayNameRequired') : undefined}
          >
            <input
              className={adminFieldClass}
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
              className={adminFieldClass}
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
              className={adminFieldClass}
              value={draft.baseUrl}
              placeholder="https://"
              onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
            />
          </FormField>
        </div>
        <div className={adminFormActionsClass}>
          <button type="button" className={adminSecondaryButtonClass} onClick={onClose}>
            {t('settings.cancel')}
          </button>
          <button type="submit" className={adminPrimaryButtonClass} disabled={saveMutation.isPending}>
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
        cell: (row) => {
          const modelId = channelModelId(row.modelSpec, type)
          return (
            <div className="min-w-0 space-y-1">
              <div className="truncate font-semibold text-admin">{row.displayName || modelId}</div>
              <CopyableText value={row.modelSpec} className="font-mono text-xs text-admin-muted" />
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
            <span className="font-mono text-xs text-admin">{row.alias}</span>
          ) : (
            <span className="text-xs text-admin-muted">—</span>
          ),
      },
      {
        id: 'embedding',
        header: t('modelChannels.columns.embedding'),
        cell: (row) =>
          row.embeddingSpec ? (
            <CopyableText value={row.embeddingSpec} className="max-w-64 font-mono text-xs text-admin" />
          ) : (
            <span className="text-xs text-admin-muted">—</span>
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
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {t('settings.defaultBadgeKey')}
            </span>
          ) : (
            <span className="text-xs text-admin-muted">—</span>
          ),
      },
      {
        id: 'updatedAt',
        header: t('modelChannels.columns.updatedAt'),
        cell: (row) => (
          <span className="whitespace-nowrap text-xs tabular-nums text-admin-muted">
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
    <div className="space-y-4">
      <section className="space-y-4 rounded-xl border border-admin bg-admin-surface p-5">
        <div className="flex flex-wrap items-start gap-3">
          <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', brandTileClass(type.brand))}>
            <ProviderIcon id={type.brand} className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-base font-semibold text-admin">{channel.displayName}</h3>
              <StatusTag status="neutral" tone="neutral" label={t('modelChannels.authApiKey')} />
            </div>
            <p className="mt-1 text-sm text-admin-muted">
              {channelTypeLabel(type.type, t)} · {channelTypeNote(type.type, t)}
            </p>
          </div>
          <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button type="button" className={adminSecondaryButtonClass} onClick={() => setEditingChannel(true)}>
                {t('modelChannels.editChannel')}
              </button>
              <span title={deleteBlocked ? t('modelChannels.deleteBlocked', { count: channel.entryCount }) : undefined}>
                <button
                  type="button"
                  className={adminDangerGhostButtonMdClass}
                  disabled={deleteBlocked}
                  onClick={() => setDeletingChannel(true)}
                >
                  {t('modelChannels.deleteChannel')}
                </button>
              </span>
            </div>
          </PermissionGate>
        </div>
        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-xs text-admin-muted">{t('modelChannels.protocolPrefix')}</dt>
            <dd className="mt-1">
              <CopyableText value={type.protocolPrefix} className="font-mono text-sm" />
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-admin-muted">{t('settings.apiKey')}</dt>
            <dd className="mt-1">
              {channel.apiKeyConfigured ? (
                <span className="rounded-md bg-admin-surface-muted px-1.5 py-0.5 font-mono text-xs text-admin-muted">
                  {channel.apiKeyHint || t('modelManagement.keyConfigured')}
                </span>
              ) : (
                <StatusTag status="warning" tone="warning" label={t('modelManagement.keyMissing')} />
              )}
            </dd>
            <dd className="mt-1 text-xs text-admin-muted">{t('modelChannels.keyKeepHint')}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-admin-muted">{t('settings.baseUrl')}</dt>
            <dd className="mt-1">
              {channel.baseUrl ? (
                <CopyableText value={channel.baseUrl} className="font-mono text-sm" />
              ) : (
                <span className="text-sm text-admin-muted">{t('modelChannels.baseUrlDefault')}</span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-admin">{t('modelChannels.modelsTitle')}</h3>
          <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
            <button
              type="button"
              className={adminPrimaryButtonClass}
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
                  className={cn(adminFieldClass, 'font-mono')}
                  value={draft.modelId}
                  aria-invalid={modelIdInvalid}
                  placeholder={t('modelChannels.modelIdPlaceholder')}
                  onChange={(event) => setDraft({ ...draft, modelId: event.target.value })}
                />
              </FormField>
              <FormField label={t('modelChannels.displayName')} help={t('modelChannels.displayNameHint')}>
                <input
                  className={adminFieldClass}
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
                  className={adminFieldClass}
                  value={draft.alias}
                  aria-invalid={aliasInvalid}
                  onChange={(event) => setDraft({ ...draft, alias: event.target.value })}
                />
              </FormField>
              <FormField label={t('settings.embeddingSpec')} help={t('settings.embeddingSpecHint')}>
                <input
                  className={adminFieldClass}
                  value={draft.embeddingSpec}
                  onChange={(event) => setDraft({ ...draft, embeddingSpec: event.target.value })}
                />
              </FormField>
              {draft.sourceAgentId != null ? (
                <p className="text-sm text-admin-muted">
                  {t('settings.entryProvenanceNote', { id: draft.sourceAgentId })}
                </p>
              ) : null}
              <label className="flex items-center gap-2 text-sm text-admin">
                <input
                  type="checkbox"
                  className="admin-check"
                  checked={draft.enabled}
                  onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
                />
                {t('settings.enabled')}
              </label>
              <label className="flex items-center gap-2 text-sm text-admin">
                <input
                  type="checkbox"
                  className="admin-check"
                  checked={draft.defaultEntry}
                  onChange={(event) => setDraft({ ...draft, defaultEntry: event.target.checked })}
                />
                {t('settings.defaultEntry')}
              </label>
            </div>
            <div className={adminFormActionsClass}>
              <button type="button" className={adminSecondaryButtonClass} onClick={() => setDraft(null)}>
                {t('settings.cancel')}
              </button>
              <button type="submit" disabled={saveMutation.isPending || aliasInvalid} className={adminPrimaryButtonClass}>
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
          <p className="text-sm text-admin">
            {t('settings.deleteConfirmBody', {
              name: deleteTarget.displayName.trim() || deleteTarget.modelSpec,
            })}
          </p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setDeleteTarget(null)}>
              {t('settings.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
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
          <p className="text-sm text-admin">{t('modelChannels.deleteChannelBody', { name: channel.displayName })}</p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setDeletingChannel(false)}>
              {t('settings.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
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
