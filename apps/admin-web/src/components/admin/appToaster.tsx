import { useLocation } from 'react-router-dom'
import { Toaster } from 'sonner'

import { isAgentStudioPath } from '@/router/studioPath'

/** 与 agentWorkspaceLayout 的 STUDIO_SKIN_CLASS 同值；Toaster 渲染在 body 下，Studio 根上的作用域类盖不到它。 */
const STUDIO_SKIN_CLASS = 'studio-skin-v4'

/**
 * 全局 Toaster（FE-2d）：在 Agent Studio 路径下给 toaster 容器挂 Studio 皮肤作用域类，
 * toast 的底 / 边 / 字色由 theme.css 的 `[data-sonner-toaster].studio-skin-v4` 取 Studio token（只在亮色生效）；
 * 其余页面与暗色保持原样。
 */
export function AppToaster() {
  const { pathname } = useLocation()
  return <Toaster position="top-right" className={isAgentStudioPath(pathname) ? STUDIO_SKIN_CLASS : undefined} />
}
