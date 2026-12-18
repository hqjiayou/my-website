import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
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
import { v5BlockFieldClass, v5DangerButtonClass, v5FormActionsClass, v5PrimaryButtonClass, v5SecondaryButtonClass } from '@/components/admin/v5Controls'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import type {
  AiCliEntrySyncReport,
  AiModelBrand,
  AiModelChannel,
  AiModelChannelType,
  AiModelEntry,
  AiModelEntryWriteInput,
} from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'

import { ModelChannelFormDialog, ModelChannelKeyPane } from './modelChannelKeyPane'
import { ModelChannelOauthPane } from './modelChannelOauthPane'
import {
  BRAND_NAMES,
  BRAND_ORDER,
  channelLabel,
  channelTypeLabel,
  channelTypeNote,
  formatEntryUpdatedAt,
  parseChannelSelection,
} from './modelEntriesShared'
import { ProviderIcon } from './providerIcon'
import { ProxyLoginFlow, type ProxyLoginTarget } from './proxyServicesPanels'
import { brandTileClass, isLoginProvider } from './proxyServicesShared'
import { Select } from '@/components/admin/select'

const ALIAS_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/

const EMPTY_TYPES: AiModelChannelType[] = []
const EMPTY_CHANNELS: AiModelChannel[] = []
const EMPTY_ENTRIES: AiModelEntry[] = []

type UnassignedDraft = {
  id: number
  assignChannelId: number | null
  modelSpec: string
  displayName: string
  embeddingSpec: string
  enabled: boolean
  defaultEntry: boolean
  alias: string
  version: number
}

type BrandGroup = {
  brand: AiModelBrand
  types: Array<{ type: AiModelChannelType; channels: AiModelChannel[] }>
}

type ChannelDetail =
  | { kind: 'oauth'; type: AiModelChannelType; channel: AiModelChannel | null }
  | { kind: 'key'; type: AiModelChannelType; channel: AiModelChannel }
  | { kind: 'unassigned' }

/** 树序第一项：OAuth 类型（有无通道行都算）或 API 类型下的第一条通道。 */
function firstDetail(groups: BrandGroup[]): ChannelDetail | null {
  for (const group of groups) {
    for (const item of group.types) {
      if (item.type.authType === 'OAUTH') {
        return { kind: 'oauth', type: item.type, channel: item.channels[0] ?? null }
      }
      if (item.channels.length > 0) return { kind: 'key', type: item.type, channel: item.channels[0] }
    }
  }
  return null
}

/**
 * 「模型通道」分区：左侧按品牌分组的通道树，右侧选中通道详情；选中项在 URL `?channel=`。
 * 进入分区时自动跑一次 CLI 同步（OAuth 通道行与派生条目由同步维护）。
 * 页头「添加 API 通道」通过 addChannelNonce 打开新建弹窗（主 CTA 在页壳）。
 */
