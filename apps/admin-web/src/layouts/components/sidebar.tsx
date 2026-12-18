import { useQuery } from '@tanstack/react-query'
import { Bot, ChevronDown, Inbox, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation } from 'react-router-dom'

import { focusInitialInPanel, registerModalLayer } from '@/components/admin/modalLayer'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'
import { useAuthStore } from '@/stores/authStore'
import { useLayoutStore } from '@/stores/layout'
import {
  buildSidebarEntries,
  sidebarGroupHasActiveChild,
  type SidebarGroup,
  type SidebarLink,
} from '@/utils/menu'
import { createMenuLabelResolver } from '@/utils/menuLabel'
import { AgentPulse, AgentSpine } from '@/components/ai/agentIdentity'
import { buildSelfReport } from '@/lib/selfReport'
import { useInboxAccess } from '@/pages/inbox/inboxAccess'
import { badgeCount } from '@/pages/inbox/inboxSources'
import { loadDismissedIds } from '@/pages/inbox/inboxStore'

/** ≥lg 才应用桌面折叠宽；移动端抽屉始终展开宽（220），避免继承 64px 图标栏。 */
function useDesktopSidebar() {
  const [desktop, setDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true,
  )
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const sync = () => setDesktop(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  return desktop
}

/** 左侧导航壳（含移动端遮罩）。菜单数据与展示名均来自 auth/me（与菜单管理同源）。 */
export function Sidebar({ forceCompact = false }: { forceCompact?: boolean } = {}) {
  const location = useLocation()
  const { t: tLayout } = useTranslation('layout')
  const { isSidebarOpen, closeSidebar } = useLayoutStore()
  const sidebarCollapsed = useAdminPreferencesStore((state) => state.preferences.sidebarCollapsed)
  const setSidebarCollapsed = useAdminPreferencesStore((state) => state.setSidebarCollapsed)
  const menus = useAuthStore((state) => state.menus)
  const { t: tNav } = useTranslation('nav')
  const { t: tInbox } = useTranslation('inbox')
  // V6 值班台：徽标与收件箱同源查询（60s 轮询）；加载失败隐藏徽标，不显示假 0。
  // #299 批三 C：無 agent:list 不顯示固定區、不輪詢。
  const inboxAccess = useInboxAccess()
  const inboxQuery = useQuery({
    queryKey: inboxAccess.queryKey,
    queryFn: inboxAccess.queryFn,
    enabled: inboxAccess.canEnter,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
  const inboxBadge = inboxQuery.data
    ? badgeCount(inboxQuery.data.items.filter((i) => !loadDismissedIds().has(i.id)))
    : 0
  const sidebarEntries = useMemo(
    () => buildSidebarEntries(menus, createMenuLabelResolver(tNav)),
    [menus, tNav],
  )
  const desktop = useDesktopSidebar()
  // V5：Agent Studio 路径与平台页共用同一侧栏，Studio 内固定为 52 图标栏（Studio 自己的 Agent 列表在其左栏）
  const compact = (sidebarCollapsed || forceCompact) && desktop
  const asideRef = useRef<HTMLElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)

  const [manualGroupOpen, setManualGroupOpen] = useState<Record<string, boolean>>({})
  const [linkTooltip, setLinkTooltip] = useState<{ label: string; top: number; left: number } | null>(null)

  function isGroupExpanded(group: SidebarGroup) {
    if (compact) return false
    if (sidebarGroupHasActiveChild(group, location.pathname)) return true
    return manualGroupOpen[group.id] === true
  }

  useEffect(() => {
    closeSidebar()
  }, [location.pathname, closeSidebar])

  useEffect(() => {
    if (desktop || !isSidebarOpen) return
    previouslyFocused.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = asideRef.current
    const release = registerModalLayer({
      panel,
      onEscape: closeSidebar,
    })
    const focusTimer = window.setTimeout(() => {
      if (panel) focusInitialInPanel(panel, closeButtonRef.current)
    }, 0)
    return () => {
      window.clearTimeout(focusTimer)
      release()
      previouslyFocused.current?.focus?.()
    }
  }, [closeSidebar, desktop, isSidebarOpen])

  function toggleGroup(group: SidebarGroup) {
    if (compact) return
    if (sidebarGroupHasActiveChild(group, location.pathname)) return
    setManualGroupOpen((prev) => {
      const expandedNow = prev[group.id] === true
      return { ...prev, [group.id]: !expandedNow }
    })
  }

  function renderLeafLink(item: SidebarLink, compactMode = false) {
    const label = item.label
    const showTooltip = (event: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>) => {
      const rect = event.currentTarget.getBoundingClientRect()
      setLinkTooltip({ label, left: rect.right + 8, top: rect.top + rect.height / 2 })
    }
    const hideTooltip = () => setLinkTooltip(null)
    return (
      <NavLink
        key={item.path}
        to={item.path}
        end
        aria-label={compactMode ? label : undefined}
        onMouseEnter={compactMode ? showTooltip : undefined}
        onMouseLeave={compactMode ? hideTooltip : undefined}
        onFocus={compactMode ? showTooltip : undefined}
        onBlur={compactMode ? hideTooltip : undefined}
        className={cn(
          'admin-nav-item admin-focus-ring flex h-[var(--admin-nav-item-height)] items-center px-[9px] text-v5-base',
          compactMode ? 'justify-center px-0' : 'gap-2.5',
        )}
      >
        <item.icon className="h-4 w-4 shrink-0 opacity-80" strokeWidth={2} aria-hidden />
        {!compactMode ? <span className="truncate">{label}</span> : null}
      </NavLink>
    )
  }

  function renderGroup(group: SidebarGroup) {
    if (compact) {
      return (
        <div key={group.id} className="flex flex-col gap-1">
          {group.children.map((child) => renderLeafLink(child, true))}
        </div>
      )
    }

    const expanded = isGroupExpanded(group)
    const activeChild = sidebarGroupHasActiveChild(group, location.pathname)

    return (
      <div key={group.id} className="grid gap-1 pt-2 first:pt-0">
        <button
          type="button"
          onClick={() => toggleGroup(group)}
          className={cn(
            'admin-nav-group-title admin-focus-ring flex h-7 w-full items-center justify-between px-[9px] text-left',
            activeChild && 'cursor-default',
          )}
          aria-expanded={expanded}
        >
          <span className="truncate">{group.label}</span>
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 shrink-0 opacity-60 transition-transform duration-200',
              expanded ? 'rotate-0' : '-rotate-90',
              activeChild && 'opacity-30',
            )}
            strokeWidth={2}
          />
        </button>
        {expanded ? (
          <div className="grid gap-1">{group.children.map((child) => renderLeafLink(child))}</div>
        ) : null}
      </div>
    )
  }

  return (
    <>
      <div
        aria-hidden
        className={cn(
          'admin-overlay fixed inset-0 z-40 transition-opacity lg:hidden',
          isSidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={closeSidebar}
      />
      <aside
        ref={asideRef}
        id="admin-sidebar"
        tabIndex={-1}
        role={desktop ? 'navigation' : isSidebarOpen ? 'dialog' : 'navigation'}
        aria-modal={desktop || !isSidebarOpen ? undefined : true}
        aria-label={tLayout('sidebar.title')}
        className={cn(
          // V5：展开 220／折叠 52；窄屏抽屉仍 220（token：--admin-sidebar-*）
          // lg：顶/底与工作面 margin 对齐，品牌行与 Header 同一水平带（避免 8px 错位）
          'fixed inset-y-0 left-0 z-50 flex w-[var(--admin-sidebar-width)] flex-col border-r border-v5-border bg-admin-sidebar outline-none transition-all duration-200 ease-v5 lg:top-[var(--admin-workspace-margin)] lg:bottom-[var(--admin-workspace-margin)] lg:translate-x-0',
          compact && 'lg:w-[var(--admin-sidebar-collapsed-width)]',
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div
          className={cn(
            'relative flex h-[var(--admin-header-height)] shrink-0 items-center gap-2.5 px-3 max-lg:pr-12',
            compact && 'lg:justify-center lg:px-2',
          )}
        >
          {/* 折叠态只留展开钮，避免 64 宽下 AC 与箭头叠在一起 */}
          {compact && forceCompact ? (
            <Link
              to={ROUTES.apps.sites}
              className="admin-focus-ring inline-flex rounded-v5-xs"
              aria-label={tLayout('sidebar.title')}
              title={tLayout('sidebar.title')}
            >
              <span className="admin-brand-mark" aria-hidden>
                <Bot className="h-3.5 w-3.5" />
              </span>
            </Link>
          ) : compact ? (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              className="admin-icon-button admin-focus-ring inline-flex"
              aria-label={tLayout('preferences.sidebar.expandAction')}
            >
              <PanelLeftOpen className="h-4 w-4" strokeWidth={2} />
            </button>
          ) : (
            <>
              {/* V5：与 Studio 顶栏同一个品牌标（墨色方块 + Bot），全站只有一个产品名 Agent Studio */}
              <span className="admin-brand-mark shrink-0" title={tLayout('sidebar.title')} aria-hidden>
                <Bot className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-v5-base font-semibold leading-tight tracking-tight text-admin">
                  {tLayout('sidebar.title')}
                </p>
              </div>
              {desktop ? (
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(true)}
                  className="admin-icon-button admin-focus-ring hidden shrink-0 lg:inline-flex"
                  aria-label={tLayout('preferences.sidebar.collapseAction')}
                >
                  <PanelLeftClose className="h-4 w-4" strokeWidth={2} />
                </button>
              ) : null}
            </>
          )}
          <button
            ref={closeButtonRef}
            type="button"
            onClick={closeSidebar}
            className="admin-icon-button admin-focus-ring absolute top-3 right-2 inline-flex lg:hidden"
            aria-label={tLayout('preferences.close')}
          >
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>

        <nav className={cn('flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto py-2', compact ? 'px-2' : 'px-3')}>
          {/* V6 值班台固定区（非 RBAC 菜单树）：需要你 + 待处置徽标（P0+P1） */}
          {inboxAccess.canEnter ? (
          <NavLink
            to={ROUTES.inbox}
            end
            aria-label={compact ? tInbox('title') : undefined}
            className={cn(
              'admin-nav-item admin-focus-ring relative flex h-[var(--admin-nav-item-height)] items-center px-[9px] text-v5-base',
              compact ? 'justify-center px-0' : 'gap-2.5',
            )}
          >
            <Inbox className="h-4 w-4 shrink-0 opacity-80" strokeWidth={2} aria-hidden />
            {!compact ? <span className="truncate">{tInbox('title')}</span> : null}
            {inboxBadge > 0 ? (
              <span
                data-inbox-badge
                className={cn(
                  'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-v5-danger px-1 text-v5-label font-medium text-white',
                  compact ? 'absolute top-0.5 right-0.5' : 'ml-auto',
                )}
              >
                {inboxBadge}
              </span>
            ) : null}
          </NavLink>
          ) : null}
          {/* V6 狀態感知導航：Agent 置頂區（阻塞優先，書脊+脈搏+自述截斷行） */}
          {inboxAccess.canEnter && !compact && inboxQuery.data && inboxQuery.data.facts.length > 0 ? (
            <div className="mb-1 grid gap-0.5" data-sidebar-agents>
              {[...inboxQuery.data.facts]
                .sort((a, b) => {
                  const rank = (f: typeof a) =>
                    f.status === 'DISABLED'
                      ? 4
                      : f.failedTurns24h > 0
                        ? 0
                        : f.pendingLessons > 0
                          ? 1
                          : f.conversations24h > 0
                            ? 2
                            : 3
                  return rank(a) - rank(b)
                })
                .slice(0, 8)
                .map((facts) => {
                  const report = buildSelfReport(facts)
                  // 无实时运行证据不呼吸（#298 UoW-4）。
                  const pulse =
                    report.tone === 'blocked'
                      ? 'blocked'
                      : report.tone === 'attention'
                        ? 'awaiting'
                        : 'idle'
                  return (
                    <NavLink
                      key={facts.agentId}
                      to={ROUTES.apps.agent(facts.agentId)}
                      className="admin-nav-item admin-focus-ring flex items-stretch gap-2 rounded-v5-sm px-[9px] py-1.5"
                      data-sidebar-agent={facts.agentId}
                    >
                      <AgentSpine
                        agentId={facts.agentId}
                        state={report.tone === 'blocked' ? 'blocked' : report.tone === 'disabled' ? 'disabled' : report.key === 'report.unpublished' ? 'draft' : 'live'}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <AgentPulse agentId={facts.agentId} state={pulse} />
                          <span className="truncate text-v5-base text-v5-text">{facts.agentName}</span>
                        </span>
                        <span className="block truncate text-v5-sm text-v5-tertiary">
                          {tInbox(report.key, report.params)}
                        </span>
                      </span>
                    </NavLink>
                  )
                })}
            </div>
          ) : null}
          {sidebarEntries.length === 0 ? (
            <p className={cn('text-v5-base text-admin-muted', compact ? 'text-center' : 'px-3')}>
              {compact ? '—' : tLayout('sidebar.emptyMenus')}
            </p>
          ) : (
            sidebarEntries.map((entry) =>
              entry.type === 'group' ? (
                renderGroup(entry)
              ) : (
                <div key={entry.path} className="grid gap-1">
                  {renderLeafLink(entry, compact)}
                </div>
              ),
            )
          )}
        </nav>
      </aside>
      {compact && linkTooltip ? (
        <div
          aria-hidden
          className="shadow-admin-pop pointer-events-none fixed z-50 -translate-y-1/2 whitespace-nowrap rounded-md border border-admin bg-admin-surface px-2.5 py-1.5 text-v5-sm font-medium text-admin"
          style={{ top: linkTooltip.top, left: linkTooltip.left }}
        >
          {linkTooltip.label}
        </div>
      ) : null}
    </>
  )
}
