import { Suspense } from 'react'
import { Outlet } from 'react-router-dom'

import { RouteFallback } from '@/components/page'
import { cn } from '@/lib/cn'

/**
 * 主内容区：路由页面通过 `<Outlet />` 渲染。
 * 默认列表滚动（.admin-main overflow:auto）；编辑/调试页根节点挂 .admin-page-fill 改为内部滚动。
 * studio：Agent Studio 全屏，去掉页 padding 由 Studio 自己排版。
 */
export function MainContainer({ studio = false }: { studio?: boolean }) {
  return (
    <main className={cn('admin-main', studio && 'admin-main-studio')}>
      <Suspense fallback={<RouteFallback />}>
        <Outlet />
      </Suspense>
    </main>
  )
}