export function ModelChannelsPane({ addChannelNonce = 0 }: { addChannelNonce?: number }) {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.aiModelUpdate)
  const [searchParams, setSearchParams] = useSearchParams()
  const [addingType, setAddingType] = useState<string | null>(null)
  const [loginTarget, setLoginTarget] = useState<ProxyLoginTarget | null>(null)
  const [syncReport, setSyncReport] = useState<AiCliEntrySyncReport | null>(null)

  const catalogQuery = useQuery({
    queryKey: queryKeys.ai.modelChannels,
    queryFn: () => aiApi.listModelChannels(),
  })
  const entriesQuery = useQuery({
    queryKey: queryKeys.ai.modelEntries,
    queryFn: () => aiApi.listModelEntries(),
  })

  const syncMutation = useMutation<AiCliEntrySyncReport, Error, { manual: boolean }>({
    mutationFn: () => aiApi.syncCliModelEntries(),
    onSuccess: (report, { manual }) => {
      setSyncReport(report)
      void queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelEntries })
      void queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelChannels })
      if (!report.proxyReady) {
        toast.info(t('modelManagement.syncProxyUnavailable'))
      } else if (report.status === 'SNAPSHOT_UNAVAILABLE') {
        toast.info(t('modelManagement.syncSnapshotUnavailable'))
      } else if (
        manual ||
        report.created + report.claimed + report.reactivated + report.deactivated > 0 ||
        report.skippedNoClientKey > 0
      ) {
        toast.success(
          t('modelManagement.syncSummary', {
            created: report.created,
            claimed: report.claimed,
            reactivated: report.reactivated,
            deactivated: report.deactivated,
            skipped: report.skippedNoClientKey,
          }),
        )
      }
      if (report.prefixFailed > 0) {
        toast.warning(t('modelChannels.syncPrefixFailed', { count: report.prefixFailed }))
      }
    },
    onError: () => toast.error(t('modelManagement.syncFailed')),
  })
  const { mutate: runSync } = syncMutation

  const syncRan = useRef(false)
  useEffect(() => {
    if (!canUpdate || syncRan.current) return
    syncRan.current = true
    runSync({ manual: false })
  }, [canUpdate, runSync])

  const types = catalogQuery.data?.types ?? EMPTY_TYPES
  const channels = catalogQuery.data?.channels ?? EMPTY_CHANNELS
  const unassignedCount = catalogQuery.data?.unassignedEntryCount ?? 0
  const entries = entriesQuery.data ?? EMPTY_ENTRIES
  const apiTypes = useMemo(() => types.filter((type) => type.authType === 'API_KEY'), [types])

  const groups = useMemo<BrandGroup[]>(
    () =>
      BRAND_ORDER.map((brand) => ({
        brand,
        types: types
          .filter((type) => type.brand === brand)
          .map((type) => ({ type, channels: channels.filter((channel) => channel.channelType === type.type) })),
      })).filter((group) => group.types.length > 0),
    [channels, types],
  )

  // 页头主 CTA：nonce 递增打开添加通道；目录未就绪时排队，在 render 对齐避免 effect setState。
  const [seenAddNonce, setSeenAddNonce] = useState(addChannelNonce)
  const [pendingAddChannel, setPendingAddChannel] = useState(false)
  if (addChannelNonce > seenAddNonce) {
    setSeenAddNonce(addChannelNonce)
    if (canUpdate && apiTypes.length > 0) {
      setAddingType(apiTypes[0]?.type ?? null)
    } else if (canUpdate) {
      setPendingAddChannel(true)
    }
  } else if (pendingAddChannel && canUpdate && apiTypes.length > 0) {
    setPendingAddChannel(false)
    setAddingType(apiTypes[0]?.type ?? null)
  }

  const rawChannel = searchParams.get('channel')
  const detail = useMemo<ChannelDetail | null>(() => {
    const selection = parseChannelSelection(rawChannel)
    // URL 已指定选中项时，目录还在加载或 id 暂时对不上不要退回树首项，否则会闪一下错误详情。
    if (selection?.kind === 'unassigned') {
      return unassignedCount > 0 ? { kind: 'unassigned' } : null
    }
    if (selection?.kind === 'channel') {
      const channel = channels.find((item) => item.id === selection.id)
      const type = channel ? types.find((item) => item.type === channel.channelType) : undefined
      if (channel && type) {
        return type.authType === 'OAUTH' ? { kind: 'oauth', type, channel } : { kind: 'key', type, channel }
      }
      return null
    }
    if (selection?.kind === 'type') {
      const type = types.find((item) => item.type === selection.type)
      if (type?.authType === 'OAUTH') {
        return { kind: 'oauth', type, channel: channels.find((item) => item.channelType === type.type) ?? null }
      }
      return null
    }
    return firstDetail(groups)
  }, [channels, groups, rawChannel, types, unassignedCount])

  const selectedKey =
    detail == null
      ? null
      : detail.kind === 'unassigned'
        ? 'unassigned'
        : detail.channel
          ? String(detail.channel.id)
          : `type:${detail.type.type}`

  function select(param: string | null) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (param == null) next.delete('channel')
      else next.set('channel', param)
      return next
    })
  }

  const closeLogin = useCallback(() => setLoginTarget(null), [])

  function startLogin(type: AiModelChannelType) {
    if (!isLoginProvider(type.cpaProvider)) return
    setLoginTarget({
      provider: type.cpaProvider,
      brand: type.brand,
      label: channelTypeLabel(type.type, t),
      note: channelTypeNote(type.type, t),
    })
  }

  const entriesProps = {
    entriesLoading: entriesQuery.isPending,
    entriesError: entriesQuery.isError,
    entriesErrorMessage: entriesQuery.error instanceof Error ? entriesQuery.error.message : undefined,
    onRetryEntries: () => void entriesQuery.refetch(),
  }

  if (catalogQuery.isError) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3" role="alert">
        <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-v5-base font-medium text-danger-emphasis">{t('modelChannels.loadFailed')}</p>
          {catalogQuery.error instanceof Error ? (
            <p className="text-v5-base text-admin-muted">{catalogQuery.error.message}</p>
          ) : null}
          <button
            type="button"
            className={cn(v5SecondaryButtonClass, 'mt-2')}
            onClick={() => void catalogQuery.refetch()}
          >
            {t('retry')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="@container/model-channels flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] items-stretch gap-0 @[56rem]:grid-rows-none @[56rem]:grid-cols-[var(--admin-model-channels-width)_minmax(0,1fr)]">
        <aside
          data-testid="model-catalog"
          className="admin-pane-scroll min-w-0 overflow-x-auto overflow-y-hidden border-b border-admin-subtle px-2 py-2 @[56rem]:overflow-x-hidden @[56rem]:overflow-y-auto @[56rem]:border-r @[56rem]:border-b-0 @[56rem]:py-3"
        >
          {catalogQuery.isPending ? (
            <div className="space-y-2 p-2" aria-hidden>
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="admin-skeleton h-8 w-full" />
              ))}
            </div>
          ) : groups.length === 0 ? (
            <p className="px-3 py-6 text-center text-v5-base text-admin-muted">{t('modelChannels.emptyTypes')}</p>
          ) : (
            <nav className="flex items-center gap-4 @[56rem]:block @[56rem]:space-y-3" aria-label={t('modelChannels.navLabel')}>
              {groups.map((group) => (
                <div key={group.brand} className="flex shrink-0 items-center gap-1 @[56rem]:block @[56rem]:space-y-0.5">
                  <div className="flex shrink-0 items-center gap-2 px-2.5 @[56rem]:pb-1 @[56rem]:pt-1.5">
                    <span
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-md',
                        brandTileClass(group.brand),
                      )}
                    >
                      <ProviderIcon id={group.brand} className="h-3 w-3" />
                    </span>
                    <span className="admin-nav-group-title">{BRAND_NAMES[group.brand]}</span>
                  </div>
                  {group.types.map(({ type, channels: typeChannels }) => {
                    const typeLabel = channelTypeLabel(type.type, t)
                    if (type.authType === 'OAUTH') {
                      const channel = typeChannels[0] ?? null
                      const key = channel ? String(channel.id) : `type:${type.type}`
                      return (
                        <ChannelNavItem
                          key={type.type}
                          label={typeLabel}
                          meta={
                            channel ? (
                              <ModelCount enabled={channel.enabledEntryCount} total={channel.entryCount} />
                            ) : (
                              <span className="shrink-0 text-v5-sm text-admin-muted">
                                {t('modelChannels.notConnected')}
                              </span>
                            )
                          }
                          selected={selectedKey === key}
                          onSelect={() => select(key)}
                        />
                      )
                    }
                    if (typeChannels.length === 0) {
                      return (
                        <ChannelNavItem
                          key={type.type}
                          label={typeLabel}
                          meta={
                            <span className="shrink-0 text-v5-sm text-admin-muted">
                              {t('modelChannels.noApiChannelYet')}
                            </span>
                          }
                          selected={false}
                          onSelect={() => {
                            if (canUpdate) setAddingType(type.type)
                          }}
                        />
                      )
                    }
                    return typeChannels.map((channel) => (
                      <ChannelNavItem
                        key={channel.id}
                        label={channel.displayName || typeLabel}
                        sublabel={channel.displayName ? typeLabel : undefined}
                        meta={<ModelCount enabled={channel.enabledEntryCount} total={channel.entryCount} />}
                        selected={selectedKey === String(channel.id)}
                        onSelect={() => select(String(channel.id))}
                      />
                    ))
                  })}
                </div>
              ))}
              {unassignedCount > 0 ? (
                <div className="shrink-0 @[56rem]:border-t @[56rem]:border-admin-subtle @[56rem]:pt-2">
                  <ChannelNavItem
                    label={t('modelChannels.unassigned')}
                    meta={<span className="text-v5-sm tabular-nums text-admin-muted">{unassignedCount}</span>}
                    selected={selectedKey === 'unassigned'}
                    onSelect={() => select('unassigned')}
                  />
                </div>
              ) : null}
            </nav>
          )}
        </aside>

        <div className="admin-pane-scroll min-w-0" data-testid="model-detail">
          {catalogQuery.isPending ? (
            <div className="space-y-3 px-6 py-5" aria-hidden>
              <div className="admin-skeleton h-16 w-full" />
              <div className="admin-skeleton h-40 w-full" />
            </div>
          ) : detail == null ? (
            <div className="flex flex-col items-center gap-2 px-4 py-16 text-center">
              <p className="text-v5-base font-medium text-admin">{t('modelChannels.noSelection')}</p>
              <p className="text-v5-sm text-admin-muted">{t('modelChannels.noSelectionHint')}</p>
            </div>
          ) : detail.kind === 'oauth' ? (
            <ModelChannelOauthPane
              key={selectedKey}
              type={detail.type}
              channel={detail.channel}
              entries={detail.channel ? entries.filter((entry) => entry.channelId === detail.channel?.id) : EMPTY_ENTRIES}
              {...entriesProps}
              canUpdate={canUpdate}
              syncPending={syncMutation.isPending}
              syncReport={syncReport}
              onSync={() => runSync({ manual: true })}
              onLogin={() => startLogin(detail.type)}
            />
          ) : detail.kind === 'key' ? (
            <ModelChannelKeyPane
              key={selectedKey}
              type={detail.type}
              channel={detail.channel}
              apiTypes={apiTypes}
              entries={entries.filter((entry) => entry.channelId === detail.channel.id)}
              {...entriesProps}
              canUpdate={canUpdate}
              onDeleted={() => select(null)}
            />
          ) : (
            <UnassignedEntriesPane
              entries={entries.filter((entry) => entry.channelId == null)}
              apiChannels={channels.filter((channel) => channel.authType === 'API_KEY')}
              canUpdate={canUpdate}
              {...entriesProps}
            />
          )}
        </div>
      </div>

      {addingType != null ? (
        <ModelChannelFormDialog
          types={apiTypes}
          channel={null}
          initialType={addingType}
          onClose={() => setAddingType(null)}
          onSaved={(saved) => {
            setAddingType(null)
            select(String(saved.id))
          }}
        />
      ) : null}

      <ProxyLoginFlow target={loginTarget} onClose={closeLogin} />
    </div>
  )
}

