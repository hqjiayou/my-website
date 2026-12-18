import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, AlertTriangle, Check, Copy, ExternalLink, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { CopyableText, FormDialog, FormField, Spinner, StatusTag } from '@/components/admin'
import {
  adminDangerButtonMdClass,
  adminDangerGhostButtonClass,
  adminFieldClass,
  adminFormActionsClass,
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import type { AiModelBrand, ProxyLoginProvider, ProxyServicesAccountPacing } from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'

import { ProviderIcon } from './providerIcon'
import { brandTileClass, isReady } from './proxyServicesShared'

type PendingLogin = { provider: ProxyLoginProvider; url: string; state: string }

/** 要登录的 OAuth 通道：provider 是代理账号的 provider，label / note 取自通道类型。 */
export type ProxyLoginTarget = {
  provider: ProxyLoginProvider
  brand: AiModelBrand
  label: string
  note: string
}

const LOGIN_TIMEOUT_MS = 5 * 60 * 1000

function pacingDuration(
  ms: number | null | undefined,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (ms == null || ms <= 0) return t('proxyServices.pacingOff')
  if (ms % 1000 === 0) return t('proxyServices.pacingSeconds', { count: ms / 1000 })
  return t('proxyServices.pacingMillis', { count: ms })
}

function pacingCount(value: number | null | undefined, t: (key: string) => string): string {
  if (value == null || value <= 0) return t('proxyServices.pacingOff')
  return String(value)
}

function PacingStrip({
  pacing,
  t,
}: {
  pacing: ProxyServicesAccountPacing | null
  t: (key: string, options?: Record<string, unknown>) => string
}) {
  const interval = pacingDuration(pacing?.minIntervalMs, t)
  const jitter =
    pacing != null && pacing.minIntervalMs > 0 && pacing.minIntervalJitterMs > 0
      ? t('proxyServices.pacingJitter', { value: pacingDuration(pacing.minIntervalJitterMs, t) })
      : null
  const rows = [
    {
      label: t('proxyServices.pacingInterval'),
      value: jitter ? `${interval}（${jitter}）` : interval,
    },
    { label: t('proxyServices.pacingInFlight'), value: pacingCount(pacing?.maxInFlight, t) },
    {
      label: t('proxyServices.pacingQuota'),
      value:
        pacing == null || pacing.quotaUsedPercent <= 0
          ? t('proxyServices.pacingOff')
          : `${pacing.quotaUsedPercent}%`,
    },
    { label: t('proxyServices.pacingMaxWait'), value: pacingDuration(pacing?.maxWaitMs, t) },
  ]
  return (
    <dl className="grid gap-3 border-b border-admin px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
      {rows.map((row) => (
        <div key={row.label}>
          <dt className="text-v5-sm text-admin-muted">{row.label}</dt>
          <dd className="mt-1 text-v5-base text-admin">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** 客户端 key 的脱敏显示：只露尾 4 位，全文不进 DOM（DS §7 密钥字段定案）。 */
function maskApiKey(apiKey: string) {
  return apiKey.length > 4 ? `••••••••${apiKey.slice(-4)}` : '••••'
}

/** 尾号标识：供删除确认文案称呼对象；key 过短时返回 null，文案改用泛称。 */
function apiKeyTail(apiKey: string) {
  return apiKey.length > 4 ? apiKey.slice(-4) : null
}

/** 脱敏 key 旁的复制钮：行为与 CopyableText 一致（clipboard＋toast），但 aria-label 不带 key 本身。 */
function ApiKeyCopyButton({ value }: { value: string }) {
  const { t } = useTranslation('common')
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      toast.success(t('actions.copied'))
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error(t('error.unknown'))
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={cn(adminGhostButtonClass, 'shrink-0')}
      title={t('actions.copy')}
      aria-label={t('actions.copy')}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-admin-success" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  )
}

/**
 * OAuth 通道登录流程（模型通道详情的「登录账号 / 重新登录」打开）：打开即发起
 * 该通道 provider 的登录并跳转上游、轮询登录结果；登录成功后失效代理与通道/条目
 * 缓存并触发一次派生同步，新账号、通道与派生条目随之出现。
 */
export function ProxyLoginFlow({
  target,
  onClose,
}: {
  target: ProxyLoginTarget | null
  onClose: () => void
}) {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const [pendingLogin, setPendingLogin] = useState<PendingLogin | null>(null)
  const provider = target?.provider ?? null

  const loginMutation = useMutation({
    mutationFn: (loginProvider: ProxyLoginProvider) => aiApi.startProxyLogin(loginProvider),
    onSuccess: (started) => {
      setPendingLogin({ provider: started.provider, url: started.url, state: started.state })
      window.open(started.url, '_blank', 'noopener,noreferrer')
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const { mutate: startLoginMutate } = loginMutation
  const autoStartedFor = useRef<string | null>(null)
  useEffect(() => {
    if (!provider) {
      autoStartedFor.current = null
      return
    }
    if (autoStartedFor.current !== provider) {
      autoStartedFor.current = provider
      startLoginMutate(provider)
    }
  }, [provider, startLoginMutate])

  useEffect(() => {
    if (!pendingLogin) return
    let stopped = false
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      if (Date.now() - startedAt > LOGIN_TIMEOUT_MS) {
        window.clearInterval(timer)
        if (!stopped) {
          setPendingLogin(null)
          toast.error(t('proxyServices.loginTimeout'))
        }
        return
      }
      void aiApi
        .proxyLoginStatus(pendingLogin.state)
        .then((result) => {
          if (stopped || result.status === 'wait') return
          window.clearInterval(timer)
          setPendingLogin(null)
          if (result.status === 'ok') {
            toast.success(t('proxyServices.loginOk'))
            void queryClient.invalidateQueries({ queryKey: ['admin', 'proxy-services'] })
            void queryClient.invalidateQueries({ queryKey: ['admin', 'proxy-services', 'usage'] })
            void aiApi
              .syncCliModelEntries()
              .then(() =>
                Promise.all([
                  queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelEntries }),
                  queryClient.invalidateQueries({ queryKey: queryKeys.ai.modelChannels }),
                ]),
              )
              .catch(() => {
                // 同步失败静默：下次打开模型通道页会再同步。
              })
            onClose()
            return
          }
          toast.error(result.error || t('proxyServices.loginError'))
        })
        .catch((error: Error) => {
          if (stopped) return
          window.clearInterval(timer)
          setPendingLogin(null)
          toast.error(error.message)
        })
    }, 2000)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [pendingLogin, queryClient, t, onClose])

  if (!target) return null

  return (
    <FormDialog
      title={t('proxyServices.loginTitle', { label: target.label })}
      closeLabel={t('proxyServices.close')}
      onClose={onClose}
    >
      <div className="flex flex-col items-start gap-3">
        <span className={cn('flex h-10 w-10 items-center justify-center rounded-xl', brandTileClass(target.brand))}>
          <ProviderIcon id={target.brand} className="h-5 w-5" />
        </span>
        <p className="text-v5-base text-admin-muted">{target.note}</p>
        {pendingLogin ? (
          <>
            <p className="flex items-center gap-2 text-v5-base text-admin-muted">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-warning" />
              {t('proxyServices.loginWaiting')}
            </p>
            <a className={adminSecondaryButtonClass} href={pendingLogin.url} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" />
              {t('proxyServices.loginOpen')}
            </a>
          </>
        ) : (
          <button
            type="button"
            className={adminPrimaryButtonClass}
            disabled={loginMutation.isPending}
            onClick={() => loginMutation.mutate(target.provider)}
          >
            {loginMutation.isPending ? <Spinner /> : <Zap className="h-4 w-4" />}
            {t('proxyServices.loginAction')}
          </button>
        )}
      </div>
    </FormDialog>
  )
}

/** 代理服务状态卡（模型页「代理服务」分区）：地址、进程与管理口、强制路由前缀。 */
export function ProxyStatusCard() {
  const { t } = useTranslation('aiAdmin')
  const statusQuery = useQuery({
    queryKey: ['admin', 'proxy-services'],
    queryFn: () => aiApi.getProxyServices(),
  })
  const status = statusQuery.data

  const forcePrefix =
    status?.forceModelPrefix === true
      ? { tone: 'active' as const, label: t('proxyServices.forcePrefixOn') }
      : status?.forceModelPrefix === false
        ? { tone: 'warning' as const, label: t('proxyServices.forcePrefixOff') }
        : { tone: 'neutral' as const, label: t('proxyServices.forcePrefixUnknown') }

  return (
    <section className="space-y-3 rounded-xl border border-admin bg-admin-surface p-5">
      <h3 className="text-v5-section font-semibold text-admin">{t('proxyServices.statusTitle')}</h3>
      {statusQuery.isError ? (
        <div className="flex items-start gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3">
          <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-v5-base font-medium text-danger-emphasis">{t('error')}</p>
            <button type="button" className={cn(adminSecondaryButtonSmClass, 'mt-2')} onClick={() => void statusQuery.refetch()}>
              {t('retry')}
            </button>
          </div>
        </div>
      ) : !status ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden>
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="space-y-2">
              <div className="admin-skeleton h-3 w-20" />
              <div className="admin-skeleton h-5 w-32" />
            </div>
          ))}
        </div>
      ) : (
        <>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0">
              <dt className="text-v5-sm text-admin-muted">{t('proxyServices.baseUrlLabel')}</dt>
              <dd className="mt-1">
                {status.baseUrl ? (
                  <CopyableText value={status.baseUrl} className="font-mono text-v5-base" />
                ) : (
                  <span className="text-v5-base text-admin-muted">{t('proxyServices.port')}</span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-v5-sm text-admin-muted">{t('proxyServices.processLabel')}</dt>
              <dd className="mt-1">
                <StatusTag
                  status={status.reachable ? 'active' : 'danger'}
                  tone={status.reachable ? 'active' : 'danger'}
                  label={status.reachable ? t('proxyServices.running') : t('proxyServices.unreachable')}
                />
              </dd>
            </div>
            <div>
              <dt className="text-v5-sm text-admin-muted">{t('proxyServices.managementLabel')}</dt>
              <dd className="mt-1">
                <StatusTag
                  status={status.managementConfigured ? 'active' : 'warning'}
                  tone={status.managementConfigured ? 'active' : 'warning'}
                  label={
                    status.managementConfigured
                      ? t('proxyServices.managementOn')
                      : t('proxyServices.managementMissing')
                  }
                />
              </dd>
            </div>
            <div>
              <dt className="text-v5-sm text-admin-muted">{t('proxyServices.forcePrefixLabel')}</dt>
              <dd className="mt-1">
                <StatusTag status={forcePrefix.tone} tone={forcePrefix.tone} label={forcePrefix.label} />
              </dd>
            </div>
          </dl>
          {status.forceModelPrefix === false ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning-muted px-3.5 py-2.5 text-v5-base text-admin">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              <p>{t('proxyServices.forcePrefixOffHint')}</p>
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}

/**
 * 客户端 key 面板（模型页「代理服务」分区）：代理调用地址与就绪状态、
 * pacing 条、客户端 key 的登记/删除（列表脱敏）。账号本身的管理（登录、
 * 派生条目）在模型通道详情里，本面板只管调用凭证与网关状态。
 * 页头「新建」通过 createNonce 打开登记对话框。
 */
export function ProxyClientKeysPane({ createNonce = 0 }: { createNonce?: number }) {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.aiModelUpdate)
  const [creating, setCreating] = useState(false)
  const [draftKey, setDraftKey] = useState('')
  const [createdKey, setCreatedKey] = useState<string | null>(null)
  const [deletingKey, setDeletingKey] = useState<string | null>(null)

  const statusQuery = useQuery({
    queryKey: ['admin', 'proxy-services'],
    queryFn: () => aiApi.getProxyServices(),
  })
  const status = statusQuery.data
  const canManage = Boolean(status?.reachable && status.managementConfigured)

  const keysQuery = useQuery({
    queryKey: ['admin', 'proxy-services', 'api-keys'],
    queryFn: () => aiApi.listProxyApiKeys(),
    enabled: canManage,
  })
  const usageQuery = useQuery({
    queryKey: ['admin', 'proxy-services', 'usage'],
    queryFn: () => aiApi.getProxyServicesUsage(),
    enabled: canManage,
  })
  const usage = usageQuery.data

  // 页头 CTA 递增 createNonce 打开新建；render 对齐 props，避免 effect 内同步 setState。
  const [seenCreateNonce, setSeenCreateNonce] = useState(createNonce)
  const [pendingCreate, setPendingCreate] = useState(false)
  if (createNonce > seenCreateNonce) {
    setSeenCreateNonce(createNonce)
    if (canUpdate && canManage) setCreating(true)
    else if (canUpdate) setPendingCreate(true)
  } else if (pendingCreate && canUpdate && canManage) {
    setPendingCreate(false)
    setCreating(true)
  }

  const createMutation = useMutation({
    mutationFn: (apiKey: string) => aiApi.createProxyApiKey(apiKey),
    onSuccess: (created) => {
      setCreatedKey(created.apiKey)
      setCreating(false)
      setDraftKey('')
      toast.success(t('proxyServices.created'))
      void queryClient.invalidateQueries({ queryKey: ['admin', 'proxy-services', 'api-keys'] })
      void queryClient.invalidateQueries({ queryKey: ['admin', 'proxy-services', 'usage'] })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const deleteMutation = useMutation({
    mutationFn: (apiKey: string) => aiApi.deleteProxyApiKey(apiKey),
    onSuccess: () => {
      toast.success(t('proxyServices.deleted'))
      void queryClient.invalidateQueries({ queryKey: ['admin', 'proxy-services', 'api-keys'] })
      void queryClient.invalidateQueries({ queryKey: ['admin', 'proxy-services', 'usage'] })
    },
    onError: (error: Error) => toast.error(error.message),
  })

  const apiBaseUrl = usage?.apiBaseUrl || (status?.baseUrl ? `${status.baseUrl.replace(/\/$/, '')}/v1` : '')
  const clientKeys = keysQuery.data?.apiKeys ?? []
  const readyAccounts = (status?.accounts ?? []).filter(isReady)
  const visibleKeys = createdKey && !clientKeys.includes(createdKey) ? [createdKey, ...clientKeys] : clientKeys

  let usageReason = ''
  if (usage && !usage.callable) {
    if (readyAccounts.length === 0) usageReason = t('proxyServices.usageNeedLogin')
    else if (!keysQuery.isLoading && clientKeys.length === 0) usageReason = t('proxyServices.usageNeedKey')
    else usageReason = t('proxyServices.usageNeedModels')
  }

  const deletingKeyTail = deletingKey ? apiKeyTail(deletingKey) : null

  return (
    <>
      {statusQuery.isLoading ? (
        <div className="space-y-3 px-4 py-4" aria-hidden>
          <div className="admin-skeleton h-5 w-56" />
          <div className="admin-skeleton h-16 w-full" />
          <div className="admin-skeleton h-5 w-40" />
        </div>
      ) : null}
      {statusQuery.isError ? (
        <div className="px-4 py-4">
          <div className="flex items-start gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3">
            <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-v5-base font-medium text-danger-emphasis">{t('error')}</p>
              <button type="button" className={cn(adminSecondaryButtonSmClass, 'mt-2')} onClick={() => void statusQuery.refetch()}>
                {t('retry')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {status && !status.reachable ? (
        <div className="px-4 py-4">
          <p className="text-v5-section font-medium text-admin">{t('proxyServices.unreachable')}</p>
          <p className="mt-2 font-mono text-v5-base text-admin-muted">{status.baseUrl || t('proxyServices.port')}</p>
          <p className="mt-2 text-v5-base text-admin-muted">{t('proxyServices.unreachableHint')}</p>
        </div>
      ) : null}

      {status?.reachable && !status.managementConfigured ? (
        <p className="px-4 py-4 text-v5-base text-warning-emphasis">{t('proxyServices.managementOff')}</p>
      ) : null}

      {canManage && status ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-admin px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="shrink-0 text-v5-sm font-semibold text-admin-muted">{t('proxyServices.callTitle')}</span>
              {apiBaseUrl ? (
                <span className="inline-flex min-w-0 items-center gap-2 rounded-lg border border-admin bg-admin-surface-muted py-1 pl-3 pr-1.5">
                  <CopyableText value={apiBaseUrl} className="min-w-0 font-mono text-v5-base" />
                </span>
              ) : (
                <span className="text-v5-base text-admin-muted">{t('proxyServices.port')}</span>
              )}
            </div>
            {usageQuery.isLoading ? (
              <span className="text-v5-base text-admin-muted">{t('loading')}</span>
            ) : (
              <StatusTag
                status={usage?.callable ? 'active' : 'warning'}
                tone={usage?.callable ? 'active' : 'warning'}
                label={usage?.callable ? t('proxyServices.usageReady') : t('proxyServices.usageNotReady')}
              />
            )}
          </div>
          {usageReason ? (
            <div className="mx-4 mt-3 flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning-muted px-3.5 py-2.5 text-v5-base text-admin">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
              <p>{usageReason}</p>
            </div>
          ) : null}
          <PacingStrip pacing={status.accountPacing} t={t} />
          <div className="px-4 py-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-v5-base font-medium text-admin">{t('proxyServices.clientKeysListTitle')}</span>
            </div>
            {keysQuery.isLoading ? <p className="text-v5-base text-admin-muted">{t('loading')}</p> : null}
            {keysQuery.isError ? (
              <div className="flex items-start gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3" role="alert">
                <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-v5-base font-medium text-danger-emphasis">{t('error')}</p>
                  <button
                    type="button"
                    className={cn(adminSecondaryButtonSmClass, 'mt-2')}
                    onClick={() => void keysQuery.refetch()}
                  >
                    {t('retry')}
                  </button>
                </div>
              </div>
            ) : null}
            {!keysQuery.isLoading && !keysQuery.isError && visibleKeys.length === 0 ? (
              <div className="rounded-xl border border-dashed border-admin px-4 py-8 text-center">
                <p className="text-v5-base font-medium text-admin">{t('proxyServices.empty')}</p>
                <p className="mt-1 text-v5-sm text-admin-muted">{t('proxyServices.emptyHint')}</p>
              </div>
            ) : null}
            {visibleKeys.length > 0 ? (
              <ul className="max-h-32 overflow-auto">
                {visibleKeys.map((apiKey) => (
                  <li key={apiKey} className="flex items-center gap-3 py-1.5">
                    <span className="flex min-w-0 flex-1 items-center gap-1 rounded-lg border border-admin bg-admin-surface-muted py-1 pl-3 pr-1">
                      <span className="min-w-0 flex-1 truncate font-mono text-v5-base">{maskApiKey(apiKey)}</span>
                      <ApiKeyCopyButton value={apiKey} />
                    </span>
                    {canUpdate ? (
                      <button
                        type="button"
                        className={cn(adminDangerGhostButtonClass, 'shrink-0')}
                        onClick={() => setDeletingKey(apiKey)}
                      >
                        {t('proxyServices.delete')}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {createdKey ? (
              <p className="mt-1 flex items-center gap-1.5 text-v5-sm text-success-emphasis">
                <Check className="h-3.5 w-3.5" />
                {t('proxyServices.createdHint')}
              </p>
            ) : null}
          </div>
        </>
      ) : null}

      {creating ? (
        <FormDialog
          title={t('proxyServices.dialog.title')}
          description={t('proxyServices.dialog.description')}
          closeLabel={t('proxyServices.close')}
          onClose={() => {
            if (createMutation.isPending) return
            setCreating(false)
            setDraftKey('')
          }}
          dirty={draftKey.trim() !== '' && !createMutation.isSuccess}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault()
              createMutation.mutate(draftKey.trim())
            }}
          >
            <FormField label={t('proxyServices.dialog.key')}>
              <input
                className={adminFieldClass}
                value={draftKey}
                autoComplete="off"
                placeholder={t('proxyServices.dialog.placeholder')}
                onChange={(event) => setDraftKey(event.target.value)}
              />
            </FormField>
            <div className={adminFormActionsClass}>
              <button
                type="button"
                className={adminSecondaryButtonClass}
                onClick={() => {
                  setCreating(false)
                  setDraftKey('')
                }}
              >
                {t('proxyServices.dialog.cancel')}
              </button>
              <button type="submit" className={adminPrimaryButtonClass} disabled={createMutation.isPending}>
                {createMutation.isPending ? <Spinner /> : null}
                {t('proxyServices.dialog.save')}
              </button>
            </div>
          </form>
        </FormDialog>
      ) : null}

      {deletingKey ? (
        <FormDialog
          title={t('proxyServices.deleteKeyTitle')}
          closeLabel={t('proxyServices.dialog.cancel')}
          onClose={() => setDeletingKey(null)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">
            {deletingKeyTail
              ? t('proxyServices.deleteKeyBody', { tail: deletingKeyTail })
              : t('proxyServices.deleteKeyBodyGeneric')}
          </p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setDeletingKey(null)}>
              {t('proxyServices.dialog.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(deletingKey, { onSuccess: () => setDeletingKey(null) })}
            >
              {deleteMutation.isPending ? <Spinner /> : null}
              {t('proxyServices.delete')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </>
  )
}
