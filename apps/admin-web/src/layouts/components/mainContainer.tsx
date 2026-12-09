import { Suspense } from 'react'
import { Outlet } from 'react-router-dom'

import { RouteFallback } from '@/components/page'

/**
 * 主内容区：路由页面通过 `<Outlet />` 渲染。
 * 边距落在工作面内；不再额外套厚卡片感 padding 外壳。
 */
export function MainContainer() {
  return (
    <main className="min-h-0 flex-1 overflow-auto p-[var(--admin-page-padding)]">
      <Suspense fallback={<RouteFallback />}>
        <Outlet />
      </Suspense>
    </main>
  )
}
