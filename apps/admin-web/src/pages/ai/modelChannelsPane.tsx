import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Info, Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { DataTable, StatusTag, type DataTableColumn } from '@/components/admin'
import { adminSecondaryButtonSmClass } from '@/components/admin/controls'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import type {
  AiCliEntrySyncReport,
  AiModelBrand,
  AiModelChannel,
  AiModelChannelType,
  AiModelEntry,
} from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'

import { ModelChannelFormDialog, ModelChannelKeyPane } from './modelChannelKeyPane'
import { ModelChannelOauthPane } from './modelChannelOauthPane'
import {
  BRAND_NAMES,
  BRAND_ORDER,
  channelTypeLabel,
  channelTypeNote,
  formatEntryUpdatedAt,
  parseChannelSelection,
} from './modelEntriesShared'
import { ProviderIcon } from './providerIcon'
import { ProxyLoginFlow, type ProxyLoginTarget } from './proxyServicesPanels'
import { brandTileClass, isLoginProvider } from './proxyServicesShared'

const EMPTY_TYPES: AiModelChannelType[] = []
const EMPTY_CHANNELS: AiModelChannel[] = []
const EMPTY_ENTRIES: AiModelEntry[] = []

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
 */
export function ModelChannelsPane() {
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
    if (syncRan.current) return
    syncRan.current = true
    runSync({ manual: false })
  }, [runSync])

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
          <p className="text-sm font-medium text-danger-emphasis">{t('modelChannels.loadFailed')}</p>
          {catalogQuery.error instanceof Error ? (
            <p className="text-sm text-admin-muted">{catalogQuery.error.message}</p>
          ) : null}
          <button
            type="button"
            className={cn(adminSecondaryButtonSmClass, 'mt-2')}
            onClick={() => void catalogQuery.refetch()}
          >
            {t('retry')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="@container/model-channels">
      <div className="grid items-start gap-4 @[56rem]:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="rounded-xl border border-admin bg-admin-surface p-2">
          {catalogQuery.isPending ? (
            <div className="space-y-2 p-2" aria-hidden>
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="admin-skeleton h-10 w-full" />
              ))}
            </div>
          ) : groups.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-admin-muted">{t('modelChannels.emptyTypes')}</p>
          ) : (
            <nav className="space-y-3" aria-label={t('modelChannels.navLabel')}>
              {canUpdate && apiTypes.length > 0 ? (
                <div className="px-2">
                  <button
                    type="button"
                    className={cn(adminSecondaryButtonSmClass, 'w-full justify-center')}
                    onClick={() => setAddingType(apiTypes[0]?.type ?? null)}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden />
                    {t('modelChannels.addChannelTitle')}
                  </button>
                </div>
              ) : null}
              {groups.map((group) => (
                <div key={group.brand} className="space-y-1">
                  <div className="flex items-center gap-2 px-3 pb-1 pt-2">
                    <span
                      className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-md',
                        brandTileClass(group.brand),
                      )}
                    >
                      <ProviderIcon id={group.brand} className="h-3.5 w-3.5" />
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
                          auth={<span className="text-[10px] text-admin-muted">{t('modelChannels.authOauth')}</span>}
                          meta={
                            channel ? (
                              <ModelCount enabled={channel.enabledEntryCount} total={channel.entryCount} />
                            ) : (
                              <span className="text-xs text-admin-muted">{t('modelChannels.notConnected')}</span>
                            )
                          }
                          selected={selectedKey === key}
                          onSelect={() => select(key)}
                        />
                      )
                    }
                    return typeChannels.map((channel) => (
                      <ChannelNavItem
                        key={channel.id}
                        label={channel.displayName || typeLabel}
                        sublabel={typeLabel}
                        auth={<span className="text-[10px] text-admin-muted">{t('modelChannels.authApiKey')}</span>}
                        meta={<ModelCount enabled={channel.enabledEntryCount} total={channel.entryCount} />}
                        selected={selectedKey === String(channel.id)}
                        onSelect={() => select(String(channel.id))}
                      />
                    ))
                  })}
                </div>
              ))}
              {unassignedCount > 0 ? (
                <div className="border-t border-admin pt-2">
                  <ChannelNavItem
                    label={t('modelChannels.unassigned')}
                    meta={<span className="text-xs tabular-nums text-admin-muted">{unassignedCount}</span>}
                    selected={selectedKey === 'unassigned'}
                    onSelect={() => select('unassigned')}
                  />
                </div>
              ) : null}
            </nav>
          )}
        </aside>

        <div className="min-w-0">
          {catalogQuery.isPending ? (
            <div className="space-y-4" aria-hidden>
              <div className="admin-skeleton h-32 w-full" />
              <div className="admin-skeleton h-48 w-full" />
            </div>
          ) : detail == null ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-admin px-4 py-12 text-center">
              <p className="text-sm font-medium text-admin">{t('modelChannels.noSelection')}</p>
              <p className="text-xs text-admin-muted">{t('modelChannels.noSelectionHint')}</p>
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
            <UnassignedEntriesPane entries={entries.filter((entry) => entry.channelId == null)} {...entriesProps} />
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
  auth,
  meta,
  selected,
  onSelect,
}: {
  label: string
  sublabel?: string
  auth?: ReactNode
  meta: ReactNode
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
      className={cn(
        'admin-focus-ring flex w-full flex-col gap-1 rounded-lg px-3 py-2 text-left transition hover:bg-admin-surface-muted',
        selected && 'admin-active-inset bg-primary/12 hover:bg-primary/12',
      )}
    >
      <span className="flex w-full items-center gap-2">
        <span className={cn('min-w-0 flex-1 truncate text-sm font-medium', selected ? 'text-primary' : 'text-admin')}>
          {label}
        </span>
        {meta}
      </span>
      {auth || sublabel ? (
        <span className="flex w-full items-center gap-2">
          {auth}
          {sublabel ? <span className="min-w-0 truncate text-xs text-admin-muted">{sublabel}</span> : null}
        </span>
      ) : null}
    </button>
  )
}