function ChannelNavItem({
  label,
  sublabel,
  meta,
  selected,
  onSelect,
}: {
  label: string
  sublabel?: string
  meta: ReactNode
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-current={selected ? 'page' : undefined}
      onClick={onSelect}
      className="admin-nav-item admin-focus-ring flex h-11 w-auto max-w-60 shrink-0 items-center gap-2 px-2.5 text-left whitespace-nowrap @[56rem]:h-8 @[56rem]:w-full @[56rem]:max-w-none @[56rem]:whitespace-normal"
      title={sublabel ? `${label} · ${sublabel}` : undefined}
    >
      <span
        className={cn(
          'min-w-0 shrink truncate text-v5-base',
          selected ? 'font-semibold text-admin' : 'font-medium text-admin-muted',
        )}
      >
        {label}
      </span>
      {sublabel ? (
        <span className="hidden min-w-0 flex-1 truncate text-v5-sm text-admin-muted @[56rem]:block">{sublabel}</span>
      ) : (
        <span className="hidden flex-1 @[56rem]:block" />
      )}
      {meta}
    </button>
  )
}

function ModelCount({ enabled, total }: { enabled: number; total: number }) {
  const { t } = useTranslation('aiAdmin')
  return (
    <span
      className="shrink-0 text-v5-sm tabular-nums text-admin-muted"
      title={t('modelChannels.modelCountTitle', { enabled, total })}
    >
      {enabled}/{total}
    </span>
  )
}

