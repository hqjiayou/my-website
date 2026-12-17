import { ArrowLeft } from 'lucide-react'
import { Suspense, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router-dom'

import { RouteFallback } from '@/components/page'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import { buildAgentConfigNavItems, firstAgentConfigPath } from '../agentConfigNav'
import type { AgentWorkspaceOutletContext } from '../agentWorkspaceLayout'

const subNavClass =
  'admin-focus-ring inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-v5-sm font-medium text-admin-muted transition hover:bg-admin-surface-muted hover:text-admin'

/**
 * 旧 /config/* 深链壳（仍可用）：顶条「回 Build」+ 紧凑横滑分段。
 * Build 上 Models/Tools/Knowledge 优先走同屏 `?cap=` 面板；本壳给书签与旧 `config/*` 深链。
 * Playground 仍由外层 Workspace 常驻。
 */
export function AgentConfigLayout() {
  const { t } = useTranslation('sites')
  const workspace = useOutletContext<AgentWorkspaceOutletContext>()
  const { site } = workspace
  const { agentId } = useParams()
  const location = useLocation()
  const navRef = useRef<HTMLElement>(null)
  const id = site?.id ?? Number(agentId)
  const canPrompt = useHasPermission(PERMISSION_CODES.aiPromptRead)
  const canKnowledge = useHasPermission(PERMISSION_CODES.aiKbList)
  const canModel = useHasPermission(PERMISSION_CODES.aiModelRead)
  const items = buildAgentConfigNavItems(id, { canModel, canPrompt, canKnowledge })

  useEffect(() => {
    const active = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]')
    active?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [location.pathname])

  if (items.length === 0) {
    return <p className="text-v5-base text-admin-muted">{t('aiWorkspace.noPermission')}</p>
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-b border-admin-subtle pb-3">
        <Link
          to={ROUTES.apps.agent(id)}
          className="admin-touch-link admin-focus-ring inline-flex items-center gap-1 rounded-sm text-v5-sm font-medium text-admin-muted hover:text-admin"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          {t('studio.build.capabilities.backToBuild')}
        </Link>
        <span className="text-admin-muted" aria-hidden>
          ·
        </span>
        <nav
          ref={navRef}
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto"
          aria-label={t('workspace.tabs.config')}
        >
          {items.map((item) => (
            <NavLink
              key={item.key}
              to={item.to}
              className={({ isActive }) =>
                cn(subNavClass, 'admin-touch-link', isActive && 'bg-admin-surface-muted font-semibold text-admin')
              }
            >
              <item.icon className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
              {t(item.labelKey)}
            </NavLink>
          ))}
        </nav>
      </div>
      <div className="min-h-0 min-w-0 flex-1">
        <Suspense fallback={<RouteFallback />}>
          <Outlet context={workspace} />
        </Suspense>
      </div>
    </div>
  )
}

/** `/config` 根路径：按权限落到第一个可访问子页，不固定 models。 */
export function RedirectToAgentConfigIndex() {
  const { agentId } = useParams()
  const canPrompt = useHasPermission(PERMISSION_CODES.aiPromptRead)
  const canKnowledge = useHasPermission(PERMISSION_CODES.aiKbList)
  const canModel = useHasPermission(PERMISSION_CODES.aiModelRead)
  if (agentId == null || agentId === '') return null
  const target = firstAgentConfigPath(agentId, { canModel, canPrompt, canKnowledge })
  if (!target) return null
  return <Navigate to={target} replace />
}
