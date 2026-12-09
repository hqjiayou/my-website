import { Suspense } from 'react'
import { Outlet } from 'react-router-dom'

import { RouteFallback } from '@/components/page'

/**
 * 主内容区：路由页面通过 `<Outlet />` 渲染。
 * 默认列表滚动（.admin-main overflow:auto）；编辑/调试页根节点挂 .admin-page-fill 改为内部滚动。
 */
export function MainContainer() {
  return (
    <main className="admin-main">
      <Suspense fallback={<RouteFallback />}>
        <Outlet />
      </Suspense>
    </main>
  )
}
