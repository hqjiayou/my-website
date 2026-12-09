import { useEffect } from 'react'

import { applyPreferencesToDocument } from '@/config/preferences'
import { cn } from '@/lib/cn'
import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'

import { Header } from './components/header'
import { MainContainer } from './components/mainContainer'
import { Sidebar } from './components/sidebar'

/**
 * 后台基础布局：Sidebar + 白连续工作面（Header + Main）。
 * 壳尺寸对齐 V3 reference：侧栏 220／折叠 64／工作面 margin 8／radius 9。
 */
export function AdminLayout() {
  const sidebarCollapsed = useAdminPreferencesStore((state) => state.preferences.sidebarCollapsed)

  return (
    <div className="min-h-dvh bg-admin-page text-admin">
      <SystemThemeSync />
      <Sidebar />
      <div
        className={cn(
          'min-h-dvh transition-[padding] duration-200 ease-out',
          sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-[13.75rem]',
        )}
      >
        <div className="admin-workspace-shell m-0 min-h-dvh rounded-none border-0 lg:m-[var(--admin-workspace-margin)] lg:mr-[var(--admin-workspace-margin)] lg:ml-0 lg:min-h-[calc(100dvh-var(--admin-workspace-margin)*2)] lg:rounded-[var(--admin-workspace-radius)] lg:border lg:border-admin">
          <Header />
          <MainContainer />
        </div>
      </div>
    </div>
  )
}

/** themeMode=system 时跟随 prefers-color-scheme。 */
function SystemThemeSync() {
  const themeMode = useAdminPreferencesStore((state) => state.preferences.themeMode)
  const preferences = useAdminPreferencesStore((state) => state.preferences)

  useEffect(() => {
    if (themeMode !== 'system') return

    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = () => applyPreferencesToDocument(preferences)

    handleChange()
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [preferences, themeMode])

  return null
}
