import { useQuery } from '@tanstack/react-query'
import { AlertCircle, AlertTriangle, RefreshCw, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { aiApi } from '@/api/apps/aiApi'
import { CopyableText, Spinner, StatusTag } from '@/components/admin'
import {
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { cn } from '@/lib/cn'
import { PermissionGate } from '@/router/permission'
import type {
  AiCliEntrySyncReport,
  AiModelChannel,
  AiModelChannelType,
  AiModelEntry,
  ProxyServicesAccount,
} from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'

import {
  accountQuotaPercent,
  channelModelId,
  channelTypeLabel,
  channelTypeNote,
} from './modelEntriesShared'
import { ProviderIcon } from './providerIcon'
import { accountStatus, accountTitle, brandTileClass, isReady } from './proxyServicesShared'

const EMPTY_ACCOUNTS: ProxyServicesAccount[] = []

type OauthPaneProps = {
  type: AiModelChannelType
  /** null：该 OAuth 类型还没有通道行（未连接占位）。 */
  channel: AiModelChannel | null
  entries: AiModelEntry[]
  entriesLoading: boolean
  entriesError: boolean
  entriesErrorMessage?: string
  onRetryEntries: () => void
  canUpdate: boolean
  syncPending: boolean
  syncReport: AiCliEntrySyncReport | null
  onSync: () => void
  onLogin: () => void
}

/**
 * OAuth 接入详情：说明与路由前缀、本接入方式下的代理账号、派生模型。
 * 账号来自代理状态，按 provider === cpaProvider 归到本接入。
 */
export function ModelChannelOauthPane({
  type,
  channel,
  entries,
  entriesLoading,
  entriesError,
  entriesErrorMessage,
  onRetryEntries,
  canUpdate,
  syncPending,
  syncReport,
  onSync,
  onLogin,
}: OauthPaneProps) {
  const { t } = useTranslation('aiAdmin')
  const label = channelTypeLabel(type.type, t)
  const [showDisabled, setShowDisabled] = useState(false)

  const statusQuery = useQuery({
    queryKey: ['admin', 'proxy-services'],
    queryFn: () => aiApi.getProxyServices(),
  })
  const status = statusQuery.data
  const allAccounts = status?.accounts ?? EMPTY_ACCOUNTS
  const accounts = useMemo(
    () => allAccounts.filter((account) => account.provider === type.cpaProvider),
    [allAccounts, type.cpaProvider],
  )

  const enabledEntries = useMemo(
    () => entries.filter((entry) => entry.enabled).sort(compareEntries),
    [entries],
  )
  const disabledEntries = useMemo(
    () => entries.filter((entry) => !entry.enabled).sort(compareEntries),
    [entries],
  )
  const visibleEntries = showDisabled ? [...enabledEntries, ...disabledEntries] : enabledEntries
  const prefixFailed = syncReport != null && (syncReport.prefixFailed > 0 || syncReport.status === 'PREFIX_FAILED')

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-xl border border-admin bg-admin-surface p-5">
        <div className="flex flex-wrap items-start gap-3">
          <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', brandTileClass(type.brand))}>
            <ProviderIcon id={type.brand} className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-admin">{label}</h3>
              <StatusTag status="info" tone="info" label={t('modelChannels.authOauth')} />
              {channel ? null : <StatusTag status="neutral" tone="neutral" label={t('modelChannels.notConnected')} />}
            </div>
            <p className="mt-1 text-sm text-admin-muted">{channelTypeNote(type.type, t)}</p>
          </div>
          <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
            <div className="flex shrink-0 flex-wrap gap-2">
              {channel ? (
                <button
                  type="button"
                  className={adminSecondaryButtonClass}
                  disabled={syncPending}
                  title={t('modelChannels.syncHint')}
                  onClick={onSync}
                >
                  {syncPending ? <Spinner /> : <RefreshCw className="h-4 w-4" />}
                  {t('modelChannels.sync')}
                </button>
              ) : null}
              <button type="button" className={adminPrimaryButtonClass} onClick={onLogin}>
                <Zap className="h-4 w-4" />
                {channel ? t('modelChannels.addAccount') : t('modelChannels.connect')}
              </button>
            </div>
          </PermissionGate>
        </div>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-xs text-admin-muted">{t('modelChannels.routePrefix')}</dt>
            <dd className="mt-1">
              {type.cpaPrefix ? <CopyableText value={type.cpaPrefix} className="font-mono text-sm" /> : '—'}
            </dd>
            <dd className="mt-1 text-xs text-admin-muted">
              {t('modelChannels.routePrefixHint', { prefix: type.cpaPrefix ?? '' })}
            </dd>
          </div>
          {channel ? (
            <div className="min-w-0">
              <dt className="text-xs text-admin-muted">{t('modelChannels.clientKey')}</dt>
              <dd className="mt-1 font-mono text-sm text-admin">
                {channel.apiKeyConfigured ? channel.apiKeyHint || t('modelManagement.keyConfigured') : '—'}
              </dd>
              <dd className="mt-1 text-xs text-admin-muted">{t('modelChannels.clientKeyHint')}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      {prefixFailed ? (
        <div className="flex items-start gap-3 rounded-xl border border-warning/35 bg-warning-muted px-4 py-3">
          <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-warning" aria-hidden />
          <p className="text-sm text-warning-emphasis">
            {t('modelChannels.syncPrefixFailed', { count: syncReport?.prefixFailed ?? 0 })}
          </p>
        </div>
      ) : null}
      {syncReport?.prefixEnforced === false ? (
        <div className="flex items-start gap-3 rounded-xl border border-warning/35 bg-warning-muted px-4 py-3">
          <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-warning" aria-hidden />
          <p className="text-sm text-warning-emphasis">{t('proxyServices.forcePrefixOffHint')}</p>
        </div>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-semibold text-admin">{t('modelChannels.accountsTitle')}</h3>
          {status ? <span className="text-xs tabular-nums text-admin-muted">{accounts.length}</span> : null}
        </div>
        {statusQuery.isError ? (
          <div className="flex items-start gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3">
            <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-danger-emphasis">{t('modelManagement.proxyStatusError')}</p>
              <button
                type="button"
                className={cn(adminSecondaryButtonSmClass, 'mt-2')}
                onClick={() => void statusQuery.refetch()}
              >
                {t('retry')}
              </button>
            </div>
          </div>
        ) : !status ? (
          <div className="grid gap-3 sm:grid-cols-2" aria-hidden>
            {[1, 2].map((n) => (
              <div key={n} className="space-y-3 rounded-xl border border-admin bg-admin-surface p-4">
                <div className="admin-skeleton h-4 w-40" />
                <div className="admin-skeleton h-1.5 w-full" />
                <div className="admin-skeleton h-3 w-24" />
              </div>
            ))}
          </div>
        ) : !status.reachable || !status.managementConfigured ? (
          <div className="flex items-start gap-3 rounded-xl border border-warning/35 bg-warning-muted px-4 py-3">
            <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-warning" aria-hidden />
            <p className="text-sm text-warning-emphasis">{t('modelChannels.proxyUnavailable')}</p>
          </div>
        ) : accounts.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-admin px-4 py-8 text-center">
            <p className="text-sm font-medium text-admin">{t('modelChannels.accountsEmpty', { label })}</p>
            <p className="text-xs text-admin-muted">{t('modelChannels.accountsEmptyHint')}</p>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {accounts.map((account) => (
              <AccountCard
                key={account.name}
                account={account}
                canUpdate={canUpdate}
                onRelogin={onLogin}
              />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-admin">{t('modelChannels.modelsTitle')}</h3>
            <p className="text-sm text-admin-muted">{t('modelChannels.oauthModelsHint')}</p>
          </div>
          {disabledEntries.length > 0 ? (
            <label className="flex items-center gap-2 text-xs text-admin-muted">
              <input
                type="checkbox"
                className="admin-focus-ring h-3.5 w-3.5 rounded border-admin"
                checked={showDisabled}
                onChange={(event) => setShowDisabled(event.target.checked)}
              />
              {t('modelChannels.showDisabledModels', { count: disabledEntries.length })}
            </label>
          ) : null}
        </div>
        {!channel ? (
          <p className="rounded-xl border border-dashed border-admin px-4 py-6 text-center text-sm text-admin-muted">
            {t('modelChannels.placeholderHint', { label })}
          </p>
        ) : entriesLoading ? (
          <div className="flex flex-wrap gap-2" aria-hidden>
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="admin-skeleton h-8 w-36 rounded-lg" />
            ))}
          </div>
        ) : entriesError ? (
          <div className="flex items-start gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3">
            <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-danger-emphasis">
                {entriesErrorMessage || t('modelManagement.loadFailed')}
              </p>
              <button type="button" className={cn(adminSecondaryButtonSmClass, 'mt-2')} onClick={onRetryEntries}>
                {t('retry')}
              </button>
            </div>
          </div>
        ) : visibleEntries.length === 0 ? (
          <p className="rounded-xl border border-dashed border-admin px-4 py-6 text-center text-sm text-admin-muted">
            {entries.length === 0
              ? t('modelChannels.oauthModelsEmpty')
              : t('modelChannels.oauthModelsAllDisabled')}
          </p>
        ) : (
          <ul className="divide-y divide-admin overflow-hidden rounded-xl border border-admin bg-admin-surface">
            {visibleEntries.map((entry) => {
              const modelId = channelModelId(entry.modelSpec, type)
              return (
                <li
                  key={entry.id}
                  className={cn(
                    'flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3',
                    !entry.enabled && 'opacity-60',
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-mono text-sm font-medium text-admin">{modelId}</span>
                      {entry.defaultEntry ? (
                        <StatusTag status="info" tone="info" label={t('settings.defaultBadgeCli')} />
                      ) : null}
                      {!entry.enabled ? (
                        <StatusTag status="DISABLED" tone="disabled" label={t('settings.disabledBadge')} />
                      ) : null}
                      {entry.derived ? (
                        <StatusTag
                          status="neutral"
                          tone="neutral"
                          label={t('modelChannels.derivedReadonly')}
                        />
                      ) : null}
                    </div>
                    <CopyableText value={entry.modelSpec} className="font-mono text-xs text-admin-muted" />
                  </div>
                  {entry.alias ? (
                    <span className="shrink-0 font-mono text-xs text-admin-muted">{entry.alias}</span>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

function AccountCard({
  account,
  canUpdate,
  onRelogin,
}: {
  account: ProxyServicesAccount
  canUpdate: boolean
  onRelogin: () => void
}) {
  const { t } = useTranslation('aiAdmin')
  const accountState = accountStatus(account, t)
  const used = accountQuotaPercent(account)
  const topModels = Object.entries(account.modelUsedPercent)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)

  return (
    <article className="space-y-3 rounded-xl border border-admin bg-admin-surface p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-admin">{accountTitle(account)}</p>
          <p className="truncate font-mono text-xs text-admin-muted">{account.name}</p>
        </div>
        <StatusTag status={accountState.tone} tone={accountState.tone} label={accountState.label} />
      </div>
      <div>
        <div className="flex items-center justify-between text-xs text-admin-muted">
          <span>{t('proxyServices.statQuota')}</span>
          <span className="tabular-nums">
            {used != null ? `${Math.round(used)}%` : t('proxyServices.quotaUnknown')}
          </span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-admin-surface-muted">
          <div
            className={cn('h-full rounded-full', used != null && used >= 85 ? 'bg-warning' : 'bg-chart-1')}
            style={{ width: `${Math.min(100, Math.max(0, used ?? 0))}%` }}
          />
        </div>
        {used == null ? (
          <p className="mt-1 text-xs text-admin-muted">{t('modelChannels.quotaEmptyHint')}</p>
        ) : topModels.length > 0 ? (
          <p className="mt-1 truncate text-xs text-admin-muted">
            {topModels.map(([name, pct]) => `${name} ${Math.round(pct)}%`).join(' · ')}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-4 text-xs text-admin-muted">
        <span>
          {t('proxyServices.statSuccess')}{' '}
          <span className="tabular-nums text-admin">{account.success}</span>
        </span>
        <span>
          {t('proxyServices.statFailed')}{' '}
          <span className="tabular-nums text-admin">{account.failed}</span>
        </span>
        {canUpdate && !isReady(account) ? (
          <button type="button" className={cn(adminGhostButtonClass, 'ml-auto')} onClick={onRelogin}>
            {t('modelManagement.relogin')}
          </button>
        ) : null}
      </div>
    </article>
  )
}

function compareEntries(a: AiModelEntry, b: AiModelEntry) {
  if (a.defaultEntry !== b.defaultEntry) return a.defaultEntry ? -1 : 1
  return a.modelSpec.localeCompare(b.modelSpec)
}
