import { useQuery } from '@tanstack/react-query'
import { ChevronDown, LogOut, Menu, Search, Settings2, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import {
  adminDangerButtonMdClass,
  adminDangerGhostButtonMdClass,
  adminFormActionsClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
} from '@/components/admin/controls'
import { FormDialog } from '@/components/admin/formDialog'
import { focusInitialInPanel, registerModalLayer } from '@/components/admin/modalLayer'
import type { FontSize, LandingPage, PageDensity, ThemeMode } from '@/config/preferences'
import { useMenuKeyboard } from '@/hooks/useMenuKeyboard'
import { usePageCrumbValue } from '@/hooks/pageCrumbStore'
import { getUnsavedDirtySnapshot, subscribeUnsavedDirty } from '@/hooks/unsavedDirtyStore'
import { SUPPORTED_LOCALES, type SupportedLocale } from '@/i18n/constants'
import { cn } from '@/lib/cn'
import { useInboxAccess } from '@/pages/inbox/inboxAccess'
import { loadDismissedIds } from '@/pages/inbox/inboxStore'
import { resolveNavTitleKey } from '@/router/navigation'
import { ROUTES } from '@/router/config/routePaths'
import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'
import { useAuthStore } from '@/stores/authStore'
import { useLayoutStore } from '@/stores/layout'
import { resolveMenuTitle } from '@/utils/menu'
import { createMenuLabelResolver } from '@/utils/menuLabel'

import { AgentSwitcher } from './agentSwitcher'
import { openCommandMenu } from './commandMenuEvents'
import { Select } from '@/components/admin/select'

/** 顶栏壳：面包屑/标题、密度、用户操作与外观设置（无全局假搜索）。 */
export function Header() {
  const location = useLocation()
  const { t: tNav } = useTranslation('nav')
  const { t: tLayout } = useTranslation('layout')
  const { toggleSidebar } = useLayoutStore()
  const menus = useAuthStore((state) => state.menus)
  // V6：P0 未處置時意圖觸發框右側紅點（與收件箱/側欄同源查詢，不彈窗不閃爍）
  const inboxAccess = useInboxAccess()
  const inboxQuery = useQuery({
    queryKey: inboxAccess.queryKey,
    queryFn: inboxAccess.queryFn,
    enabled: inboxAccess.canEnter,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
  const hasP0 = (inboxQuery.data?.items ?? []).some(
    (i) => i.severity === 'P0' && !loadDismissedIds().has(i.id),
  )

  // 静态 nav（工作区子页等）优先；其余能从后端菜单派生的标题不再双维护
  const titleKey = resolveNavTitleKey(location.pathname)
  const menuTitle = resolveMenuTitle(menus, location.pathname, createMenuLabelResolver(tNav))
  const pageTitle = titleKey ? tNav(titleKey) : menuTitle ?? tLayout('fallbackPageTitle')
  // 详情页（Agent Studio）登记的对象名：页面标题变成可点的上一级，对象名为末级。
  const crumb = usePageCrumbValue()
  // G3-A：Agent 工作區頂欄放可搜索切換器（取代側欄置頂 + Studio 第二左欄）。
  const studioAgentId = /^\/agent\/(\d+)(?:\/|$)/.exec(location.pathname)?.[1]
  const parentTo = crumb ? location.pathname.split('/').slice(0, 2).join('/') || '/' : null

  return (
    <header
      className="admin-header sticky top-0 z-20 shrink-0 border-b border-v5-border"
      style={{ background: 'var(--header-background)' }}
    >
      <div className="flex h-[var(--admin-header-height)] items-center gap-3 px-4 sm:px-[22px]">
        <button
          type="button"
          onClick={toggleSidebar}
          className="admin-icon-button admin-focus-ring inline-flex max-lg:size-11 lg:hidden"
          aria-label={tLayout('sidebar.title')}
        >
          <Menu className="h-5 w-5" />
        </button>

        {/* 面包屑：工作区 + 当前页标题（列表页也显示，避免顶栏信息空） */}
        <nav
          className="mr-auto flex min-w-0 items-center gap-2.5 text-v5-sm text-admin-muted"
          aria-label={tLayout('header.subtitle')}
        >
          {/* §10：<640 去掉「工作区 /」，只留当前层级 */}
          <span className="shrink-0 max-sm:hidden">{tLayout('header.workspace')}</span>
          <span aria-hidden className="max-sm:hidden">
            /
          </span>
          {crumb && parentTo ? (
            <>
              <Link
                to={parentTo}
                className="admin-focus-ring shrink-0 rounded-v5-xs hover:text-v5-text max-sm:hidden"
                data-testid="header-crumb-parent"
              >
                {pageTitle}
              </Link>
              <span aria-hidden className="max-sm:hidden">
                /
              </span>
              <b className="truncate font-semibold text-admin" data-testid="header-crumb-current">
                {crumb}
              </b>
            </>
          ) : (
            <b className="truncate font-semibold text-admin">{pageTitle}</b>
          )}
        </nav>

        {studioAgentId ? (
          <AgentSwitcher currentAgentId={Number(studioAgentId)} currentName={crumb ?? undefined} />
        ) : null}
        <button
          type="button"
          onClick={openCommandMenu}
          data-testid="command-menu-trigger"
          className="admin-focus-ring hidden h-v5-sm items-center gap-2 rounded-v5-sm border border-v5-border px-2.5 text-v5-sm text-v5-secondary transition-colors duration-[120ms] hover:bg-v5-hover sm:inline-flex"
        >
          <Search className="h-3.5 w-3.5" aria-hidden />
          <span>{tLayout('commandMenu.trigger')}</span>
          <kbd className="rounded-v5-xs border border-v5-border px-1 text-v5-label">⌘K</kbd>
          {hasP0 ? (
            <span className="size-2 rounded-full bg-v5-danger" data-p0-dot aria-hidden />
          ) : null}
        </button>
        <UserMenu />
      </div>
    </header>
  )
}

/**
 * 用户菜单（外观 / 退出登录）+ 外观抽屉 + 退出确认：全局 Header 与 Agent Studio 顶栏共用。
 * - compact：只显示头像，菜单内多一行当前用户（Studio 顶栏只有 44px 高，放不下姓名）。
 * - unsavedDirty：有未保存草稿时，退出确认改用「未保存」文案（继续编辑 / 放弃并离开）。
 *   useUnsavedChangesGuard 对跳转 login 一律放行，退出不会被 blocker 拦下，所以由这里自行把关。
 *   不传时订阅 unsavedDirtyStore（全局 Header 即走这条）；调用方显式传入则以传入值为准（Studio 传 hasUnsaved，同一真相源）。
 * - skinClassName：调用方的皮肤作用域类（Studio 的 studio-skin-v4）。弹层 portal 到 body，盖不到调用方的作用域，
 *   所以给 portal 容器补挂同一个类；外观抽屉也据此在「主色」下提示该选项在 Studio 亮色内不生效。不传则不多包一层 DOM。
 */
export function UserMenu({
  compact = false,
  unsavedDirty: unsavedDirtyProp,
  skinClassName,
}: {
  compact?: boolean
  unsavedDirty?: boolean
  skinClassName?: string
}) {
  const navigate = useNavigate()
  const storeDirty = useSyncExternalStore(subscribeUnsavedDirty, getUnsavedDirtySnapshot, () => false)
  const unsavedDirty = unsavedDirtyProp ?? storeDirty
  const { t: tLayout } = useTranslation('layout')
  const { t: tCommon } = useTranslation('common')
  const user = useAuthStore((state) => state.user)
  const logout = useAuthStore((state) => state.logout)

  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)
  const userMenuRef = useRef<HTMLDivElement>(null)
  const userMenuTriggerRef = useRef<HTMLButtonElement>(null)
  const userMenuPanelRef = useRef<HTMLDivElement>(null)
  const userMenuId = useId()
  const closeUserMenu = useCallback(() => setUserMenuOpen(false), [])
  const onUserMenuKeyDown = useMenuKeyboard({
    open: userMenuOpen,
    onClose: closeUserMenu,
    menuRef: userMenuPanelRef,
    triggerRef: userMenuTriggerRef,
  })

  const displayName = user?.displayName || user?.username || tLayout('header.anonymous')
  const avatarLabel = displayName.trim().slice(0, 1).toUpperCase()

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!userMenuRef.current?.contains(event.target as Node)) {
        setUserMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [])

  async function confirmLogout() {
    setLogoutConfirmOpen(false)
    await logout()
    navigate(ROUTES.login, { replace: true })
  }

  const cancelLabel = unsavedDirty ? tCommon('unsavedChanges.stay') : tLayout('dialog.cancel')

  const overlays = (
    <>
      {logoutConfirmOpen ? (
        <FormDialog
          title={unsavedDirty ? tCommon('unsavedChanges.title') : tLayout('userMenu.logout')}
          closeLabel={cancelLabel}
          onClose={() => setLogoutConfirmOpen(false)}
          size="s"
          danger={unsavedDirty}
        >
          <p className="text-v5-base text-admin">
            {unsavedDirty ? tCommon('unsavedChanges.body') : tLayout('userMenu.logoutConfirm')}
          </p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              onClick={() => setLogoutConfirmOpen(false)}
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              data-testid="account-logout-confirm"
              className={adminPrimaryButtonClass}
              onClick={() => void confirmLogout()}
            >
              {unsavedDirty ? tCommon('unsavedChanges.leave') : tLayout('userMenu.logout')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      <AppearanceDrawer
        open={appearanceOpen}
        onClose={() => setAppearanceOpen(false)}
      />
    </>
  )

  return (
    <>
      <div ref={userMenuRef} className="relative" onKeyDown={onUserMenuKeyDown}>
        <button
          ref={userMenuTriggerRef}
          type="button"
          onClick={() => setUserMenuOpen((open) => !open)}
          aria-haspopup="menu"
          aria-controls={userMenuOpen ? userMenuId : undefined}
          aria-expanded={userMenuOpen}
          aria-label={compact ? displayName : undefined}
          title={compact ? displayName : undefined}
          data-testid="account-menu-trigger"
          // <sm 触控：按钮本体（hover 底、焦点环、顶栏 44 高）不变，用伪元素把可点区纵向扩到 44（横向已 ≥44）。
          className={cn(
            'admin-focus-ring relative inline-flex items-center rounded-md text-v5-base text-admin transition hover:bg-admin-surface-muted',
            'max-sm:before:absolute max-sm:before:inset-x-0 max-sm:before:top-1/2 max-sm:before:h-11 max-sm:before:-translate-y-1/2',
            compact ? 'shrink-0 gap-1 p-0.5' : 'max-w-[12rem] gap-2 px-1.5 py-1',
          )}
        >
          <span className="admin-avatar" aria-hidden>
            {avatarLabel}
          </span>
          {compact ? null : <span className="truncate">{displayName}</span>}
          <ChevronDown className={cn('h-4 w-4 shrink-0 text-admin-muted transition', userMenuOpen && 'rotate-180')} />
        </button>

        {userMenuOpen ? (
          <div
            ref={userMenuPanelRef}
            id={userMenuId}
            role="menu"
            aria-label={displayName}
            data-testid="account-menu"
            // Studio 的 Playground 窄屏叠层是 z-40；compact 菜单要压过它，全局 Header 保持原 z-30。
            className={cn(
              'shadow-admin-pop absolute right-0 mt-2 w-[200px] overflow-hidden rounded-lg border border-admin bg-admin-surface py-1',
              compact ? 'z-50' : 'z-30',
            )}
          >
            {compact ? (
              <p
                role="presentation"
                className="truncate border-b border-admin-subtle px-3 py-2 text-v5-base font-medium text-admin"
                data-testid="account-menu-user"
              >
                {displayName}
              </p>
            ) : null}
            <button
              type="button"
              role="menuitem"
              data-testid="account-menu-appearance"
              onClick={() => {
                setUserMenuOpen(false)
                setAppearanceOpen(true)
              }}
              className="admin-focus-ring flex w-full items-center gap-2 px-3 py-2 text-left text-v5-base text-admin transition hover:bg-admin-surface-muted"
            >
              <Settings2 className="h-4 w-4 text-admin-muted" />
              {tLayout('userMenu.appearance')}
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="account-menu-logout"
              onClick={() => {
                setUserMenuOpen(false)
                setLogoutConfirmOpen(true)
              }}
              className="admin-focus-ring flex w-full items-center gap-2 px-3 py-2 text-left text-v5-base text-admin-danger transition hover:bg-admin-danger-muted"
            >
              <LogOut className="h-4 w-4" />
              {tLayout('userMenu.logout')}
            </button>
          </div>
        ) : null}
      </div>

      {/* 弹层 portal 到 body：Header 是 sticky z-20 的层叠上下文，留在里面会被 z-50 的侧栏压住。 */}
      {createPortal(
        skinClassName ? <div className={cn('contents', skinClassName)}>{overlays}</div> : overlays,
        document.body,
      )}
    </>
  )
}

function AppearanceDrawer({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation('layout')
  const preferences = useAdminPreferencesStore((state) => state.preferences)
  const setPreferences = useAdminPreferencesStore((state) => state.setPreferences)
  const {
    setThemeMode,
    setFontSize,
    setPageDensity,
    setSidebarCollapsed,
    setLocale,
    resetPreferences,
  } = useAdminPreferencesStore()
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const titleId = useId()
  const panelRef = useRef<HTMLElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const previouslyFocused = useRef<HTMLElement | null>(null)
  // Header 自身订阅了偏好 store，抽屉内改密度/折叠会触发其重渲染并换掉 onClose 引用；
  // 用 ref 持有最新回调，避免弹层因回调换引用而反复注销/重登记（重登记会重置焦点）。
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  // 接入统一弹层栈：Esc 关闭、滚动锁、Tab 约束与关闭后焦点还原（与 FormDialog 同范式）。
  useEffect(() => {
    if (!open) return
    previouslyFocused.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    const release = registerModalLayer({
      panel,
      onEscape: () => onCloseRef.current(),
    })
    const focusTimer = window.setTimeout(() => {
      if (panel) focusInitialInPanel(panel, titleRef.current)
    }, 0)
    return () => {
      window.clearTimeout(focusTimer)
      release()
      previouslyFocused.current?.focus?.()
    }
  }, [open])

  if (!open) return null

  const themeModes: ThemeMode[] = ['light', 'dark', 'system']
  const fontSizes: FontSize[] = ['small', 'medium', 'large']
  const densities: PageDensity[] = ['comfortable', 'default', 'compact']

  function handleClearLocal() {
    setClearConfirmOpen(true)
  }

  function confirmClearLocal() {
    resetPreferences()
    setClearConfirmOpen(false)
  }

  return (
    <>
      <button
        type="button"
        className="admin-overlay fixed inset-0 z-40"
        aria-label={t('preferences.close')}
        tabIndex={-1}
        onClick={onClose}
      />
      <aside
        ref={panelRef}
        className="shadow-admin-overlay fixed inset-y-0 right-0 z-50 flex w-full max-w-[560px] flex-col border-l border-admin bg-admin-surface outline-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="flex items-center justify-between border-b border-admin px-5 py-4">
          <div>
            <h2 id={titleId} ref={titleRef} tabIndex={-1} className="text-v5-title font-semibold text-admin outline-none">
              {t('preferences.title')}
            </h2>
            <p className="mt-0.5 text-v5-base text-admin-muted">{t('preferences.description')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="admin-icon-button admin-focus-ring inline-flex"
            aria-label={t('preferences.close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <PreferenceOptionGroup
            label={t('preferences.themeMode.label')}
            value={preferences.themeMode}
            options={themeModes}
            onChange={setThemeMode}
            formatLabel={(mode) => t(`preferences.themeMode.${mode}`)}
          />

          <PreferenceOptionGroup
            label={t('preferences.fontSize.label')}
            value={preferences.fontSize}
            options={fontSizes}
            onChange={setFontSize}
            formatLabel={(size) => t(`preferences.fontSize.${size}`)}
          />

          <PreferenceOptionGroup
            label={t('preferences.pageDensity.label')}
            value={preferences.pageDensity}
            options={densities}
            onChange={setPageDensity}
            formatLabel={(density) => t(`preferences.pageDensity.${density}`)}
          />

          <div className="space-y-2">
            <p className="text-v5-base font-medium text-admin">{t('preferences.sidebar.label')}</p>
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-admin bg-admin-surface-muted px-3 py-2.5">
              <span className="text-v5-base text-admin-muted">{t('preferences.sidebar.collapsed')}</span>
              <input
                type="checkbox"
                className="admin-v4-checkbox"
                checked={preferences.sidebarCollapsed}
                onChange={(event) => setSidebarCollapsed(event.target.checked)}
              />
            </label>
          </div>

          <PreferenceOptionGroup
            label={t('preferences.landing.label')}
            value={preferences.landing}
            options={['inbox', 'agents'] as LandingPage[]}
            onChange={(landing) => setPreferences({ landing })}
            formatLabel={(landing) => t(`preferences.landing.${landing}`)}
          />

          <div className="space-y-2">
            <p className="text-v5-base font-medium text-admin">{t('language.label')}</p>
            <Select
              className="admin-field-chrome w-full rounded-lg border border-admin bg-admin-surface px-3 py-2 text-v5-base text-admin outline-none"
              value={preferences.locale}
              onChange={(event) => setLocale(event.target.value as SupportedLocale)}
            >
              {SUPPORTED_LOCALES.map((locale) => (
                <option key={locale} value={locale}>
                  {t(`language.${locale}`)}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="border-t border-admin px-5 py-4">
          <button
            type="button"
            onClick={handleClearLocal}
            className={cn(adminDangerGhostButtonMdClass, 'w-full')}
          >
            {t('preferences.clearLocal')}
          </button>
          <p className="mt-2 text-v5-sm text-admin-muted">{t('preferences.clearHint')}</p>
        </div>
      </aside>

      {clearConfirmOpen ? (
        <FormDialog
          title={t('preferences.clearLocal')}
          closeLabel={t('dialog.cancel')}
          onClose={() => setClearConfirmOpen(false)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">{t('preferences.clearConfirm')}</p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              onClick={() => setClearConfirmOpen(false)}
            >
              {t('dialog.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              onClick={confirmClearLocal}
            >
              {t('preferences.clearLocal')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </>
  )
}

function PreferenceOptionGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  formatLabel,
  hint,
}: {
  label: string
  value: T
  options: readonly T[]
  onChange: (value: T) => void
  formatLabel: (value: T) => string
  hint?: string
}) {
  return (
    <div className="space-y-2">
      <p className="text-v5-base font-medium text-admin">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => onChange(option)}
            className={cn(
              'rounded-lg border px-3 py-1.5 text-v5-base font-medium transition admin-control',
              value === option
                ? 'border-transparent bg-admin-primary text-admin-on-primary'
                : 'border-admin bg-admin-surface-muted text-admin-muted hover:text-admin',
            )}
          >
            {formatLabel(option)}
          </button>
        ))}
      </div>
      {hint ? (
        <p className="text-v5-sm text-admin-muted" data-testid="appearance-primary-studio-note">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
