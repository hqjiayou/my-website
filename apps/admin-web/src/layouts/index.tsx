import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

import { applyPreferencesToDocument } from '@/config/preferences'
import { cn } from '@/lib/cn'
import { isAgentStudioPath } from '@/router/studioPath'
import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'

import { CommandMenu } from './components/commandMenu'
import { Header } from './components/header'
import { MainContainer } from './components/mainContainer'
import { Sidebar } from './components/sidebar'

/**
 * 后台基础布局：Sidebar + 白连续工作面（Header + Main）。
 * 壳尺寸暂按 V3 reference（全局壳尚未迁移 V4）：侧栏 220／折叠 64／工作面 margin 8／radius 9；Agent Studio 路径由 V4 接管整屏（见下）。
 * 高度与滚动：外层锁 100dvh + overflow hidden；列表由 main 滚，编辑/调试用 .admin-page-fill。
 */
/** 进入某个 Agent（/agent/:数字id/**）后由 Agent Studio 接管整屏；列表 /agent 与 /agent/create 不算。 */
function useIsAgentStudioPath() {
  const { pathname } = useLocation()
  return isAgentStudioPath(pathname)
}

export function AdminLayout() {
  const sidebarCollapsed = useAdminPreferencesStore((state) => state.preferences.sidebarCollapsed)
  const studio = useIsAgentStudioPath()

  return (
    <div className="h-dvh overflow-hidden bg-admin-page text-admin">
      <SystemThemeSync />
      <CommandMenu />
      {studio ? null : <Sidebar />}
      <div
        className={cn(
          'h-dvh overflow-hidden transition-[padding] duration-200 ease-out',
          !studio &&
            (sidebarCollapsed
              ? 'lg:pl-[var(--admin-sidebar-collapsed-width)]'
              : 'lg:pl-[var(--admin-sidebar-width)]'),
        )}
      >
        <div
          className={cn(
            'admin-workspace-shell m-0 h-full rounded-none border-0',
            // V4（FE-1b）：工作面贴边（margin／radius 为 0），仅左侧一条分隔线，同 Studio 的 border-admin
            !studio &&
              'lg:m-[var(--admin-workspace-margin)] lg:mr-[var(--admin-workspace-margin)] lg:ml-0 lg:h-[calc(100dvh-var(--admin-workspace-margin)*2)] lg:rounded-[var(--admin-workspace-radius)] lg:border-l lg:border-admin',
          )}
        >
          {studio ? null : <Header />}
          <MainContainer studio={studio} />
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