function ModelCount({ enabled, total }: { enabled: number; total: number }) {
  const { t } = useTranslation('aiAdmin')
  return (
    <span
      className="shrink-0 text-xs tabular-nums text-admin-muted"
      title={t('modelChannels.modelCountTitle', { enabled, total })}
    >
      {enabled}/{total}
    </span>
  )
}

function UnassignedEntriesPane({
  entries,
  entriesLoading,
  entriesError,
  entriesErrorMessage,
  onRetryEntries,
}: {
  entries: AiModelEntry[]
  entriesLoading: boolean
  entriesError: boolean
  entriesErrorMessage?: string
  onRetryEntries: () => void
}) {
  const { t } = useTranslation('aiAdmin')
  const columns = useMemo<DataTableColumn<AiModelEntry>[]>(
    () => [
      {
        id: 'model',
        header: t('modelChannels.columns.model'),
        cell: (row) => (
          <div className="min-w-0">
            <div className="truncate font-semibold text-admin">{row.displayName || row.modelSpec}</div>
            <div className="truncate font-mono text-xs text-admin-muted">{row.modelSpec}</div>
          </div>
        ),
      },
      {
        id: 'mode',
        header: t('modelChannels.columns.mode'),
        cell: (row) => (
          <span className="text-xs text-admin">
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
          <span className="whitespace-nowrap text-xs tabular-nums text-admin-muted">
            {formatEntryUpdatedAt(row.updatedAt)}
          </span>
        ),
      },
    ],
    [t],
  )

  return (
    <div className="space-y-4">
      <div className="flex gap-2 rounded-xl border border-info/28 bg-info-muted px-4 py-3 text-sm text-admin">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
        <p>{t('modelChannels.unassignedHint')}</p>
      </div>
      <DataTable
        columns={columns}
        data={entries}
        rowKey={(row) => row.id}
        isLoading={entriesLoading}
        isError={entriesError}
        errorMessage={entriesErrorMessage}
        onRetry={onRetryEntries}
        emptyMessage={t('modelChannels.unassignedEmpty')}
      />
    </div>
  )
}