function UnassignedEntriesPane({
  entries,
  apiChannels,
  canUpdate,
  entriesLoading,
  entriesError,
  entriesErrorMessage,
  onRetryEntries,
}: {
  entries: AiModelEntry[]
  apiChannels: AiModelChannel[]
  canUpdate: boolean
  entriesLoading: boolean
  entriesError: boolean
  entriesErrorMessage?: string
  onRetryEntries: () => void
}) {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<UnassignedDraft | null>(null)
  const draftDirty = useDraftDirty(draft)
  const [formTouched, setFormTouched] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<AiModelEntry | null>(null)

  function invalidateEntries() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelEntries })
    void queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelChannels })
  }

  const saveMutation = useMutation({
    mutationFn: (input: { id: number; body: AiModelEntryWriteInput }) =>
      aiApi.updateModelEntry(input.id, input.body),
    onSuccess: () => {
      toast.success(t('settings.saved'))
      setDraft(null)
      setFormTouched(false)
      invalidateEntries()
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => aiApi.deleteModelEntry(id),
    onSuccess: () => {
      toast.success(t('settings.deleted'))
      setDeleteTarget(null)
      setDraft(null)
      invalidateEntries()
    },
    onError: (error: Error) => toast.error(error.message),
  })

  function openDraft(entry: AiModelEntry) {
    if (entry.derived) return
    setFormTouched(false)
    setDraft({
      id: entry.id,
      assignChannelId: null,
      modelSpec: entry.modelSpec,
      displayName: entry.displayName,
      embeddingSpec: entry.embeddingSpec ?? '',
      enabled: entry.enabled,
      defaultEntry: entry.defaultEntry,
      alias: entry.alias ?? '',
      version: entry.version,
    })
  }

  const columns = useMemo<DataTableColumn<AiModelEntry>[]>(
    () => [
      {
        id: 'model',
        header: t('modelChannels.columns.model'),
        cell: (row) => (
          <div className="min-w-0 space-y-1">
            <div className="truncate font-semibold text-admin">{row.displayName || row.modelSpec}</div>
            <CopyableText value={row.modelSpec} className="font-mono text-v5-sm text-admin-muted" />
          </div>
        ),
      },
      {
        id: 'mode',
        header: t('modelChannels.columns.mode'),
        cell: (row) => (
          <span className="text-v5-sm text-admin">
            {row.mode === 'CLI' ? t('settings.modeCli') : t('settings.modeKey')}
          </span>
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
        id: 'updatedAt',
        header: t('modelChannels.columns.updatedAt'),
        cell: (row) => (
          <span className="whitespace-nowrap text-v5-sm tabular-nums text-admin-muted">
            {formatEntryUpdatedAt(row.updatedAt)}
          </span>
        ),
      },
      {
        id: 'actions',
        header: t('modelChannels.columns.actions'),
        className: 'w-12 text-right',
        headerClassName: 'text-right',
        cell: (row) => {
          if (!canUpdate) return null
          if (row.derived) {
            return (
              <span className="text-v5-sm text-admin-muted" title={t('modelChannels.unassignedDerivedHint')}>
                {t('modelChannels.unassignedDerivedBadge')}
              </span>
            )
          }
          const actions: Array<TableRowAction<AiModelEntry>> = [
            {
              id: 'edit',
              label: t('modelManagement.actions.edit'),
              onSelect: (item) => openDraft(item),
            },
            {
              id: 'delete',
              label: t('settings.remove'),
              danger: true,
              onSelect: (item) => setDeleteTarget(item),
            },
          ]
          return <DataTableRowActions row={row} actions={actions} />
        },
      },
    ],
    [canUpdate, t],
  )

  const aliasTrimmed = draft?.alias.trim() ?? ''
  const aliasInvalid = aliasTrimmed !== '' && !ALIAS_PATTERN.test(aliasTrimmed.toLowerCase())
  const modelSpecInvalid = formTouched && draft != null && draft.modelSpec.trim() === ''

  function submitDraft() {
    if (!draft || !canUpdate) return
    if (draft.modelSpec.trim() === '') {
      setFormTouched(true)
      return
    }
    const modelSpec = draft.modelSpec.trim()
    const body: AiModelEntryWriteInput = {
      displayName: draft.displayName.trim() || modelSpec,
      modelSpec,
      embeddingSpec: draft.embeddingSpec.trim() || null,
      enabled: draft.enabled,
      defaultEntry: draft.defaultEntry,
      alias: aliasTrimmed || null,
      version: draft.version,
    }
    if (draft.assignChannelId != null) {
      body.channelId = draft.assignChannelId
    }
    saveMutation.mutate({ id: draft.id, body })
  }

  return (
    <div className="min-w-0">
      <div className="border-b border-admin-subtle px-6 py-4">
        <h2 className="text-v5-section text-v5-text">{t('modelChannels.unassigned')}</h2>
        <p className="mt-1 max-w-3xl text-v5-sm text-v5-secondary">{t('modelChannels.unassignedHint')}</p>
      </div>
      <DataTable
        density="default"
        className="rounded-none border-0"
        columns={columns}
        data={entries}
        rowKey={(row) => row.id}
        isLoading={entriesLoading}
        isError={entriesError}
        errorMessage={entriesErrorMessage}
        onRetry={onRetryEntries}
        emptyMessage={t('modelChannels.unassignedEmpty')}
        onRowClick={
          canUpdate
            ? (row) => {
                if (!row.derived) openDraft(row)
              }
            : undefined
        }
      />

      {draft ? (
        <FormDialog
          title={t('modelChannels.editModel')}
          description={draft.modelSpec}
          closeLabel={t('settings.cancel')}
          placement="end"
          onClose={() => {
            if (saveMutation.isPending) return
            setDraft(null)
          }}
          dirty={draftDirty}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault()
              submitDraft()
            }}
          >
            <div className="space-y-4">
              <FormField
                label={t('modelChannels.unassignedAssignChannel')}
                help={t('modelChannels.unassignedAssignChannelHint')}
              >
                <Select
                  className={v5BlockFieldClass}
                  value={draft.assignChannelId ?? ''}
                  onChange={(event) => {
                    const raw = event.target.value
                    setDraft({
                      ...draft,
                      assignChannelId: raw === '' ? null : Number(raw),
                    })
                  }}
                >
                  <option value="">{t('modelChannels.unassignedAssignNone')}</option>
                  {apiChannels.map((channel) => (
                    <option key={channel.id} value={channel.id}>
                      {channelLabel(channel, t)}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField
                required
                label={t('modelChannels.unassignedModelSpec')}
                help={t('modelChannels.unassignedModelSpecHint')}
                error={modelSpecInvalid ? t('modelChannels.modelIdRequired') : undefined}
              >
                <input
                  className={cn(v5BlockFieldClass, 'font-mono')}
                  value={draft.modelSpec}
                  aria-invalid={modelSpecInvalid}
                  onChange={(event) => setDraft({ ...draft, modelSpec: event.target.value })}
                />
              </FormField>
              <FormField label={t('modelChannels.displayName')} help={t('modelChannels.displayNameHint')}>
                <input
                  className={v5BlockFieldClass}
                  value={draft.displayName}
                  placeholder={draft.modelSpec.trim()}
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
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(deleteTarget.id)}
            >
              {deleteMutation.isPending ? <Spinner /> : null}
              {t('settings.remove')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}
