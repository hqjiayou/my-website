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
  BRAND_NAMES,
  channelModelId,
  channelTypeLabel,
} from './modelEntriesShared'
import { accountStatus, accountTitle, isReady } from './proxyServicesShared'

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
    <div className="min-h-0">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-admin-subtle px-6 py-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold tracking-[-0.25px] text-admin">{label}</h2>
            <span className="rounded bg-admin-surface-muted px-1.5 py-0.5 text-[11px] text-admin-muted">
              {t('modelChannels.authOauth')}
            </span>
          </div>
          <p className="mt-1 text-sm text-admin-muted">
            {BRAND_NAMES[type.brand] ?? type.brand}
            {type.cpaPrefix ? (
              <>
                {' · '}
                {t('modelChannels.routePrefix')}{' '}
                <span className="font-mono text-xs">{type.cpaPrefix}</span>
              </>
            ) : null}
          </p>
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

      <section>
        <div className="flex items-center justify-between px-6 py-[17px]">
          <h3 className="text-sm font-semibold text-admin">
            {t('modelChannels.accountsTitle')}{' '}
            {status ? <span className="font-normal text-admin-muted">{accounts.length}</span> : null}
          </h3>
        </div>
        {statusQuery.isError ? (
          <div className="mx-6 flex items-start gap-3 rounded-md border border-danger/35 bg-danger-muted px-4 py-3">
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
          <div className="space-y-2 px-6" aria-hidden>
            {[1, 2].map((n) => (
              <div key={n} className="admin-skeleton h-10 w-full" />
            ))}
          </div>
        ) : !status.reachable || !status.managementConfigured ? (
          <div className="mx-6 flex items-start gap-3 rounded-md border border-warning/35 bg-warning-muted px-4 py-3">
            <AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-warning" aria-hidden />
            <p className="text-sm text-warning-emphasis">{t('modelChannels.proxyUnavailable')}</p>
          </div>
        ) : accounts.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-admin-muted">
            {t('modelChannels.accountsEmpty', { label })}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="admin-data-table">
              <thead>
                <tr>
                  <th style={{ width: '50%' }}>{t('modelChannels.accountColumn', { defaultValue: '账号' })}</th>
                  <th>{t('modelChannels.accountStatus', { defaultValue: '认证状态' })}</th>
                  <th>{t('proxyServices.statQuota')}</th>
                  <th>{t('modelChannels.actions', { defaultValue: '操作' })}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <AccountRow key={account.name} account={account} canUpdate={canUpdate} onRelogin={onLogin} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-[17px]">
          <h3 className="text-sm font-semibold text-admin">
            {t('modelChannels.modelsTitle')}{' '}
            <span className="font-normal text-admin-muted">{visibleEntries.length}</span>
          </h3>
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
          <p className="px-6 py-6 text-center text-sm text-admin-muted">
            {t('modelChannels.placeholderHint', { label })}
          </p>
        ) : entriesLoading ? (
          <div className="space-y-2 px-6" aria-hidden>
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="admin-skeleton h-10 w-full" />
            ))}
          </div>
        ) : entriesError ? (
          <div className="mx-6 flex items-start gap-3 rounded-md border border-danger/35 bg-danger-muted px-4 py-3">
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
          <p className="px-6 py-6 text-center text-sm text-admin-muted">
            {entries.length === 0
              ? t('modelChannels.oauthModelsEmpty')
              : t('modelChannels.oauthModelsAllDisabled')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="admin-data-table">
              <colgroup>
                <col style={{ width: '62%' }} />
                <col style={{ width: '22%' }} />
                <col style={{ width: '16%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>{t('modelChannels.modelSpecColumn', { defaultValue: '模型 / Model spec' })}</th>
                  <th>{t('modelChannels.attrsColumn', { defaultValue: '属性' })}</th>
                  <th>{t('modelChannels.actions', { defaultValue: '操作' })}</th>
                </tr>
              </thead>
              <tbody>
                {visibleEntries.map((entry) => {
                  const modelId = channelModelId(entry.modelSpec, type)
                  return (
                    <tr key={entry.id} className={cn(!entry.enabled && 'opacity-60')}>
                      <td>
                        <b className="text-sm text-admin">{modelId}</b>
                        <div className="mt-0.5">
                          <CopyableText value={entry.modelSpec} className="font-mono text-xs text-admin-muted" />
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {entry.defaultEntry ? (
                            <span className="rounded bg-admin-surface-muted px-1.5 py-0.5 text-[11px] text-admin-muted">
                              {t('settings.defaultBadgeCli')}
                            </span>
                          ) : null}
                          {entry.derived ? (
                            <span className="rounded bg-admin-surface-muted px-1.5 py-0.5 text-[11px] text-admin-muted">
                              {t('modelChannels.derivedReadonly')}
                            </span>
                          ) : null}
                          {!entry.enabled ? (
                            <span className="rounded bg-admin-surface-muted px-1.5 py-0.5 text-[11px] text-admin-muted">
                              {t('settings.disabledBadge')}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <span className="text-xs text-admin-muted">
                          {entry.derived ? t('modelChannels.readonly', { defaultValue: '只读' }) : '—'}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="px-6 py-3 text-xs text-admin-muted">{t('modelChannels.oauthModelsHint')}</p>
    </div>
  )
}

function AccountRow({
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

  return (
    <tr>
      <td>
        <p className="truncate text-sm text-admin">{accountTitle(account)}</p>
        <p className="truncate font-mono text-xs text-admin-muted">{account.name}</p>
      </td>
      <td>
        <StatusTag status={accountState.tone} tone={accountState.tone} label={accountState.label} />
      </td>
      <td className="text-xs text-admin-muted">
        {used == null ? t('modelChannels.quotaUnknown', { defaultValue: '未提供' }) : `${Math.round(used)}%`}
      </td>
      <td>
        {canUpdate && !isReady(account) ? (
          <button type="button" className={adminGhostButtonClass} onClick={onRelogin}>
            {t('modelChannels.relogin', { defaultValue: '重新登录' })}
          </button>
        ) : (
          <span className="text-xs text-admin-muted">—</span>
        )}
      </td>
    </tr>
  )
}

function compareEntries(a: AiModelEntry, b: AiModelEntry) {
  if (a.defaultEntry !== b.defaultEntry) return a.defaultEntry ? -1 : 1
  return a.modelSpec.localeCompare(b.modelSpec)
}
