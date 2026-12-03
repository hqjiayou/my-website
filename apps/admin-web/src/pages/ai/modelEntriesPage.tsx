import { Info } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'

import { AdminPageHeader, FilterTabs } from '@/components/admin'

import { ChainPresetsCard } from './chainPresetsCard'
import { ModelChannelsPane } from './modelChannelsPane'
import { parseModelPageTab, type ModelPageTab } from './modelEntriesShared'
import { ProxyClientKeysPane, ProxyStatusCard } from './proxyServicesPanels'

/**
 * 模型 API 管理页：URL `?tab=channels|chains|proxy` 为分区真相源；缺省或非法值
 * replace 规范化为 channels，旧的 `?mode=` 一并去掉。通道分区的选中项在 `?channel=`。
 */
export function AiModelEntriesPage() {
  const { t } = useTranslation('aiAdmin')
  const [searchParams, setSearchParams] = useSearchParams()
  const rawTab = searchParams.get('tab')
  const parsedTab = parseModelPageTab(rawTab)
  const hasLegacyMode = searchParams.has('mode')
  const tab: ModelPageTab = hasLegacyMode ? 'channels' : (parsedTab ?? 'channels')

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

  return (
    <section className="admin-content-data">
      <AdminPageHeader title={t('modelManagement.title')} description={t('modelManagement.description')} />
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

        {tab === 'channels' ? (
          <>
            <div className="flex gap-2 rounded-xl border border-info/28 bg-info-muted px-4 py-3 text-sm text-admin">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
              <p>{t('modelChannels.conceptHint')}</p>
            </div>
            <ModelChannelsPane />
          </>
        ) : null}

        {tab === 'chains' ? <ChainPresetsCard /> : null}

        {tab === 'proxy' ? (
          <>
            <ProxyStatusCard />
            <section className="overflow-hidden rounded-xl border border-admin bg-admin-surface">
              <ProxyClientKeysPane />
            </section>
          </>
        ) : null}
      </div>
    </section>
  )
}
