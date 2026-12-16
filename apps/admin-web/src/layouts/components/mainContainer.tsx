import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'

import { PageErrorBoundary, RouteFallback } from '@/components/page'
import { cn } from '@/lib/cn'

/**
 * 主内容区：路由页面通过 `<Outlet />` 渲染。
 * 默认列表滚动（.admin-main overflow:auto）；编辑/调试页根节点挂 .admin-page-fill 改为内部滚动。
 * studio：Agent Studio 全屏，去掉页 padding 由 Studio 自己排版。
 */
export function MainContainer({ studio = false }: { studio?: boolean }) {
  const { pathname } = useLocation()
  return (
    <main className={cn('admin-main', studio && 'admin-main-studio')}>
      <Suspense fallback={<RouteFallback />}>
        {/* 页面崩溃只替换内容区（保留侧栏/顶栏）；出错后换路由即复位。 */}
        <PageErrorBoundary resetKey={pathname}>
          <Outlet />
        </PageErrorBoundary>
      </Suspense>
    </main>
  )
}
