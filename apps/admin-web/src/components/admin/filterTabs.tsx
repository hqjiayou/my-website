import { cn } from '@/lib/cn'

export interface FilterTabItem {
  key: string
  label: string
  count?: number
}

interface FilterTabsProps {
  tabs: FilterTabItem[]
  activeKey: string
  onChange: (key: string) => void
  className?: string
}

/** V3：弱底边 Tabs，连续工作面；选中态主色底边，紫不进导航浅底。 */
export function FilterTabs({ tabs, activeKey, onChange, className }: FilterTabsProps) {
  return (
    <div className={cn('flex shrink-0 gap-[23px] overflow-x-auto', className)} role="tablist">
      {tabs.map((tab) => {
        const active = tab.key === activeKey
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className={cn(
              'admin-focus-ring shrink-0 border-b-2 border-transparent py-[11px] text-v5-base font-medium text-admin-muted transition hover:text-admin',
              active && 'border-primary font-semibold text-admin',
            )}
          >
            <span>{tab.label}</span>
            {tab.count != null ? (
              <span className="ml-1.5 text-v5-sm font-semibold text-admin-muted tabular-nums">{tab.count}</span>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
