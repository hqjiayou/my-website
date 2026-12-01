import { Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'

import { AppShell } from '@/components/appShell'
import { FullScreenStatus } from '@/components/screen'

import { ROUTES } from '../config/routePaths'
import { AuthGuard } from '../guards/authGuard'
import { GuestGuard } from '../guards/guestGuard'

import { lazyNamed } from './lazyNamed'

const SharePage = lazyNamed(() => import('@/pages/share/sharePage'), 'SharePage')
const LoginPage = lazyNamed(() => import('@/pages/login/loginPage'), 'LoginPage')
const HomePage = lazyNamed(() => import('@/pages/home/homePage'), 'HomePage')
const ChatPage = lazyNamed(() => import('@/pages/chat/chatPage'), 'ChatPage')
const KnowledgePage = lazyNamed(() => import('@/pages/knowledge/knowledgePage'), 'KnowledgePage')
const MemoriesPage = lazyNamed(() => import('@/pages/memories/memoriesPage'), 'MemoriesPage')

function PageFallback({ fullScreen }: { fullScreen?: boolean }) {
  if (fullScreen) {
    return <FullScreenStatus text="載入中…" />
  }
  return (
    <div className="flex flex-1 items-center justify-center px-6 text-sm text-gpt-muted">載入中…</div>
  )
}

function LazyPage({ children, fullScreen }: { children: ReactNode; fullScreen?: boolean }) {
  return <Suspense fallback={<PageFallback fullScreen={fullScreen} />}>{children}</Suspense>
}

/**
 * 全站路由表。页面按路由 lazy；AuthGuard / GuestGuard 保持同步，
 * 鉴权与公开分享语义不依赖 chunk 加载。路径不变。
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route
        path={`${ROUTES.share}/:token`}
        element={
          <LazyPage fullScreen>
            <SharePage />
          </LazyPage>
        }
      />
      <Route element={<GuestGuard />}>
        <Route
          path={ROUTES.login}
          element={
            <LazyPage fullScreen>
              <LoginPage />
            </LazyPage>
          }
        />
      </Route>
      <Route element={<AuthGuard />}>
        <Route element={<AppShell />}>
          <Route
            path={ROUTES.home}
            element={
              <LazyPage>
                <HomePage />
              </LazyPage>
            }
          />
          <Route
            path={`${ROUTES.chat}/:conversationId?`}
            element={
              <LazyPage>
                <ChatPage />
              </LazyPage>
            }
          />
          <Route
            path={ROUTES.knowledge}
            element={
              <LazyPage>
                <KnowledgePage />
              </LazyPage>
            }
          />
          <Route
            path={ROUTES.memories}
            element={
              <LazyPage>
                <MemoriesPage />
              </LazyPage>
            }
          />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to={ROUTES.home} replace />} />
    </Routes>
  )
}
