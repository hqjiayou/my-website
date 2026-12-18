import { Plus } from 'lucide-react'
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
 * 模型 API 管理页：URL `?tab=channels|chains|proxy`；通道选中 `?channel=`。
 * V3（暂行，该页尚未迁移 V4）：弱 Tabs + 连续工作面；channels 为 245 通道栏 master-detail（`.admin-page-fill` 内滚）。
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
    <section className="admin-page-fill admin-content-data min-w-0" data-testid="platform-models">
      <AdminPageHeader
        className="mb-0 shrink-0 pb-4"
        title={t('modelManagement.title')}
        description={t('modelManagement.description')}
        action={headerAction}
      />
      <div className="-mb-px flex min-w-0 shrink-0 [&>*]:min-w-0 [&>*]:max-w-full">
        <FilterTabs
          tabs={[
            { key: 'channels', label: t('modelChannels.tabs.channels') },
            { key: 'chains', label: t('modelChannels.tabs.chains') },
            { key: 'proxy', label: t('modelChannels.tabs.proxy') },
          ]}
          activeKey={tab}
          onChange={setTab}
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col border-t border-admin-subtle">
        {tab === 'channels' ? <ModelChannelsPane addChannelNonce={channelAddNonce} /> : null}
        {tab === 'chains' ? (
          <div className="admin-pane-scroll pt-4">
            <ChainPresetsCard createNonce={chainCreateNonce} />
          </div>
        ) : null}
        {tab === 'proxy' ? (
          <div className="admin-pane-scroll space-y-4 pt-4">
            <ProxyStatusCard />
            <section>
              <div className="border-b border-admin-subtle px-0 py-3">
                <h3 className="text-v5-base font-semibold text-admin">{t('proxyServices.usageKeysTitle')}</h3>
                <p className="mt-1 text-v5-sm text-admin-muted">{t('proxyServices.keysSectionHint')}</p>
              </div>
              <ProxyClientKeysPane createNonce={proxyCreateNonce} />
            </section>
          </div>
        ) : null}
      </div>
    </section>
  )
}
