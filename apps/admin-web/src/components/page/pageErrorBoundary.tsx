import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useRouteError } from 'react-router-dom'

import { ROUTES } from '@/router/config/routePaths'

import { ErrorState } from './errorState'

function errorText(error: unknown): string {
  if (error instanceof Error) return error.stack ? `${error.message}\n${error.stack.split('\n').slice(1, 4).join('\n')}` : error.message
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

function PageCrash({ error, onRetry, fullScreen }: { error: unknown; onRetry: () => void; fullScreen?: boolean }) {
  const { t } = useTranslation('common')
  const body = (
    <ErrorState
      title={t('errorPage.title')}
      description={t('errorPage.description')}
      detail={errorText(error)}
      onRetry={onRetry}
      retryLabel={t('errorPage.retry')}
      action={
        <Link to={ROUTES.apps.sites} className="text-v5-base text-admin-muted underline-offset-4 hover:underline">
          {t('errorPage.backHome')}
        </Link>
      }
    />
  )
  if (!fullScreen) return <div className="px-4 py-8">{body}</div>
  return <main className="flex min-h-dvh items-center justify-center bg-admin-page px-4">{body}</main>
}

interface BoundaryState {
  error: unknown
}

/**
 * 页面级错误边界：包住布局里的 <Outlet />，页面崩溃时保留侧栏与顶栏，只在内容区显示中文错误态。
 * 调用方传 resetKey={pathname}：出错后切换路由即自动复位（不重挂载正常页面）。
 */
export class PageErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, BoundaryState> {
  state: BoundaryState = { error: null }

  componentDidUpdate(prev: { resetKey?: string }) {
    // 只在已出错时随路由复位；不用 key 重挂载，避免 Studio 等嵌套布局在子路由切换时丢状态。
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { error: error ?? new Error('unknown') }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('[PageErrorBoundary]', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return <PageCrash error={this.state.error} onRetry={() => this.setState({ error: null })} />
    }
    return this.props.children
  }
}

/** data router 根 errorElement：布局之外的崩溃（守卫、布局自身）兜底，替代 React Router 的开发者默认页。 */
export function RootErrorPage() {
  const error = useRouteError()
  return <PageCrash error={error} onRetry={() => window.location.reload()} fullScreen />
}
