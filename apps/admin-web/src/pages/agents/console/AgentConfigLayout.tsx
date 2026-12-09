import { Suspense, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router-dom'

import { RouteFallback } from '@/components/page'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import { buildAgentConfigNavItems, firstAgentConfigPath } from '../agentConfigNav'
import type { AgentWorkspaceOutletContext } from '../agentWorkspaceLayout'

const subNavClass =
  'admin-nav-item admin-focus-ring flex w-full items-center gap-2.5 px-[9px] py-[7px] text-left text-[13px] text-admin-muted'

/**
 * 配置区壳：190px 子导航 + 连续内容面（V3 split），弱分隔无卡片套卡片。
 */
export function AgentConfigLayout() {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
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
    return <p className="text-sm text-admin-muted">{t('aiWorkspace.noPermission')}</p>
  }

  return (
    <div className="@container/agent-config flex min-h-0 flex-1 flex-col">
      <div className="grid min-h-0 flex-1 items-stretch gap-0 @[56rem]:grid-cols-[190px_minmax(0,1fr)]">
        <aside className="border-b border-admin-subtle @[56rem]:border-r @[56rem]:border-b-0">
          <nav
            ref={navRef}
            className="flex gap-1 overflow-x-auto px-2.5 py-4 @[56rem]:flex-col @[56rem]:overflow-visible"
            aria-label={t('workspace.tabs.config')}
          >
            {items.map((item) => (
              <NavLink
                key={item.key}
                to={item.to}
                className={({ isActive }) =>
                  cn(subNavClass, 'shrink-0 whitespace-nowrap @[56rem]:w-full', isActive && 'text-admin')
                }
              >
                <item.icon className="h-4 w-4 shrink-0 opacity-80" aria-hidden />
                {t(item.labelKey)}
              </NavLink>
            ))}
          </nav>
        </aside>
        <div className="flex min-h-0 min-w-0 flex-col overflow-auto">
          <Suspense fallback={<RouteFallback />}>
            <Outlet context={{ site } satisfies AgentWorkspaceOutletContext} />
          </Suspense>
        </div>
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
