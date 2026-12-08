import { Info, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'

import { AdminPageHeader, FilterTabs } from '@/components/admin'
import { adminPrimaryButtonClass } from '@/components/admin/controls'
import { PermissionGate } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import { ChainPresetsCard } from './chainPresetsCard'
import { ModelChannelsPane } from './modelChannelsPane'
import { parseModelPageTab, type ModelPageTab } from './modelEntriesShared'
import { ProxyClientKeysPane, ProxyStatusCard } from './proxyServicesPanels'

/**
 * 模型 API 管理页：URL `?tab=channels|chains|proxy` 为分区真相源；缺省或非法值
 * replace 规范化为 channels，旧的 `?mode=` 一并去掉。通道分区的选中项在 `?channel=`。
 * 页头主 CTA 随 tab 切换（添加通道 / 新建模板 / 新建客户端 key）。
 */
export function AiModelEntriesPage() {
  const { t } = useTranslation('aiAdmin')
  const [searchParams, setSearchParams] = useSearchParams()
  const rawTab = searchParams.get('tab')
  const parsedTab = parseModelPageTab(rawTab)
  const hasLegacyMode = searchParams.has('mode')
  const tab: ModelPageTab = hasLegacyMode ? 'channels' : (parsedTab ?? 'channels')

  const [channelAddNonce, setChannelAddNonce] = useState(0)
  const [chainCreateNonce, setChainCreateNonce] = useState(0)
  const [proxyCreateNonce, setProxyCreateNonce] = useState(0)

  useEffect(() => {
    if (parsedTab && !hasLegacyMode) return
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('mode')
        next.set('tab', 'channels')
        return next
      },
      { replace: true },
    )
  }, [hasLegacyMode, parsedTab, setSearchParams])

  function setTab(nextTab: string) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('tab', parseModelPageTab(nextTab) ?? 'channels')
      return next
    })
  }

  const headerAction = (
    <PermissionGate code={PERMISSION_CODES.aiModelUpdate}>
      {tab === 'channels' ? (
        <button
          type="button"
          className={adminPrimaryButtonClass}
          onClick={() => setChannelAddNonce((n) => n + 1)}
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t('modelChannels.addChannelTitle')}
        </button>
      ) : null}
      {tab === 'chains' ? (
        <button
          type="button"
          className={adminPrimaryButtonClass}
          onClick={() => setChainCreateNonce((n) => n + 1)}
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t('settings.chainPresets.add')}
        </button>
      ) : null}
      {tab === 'proxy' ? (
        <button
          type="button"
          className={adminPrimaryButtonClass}
          onClick={() => setProxyCreateNonce((n) => n + 1)}
        >
          <Plus className="h-4 w-4" aria-hidden />
          {t('proxyServices.create')}
        </button>
      ) : null}
    </PermissionGate>
  )

  return (
    <section className="admin-content-data">
      <AdminPageHeader
        className="mb-3"
        title={t('modelManagement.title')}
        description={t('modelManagement.description')}
        action={headerAction}
        hint={
          tab === 'channels' ? (
            <div className="flex gap-2 text-sm text-admin">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
              <p>{t('modelChannels.conceptHint')}</p>
            </div>
          ) : undefined
        }
      />
      <div className="space-y-4">
        <FilterTabs
          tabs={[
            { key: 'channels', label: t('modelChannels.tabs.channels') },
            { key: 'chains', label: t('modelChannels.tabs.chains') },
            { key: 'proxy', label: t('modelChannels.tabs.proxy') },
          ]}
          activeKey={tab}
          onChange={setTab}
        />

        {tab === 'channels' ? <ModelChannelsPane addChannelNonce={channelAddNonce} /> : null}

        {tab === 'chains' ? <ChainPresetsCard createNonce={chainCreateNonce} /> : null}

        {tab === 'proxy' ? (
          <div className="space-y-4">
            <ProxyStatusCard />
            <section className="overflow-hidden rounded-xl border border-admin bg-admin-surface">
              <div className="border-b border-admin px-5 py-3">
                <h3 className="text-base font-semibold text-admin">{t('proxyServices.usageKeysTitle')}</h3>
                <p className="mt-1 text-sm text-admin-muted">{t('proxyServices.keysSectionHint')}</p>
              </div>
              <ProxyClientKeysPane createNonce={proxyCreateNonce} />
            </section>
          </div>
        ) : null}
      </div>
    </section>
  )
}
