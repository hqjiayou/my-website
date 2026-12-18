import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  PanelLeft,
  PanelRight,
} from 'lucide-react'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, Outlet, useLocation, useParams } from 'react-router-dom'
import { toast } from 'sonner'

import { agentApi, aiApi, type Site } from '@/api'
import { listAllSitesForAggregation } from '@/api/operation/aggregateSites'
import { StatusTag } from '@/components/admin'
import { registerModalLayer } from '@/components/admin/modalLayer'
import { adminSecondaryButtonSmClass } from '@/components/admin/controls'
import { RouteFallback } from '@/components/page'
import { usePageCrumb } from '@/hooks/pageCrumbStore'
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard'
import { v5GhostButtonClass } from '@/components/admin/v5Controls'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useHasPermission } from '@/router/permission'
import type { AgentListItem } from '@/types/site'
import { PERMISSION_CODES } from '@/types/rbac'
import { isApiError } from '@/utils/http/apiError'
import { queryKeys } from '@/utils/http/queryKeys'

import { AgentAiPreviewChat, type PlaygroundViewKick } from './agentAiPreviewChat'
import { ProbeBench } from './probeBench'
import { readStaleLiveRevision, toExpectedLiveRevisionNo } from './revisionConflict'

export interface AgentWorkspaceOutletContext {
  site: Site
  /** Runs → 打开试跑（可切到本轮执行摘要；非历史完整 Trace）。 */
  openPlayground: (view?: 'chat' | 'trace') => void
}

function formatUpdatedAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** 列表缺当前站时补一条展示用项，保证左栏总能看到当前智能体。 */
function ensureCurrentAgent(list: AgentListItem[], site: Site): AgentListItem[] {
  if (list.some((item) => item.id === site.id)) return list
  return [
    {
      id: site.id,
      agentCode: site.agentCode,
      agentName: site.agentName,
      agentType: site.agentType,
      status: site.status,
      defaultDomain: site.defaultDomain,
      version: site.version,
      createdAt: site.createdAt,
      updatedAt: site.updatedAt,
      agentKind: site.agentKind,
      subscriptionCount: 0,
      chainKeyCount: 0,
      chainCliCount: 0,
      promptTemplateId: site.promptTemplateId,
      promptTemplateName: null,
      promptConfigured: false,
      defaultSkillCount: 0,
    },
    ...list,
  ]
}

type WorkspaceTabKey = 'build' | 'runs' | 'versions' | 'settings'

/** config/* 与旧入口（overview/debug 的 redirect 落点）都算 Build；设置类旧路径归 Settings。 */
function resolveActiveTab(pathname: string): WorkspaceTabKey {
  if (/\/agent\/[^/]+\/agent\/runs(?:\/|$)/.test(pathname)) return 'runs'
  if (/\/agent\/[^/]+\/agent\/versions(?:\/|$)/.test(pathname)) return 'versions'
  if (/\/agent\/[^/]+\/agent\/settings(?:\/|$)/.test(pathname)) return 'settings'
  if (/\/agent\/[^/]+\/(?:basic|access|theme|contents|files)(?:\/|$)/.test(pathname)) return 'settings'
  return 'build'
}

/** Studio 亮色 v4 皮肤作用域（token 定义见 theme.css）。不导出：本文件导出非组件会触发 only-export-components。 */
const STUDIO_SKIN_CLASS = 'studio-skin-v4'
/**
 * <sm 触控（FE-4a）：按钮本体（顶栏 44 高被用例钉死）不变，用伪元素把可点区纵向扩到 44。
 * 与 UserMenu 头像触发钮同一手法；横向已 ≥ 44（含图标按钮的 padding）或由文字撑开。
 */
const STUDIO_TOUCH_TARGET_CLASS =
  'relative max-sm:before:absolute max-sm:before:top-1/2 max-sm:before:h-11 max-sm:before:-translate-y-1/2'
/** 文字按钮（Publish）宽度已 ≥ 44，横向不扩；图标按钮（Playground，<sm 仅 36 宽）两侧各扩 4px 到 44，不越过 8px 间距。 */
const STUDIO_TOUCH_TARGET_X_CLASS = 'max-sm:before:inset-x-0'
const STUDIO_TOUCH_TARGET_ICON_X_CLASS = 'max-sm:before:-inset-x-1'

/** Studio 左栏专用：贴 prototype .nav / .agent-item 密度，不走全局侧栏 admin-nav-item 的 density min-height。 */
const railItemClass =
  'admin-focus-ring flex w-full items-center gap-2 rounded-md px-2 py-[7px] text-left text-v5-base font-medium text-admin-muted transition-colors hover:bg-sidebar-accent/55'

function RailLabel({ children }: { children: string }) {
  return (
    <p className="px-2 pb-2 text-v5-label font-semibold uppercase tracking-[0.06em] text-admin-muted">{children}</p>
  )
}

export function AgentWorkspaceLayout() {
  const { t } = useTranslation('sites')
  const location = useLocation()
  const queryClient = useQueryClient()
  const { when: hasUnsaved, dialog: unsavedDialog } = useUnsavedChangesGuard()
  const { agentId } = useParams()
  const parsedId = Number(agentId)
  // 宽屏默认展开右栏 Playground；窄屏为叠层，默认收起，由顶栏按钮打开。
  const [playgroundOpen, setPlaygroundOpen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches,
  )
  const [playgroundViewKick, setPlaygroundViewKick] = useState<PlaygroundViewKick | null>(null)
  // V6 探針台：右欄頁籤（探針/試聊），默認探針；試聊常駐掛載只隱藏，不丟線程
  const [railTab, setRailTab] = useState<'probe' | 'chat'>('probe')
  const openPlayground = useCallback((view: 'chat' | 'trace' = 'chat') => {
    setPlaygroundOpen(true)
    setRailTab('chat')
    setPlaygroundViewKick({ view, nonce: Date.now() })
  }, [])
  const onPlaygroundViewKickConsumed = useCallback(() => setPlaygroundViewKick(null), [])
  const canList = useHasPermission(PERMISSION_CODES.agentList)
  const canUpdate = useHasPermission(PERMISSION_CODES.agentUpdate)
  const canPrompt = useHasPermission(PERMISSION_CODES.aiPromptRead)
  const canKnowledge = useHasPermission(PERMISSION_CODES.aiKbList)
  const canConversations = useHasPermission(PERMISSION_CODES.aiConversationList)
  const canModel = useHasPermission(PERMISSION_CODES.aiModelRead)
  const canAi = canPrompt || canKnowledge || canConversations

  const publishMutation = useMutation({
    // 带上当前看到的 live 修订号作前置条件（BE-3b）：别处已发布 / 切换时服务端返回 409 + 当前值，而不是悄悄覆盖。
    mutationFn: () =>
      aiApi.publishAgentRevision(parsedId, {
        expectedLiveRevisionNo: toExpectedLiveRevisionNo(
          workingCopyQuery.data?.liveRevisionNo,
          workingCopyQuery.isSuccess,
        ),
      }),
    meta: { skipGlobalErrorToast: true },
    onSuccess: (detail) => {
      toast.success(t('studio.publish.success', { revisionNo: detail.revisionNo }))
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.publishedRevisions(parsedId) })
      // Publish 改变 live：工作副本相对 live 的判定随之失效。
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.workingCopySnapshot(parsedId) })
    },
    onError: (error: unknown) => {
      const currentLive = readStaleLiveRevision(error)
      if (currentLive !== null) {
        // 线上版本已被别处改动：刷新修订列表与工作副本判定，让用户看清现状后再决定是否发布。
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.publishedRevisions(parsedId) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.workingCopySnapshot(parsedId) })
        toast.error(
          currentLive === 0
            ? t('studio.publish.liveChangedNone')
            : t('studio.publish.liveChanged', { revisionNo: currentLive }),
        )
        return
      }
      if (isApiError(error) && error.status === 409) {
        toast.message(t('studio.publish.noChange'))
        return
      }
      toast.error(error instanceof Error ? error.message : t('studio.publish.failed'))
    },
  })

  // 只用来给 Publish 按钮加「与 live 一致」提示；取不到就不提示，不影响 Publish 行为。
  const workingCopyQuery = useQuery({
    queryKey: queryKeys.sites.ai.workingCopySnapshot(parsedId),
    queryFn: () => aiApi.getWorkingCopySnapshot(parsedId),
    enabled: canList && Number.isFinite(parsedId),
  })

  const { data: site, isPending, isError, error } = useQuery({
    queryKey: queryKeys.sites.detail(parsedId),
    queryFn: () => agentApi.getSite(parsedId),
    enabled: Number.isFinite(parsedId),
  })
  const agentsQuery = useQuery({
    queryKey: queryKeys.sites.list({ scope: 'aggregation' }),
    queryFn: () => listAllSitesForAggregation(),
    enabled: canList,
  })
  const agents = useMemo(
    () => (site ? ensureCurrentAgent(agentsQuery.data ?? [], site) : (agentsQuery.data ?? [])),
    [agentsQuery.data, site],
  )
  const activeTab = resolveActiveTab(location.pathname)
  usePageCrumb(site?.agentName)

  // <xl 没有常驻 Agent 面板：标题带「切换智能体」打开左侧抽屉；路由变化即关闭，Esc 经弹层栈关闭。
  const [agentListOpen, setAgentListOpen] = useState(false)
  const [agentListPath, setAgentListPath] = useState(location.pathname)
  if (agentListPath !== location.pathname) {
    setAgentListPath(location.pathname)
    if (agentListOpen) setAgentListOpen(false)
  }
  const agentPanelRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!agentListOpen) return
    return registerModalLayer({ panel: agentPanelRef.current, onEscape: () => setAgentListOpen(false) })
  }, [agentListOpen])

  const tabs = useMemo(() => {
    if (!site) return []
    const buildVisible = canAi || canModel
    const items: Array<{ key: WorkspaceTabKey; to: string; end?: boolean; visible: boolean }> = [
      { key: 'build', to: ROUTES.apps.agent(site.id), end: true, visible: buildVisible },
      { key: 'runs', to: ROUTES.apps.agentRuns(site.id), visible: canConversations },
      { key: 'versions', to: ROUTES.apps.agentVersions(site.id), visible: buildVisible },
      { key: 'settings', to: ROUTES.apps.agentSettings(site.id), visible: true },
    ]
    return items.filter((item) => item.visible)
  }, [canAi, canConversations, canModel, site])

  if (!Number.isFinite(parsedId) || isError || (!isPending && !site)) {
    return (
      <p className="p-6 text-v5-base text-danger-emphasis">
        {error instanceof Error ? error.message : t('workspace.notFound.title')}
      </p>
    )
  }

  if (isPending || !site) {
    return <p className="p-6 text-v5-base text-admin-muted">{t('workspace.loading')}</p>
  }

  const showPlayground = canPrompt && playgroundOpen
  const publishDisabled = !canUpdate || hasUnsaved || publishMutation.isPending || !Number.isFinite(parsedId)
  const publishTitle = !canUpdate
    ? t('studio.publish.noPermissionTitle')
    : hasUnsaved
      ? t('studio.publish.dirtyTitle')
      : publishMutation.isPending
        ? t('studio.publish.publishing')
        : t('studio.publish.label')
  // 与后端 409 同口径；仅作 title 提示，不禁用（口径割裂时以后端为准）。
  const publishUnchanged = workingCopyQuery.data?.unpublishedChanges === false
  const publishTooltip = !publishDisabled && publishUnchanged ? t('studio.publish.unchangedTitle') : publishTitle

  return (
    <>
      <div className={cn('admin-page-fill h-full bg-admin-workspace', STUDIO_SKIN_CLASS)}>

        <div
          className={cn(
            'grid min-h-0 flex-1 grid-cols-1 xl:grid-cols-[12.5rem_minmax(0,1fr)]',
            // 试跑列 23rem（368），避免更窄时 composer 过挤。
            showPlayground && 'xl:grid-cols-[12.5rem_minmax(0,1fr)_23rem]',
          )}
        >
          {/* 页内 Agent 面板：只放 Agent 切换（平台导航由全局侧栏负责；离开经 Link，由未保存守卫拦截）。≥xl 显示，宽 200。 */}
          {agentListOpen ? (
            <button
              type="button"
              aria-hidden
              tabIndex={-1}
              className="admin-overlay fixed inset-0 z-40 xl:hidden"
              onClick={() => setAgentListOpen(false)}
            />
          ) : null}
          <aside
            ref={agentPanelRef}
            data-testid="studio-agent-panel"
            className={cn(
              'min-h-0 flex-col overflow-hidden border-r border-v5-border xl:static xl:z-auto xl:flex xl:w-auto xl:shadow-none',
              agentListOpen
                ? 'fixed top-0 bottom-0 left-0 z-50 flex w-[min(17.5rem,85vw)] bg-v5-bg shadow-v5-pop'
                : 'hidden',
            )}
          >
            <nav
              aria-label={t('studio.rail.agentList')}
              data-testid="studio-rail-agents"
              className="admin-pane-scroll px-2.5 pt-2 pb-4"
            >
              <RailLabel>{t('studio.rail.agents')}</RailLabel>
              {agentsQuery.isError ? (
                <p role="alert" className="px-2 text-v5-sm text-danger-emphasis">
                  {t('studio.rail.loadFailed')}
                </p>
              ) : null}
              <div className="flex flex-col gap-0.5">
                {agents.map((item) => {
                  const current = item.id === site.id
                  return (
                    <Link
                      key={item.id}
                      to={ROUTES.apps.agent(item.id)}
                      aria-current={current ? 'page' : undefined}
                      title={`${item.agentName} · ${item.agentCode}`}
                      className={cn(
                        railItemClass,
                        // 选中：中性底 + 字重，贴 prototype .agent-item.on（dot 仍表状态）
                        current && 'admin-active-inset font-semibold text-admin',
                      )}
                    >
                      <span
                        className={cn(
                          'h-[7px] w-[7px] shrink-0 rounded-full',
                          item.status === 'ACTIVE' ? 'bg-success' : 'bg-admin-muted opacity-50',
                        )}
                        aria-hidden
                      />
                      <span className="min-w-0 truncate">{item.agentName}</span>
                    </Link>
                  )
                })}
              </div>
            </nav>
          </aside>

          {/* 中栏：Agent 标题 + Build | Runs | Versions | Settings */}
          <section className="flex min-h-0 min-w-0 flex-col bg-admin-workspace">
            <div className="shrink-0 border-b border-admin-subtle px-4 pt-2">
              {/* 标题信息带：名称 · 状态 · live 版本 · 草稿态为一组（左），code / 更新时间为元信息（≥sm 靠右）。 */}
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pb-2">
                {canList ? (
                  <button
                    type="button"
                    data-testid="studio-agent-switcher"
                    aria-label={t('studio.rail.switchAgent')}
                    title={t('studio.rail.switchAgent')}
                    aria-expanded={agentListOpen}
                    className={cn(v5GhostButtonClass, 'size-[var(--admin-control-height)] px-0 max-sm:size-11 xl:hidden')}
                    onClick={() => setAgentListOpen(true)}
                  >
                    <PanelLeft className="size-4" aria-hidden />
                  </button>
                ) : null}
                <h1 className="min-w-0 max-w-full truncate text-v5-section font-semibold leading-6 tracking-[-0.2px] text-admin">
                  {site.agentName}
                </h1>
                <StatusTag status={site.status} label={t(`status.${site.status}`, { defaultValue: site.status })} />
                {/* live 指针取自工作副本快照（与 Publish 提示同一请求）；取不到不渲染，不假装。 */}
                {workingCopyQuery.data ? (
                  <span
                    data-testid="studio-live-chip"
                    className={cn(
                      'inline-flex h-5 items-center rounded-md bg-admin-surface-muted px-1.5 text-v5-sm',
                      workingCopyQuery.data.liveRevisionNo != null ? 'font-mono text-admin' : 'text-admin-muted',
                    )}
                  >
                    {workingCopyQuery.data.liveRevisionNo != null
                      ? t('aiWorkspace.runMeta.bundleLive', { revisionNo: workingCopyQuery.data.liveRevisionNo })
                      : t('studio.versions.workingCopyNeverPublished')}
                  </span>
                ) : null}
                {/* Draft 只映射真实的未保存守卫状态：dirty → 未保存；否则 → 已保存。 */}
                <span
                  role="status"
                  title={hasUnsaved ? t('studio.draft.dirtyTitle') : t('studio.draft.savedTitle')}
                  className={cn(
                    'inline-flex h-5 items-center rounded-full border px-2 text-v5-sm font-medium',
                    hasUnsaved
                      ? 'border-transparent bg-warning-muted text-warning-emphasis'
                      : 'border-admin bg-admin-surface-muted text-admin-muted',
                  )}
                >
                  {hasUnsaved ? t('studio.draft.dirty') : t('studio.draft.saved')}
                </span>
                <p className="flex min-w-0 items-center gap-1.5 text-v5-sm text-v5-tertiary">
                  <span className="truncate font-mono">{site.agentCode}</span>
                  {site.updatedAt ? (
                    <span className="hidden shrink-0 tabular-nums sm:inline">
                      <span className="mr-1.5" aria-hidden>
                        ·
                      </span>
                      {formatUpdatedAt(site.updatedAt)}
                    </span>
                  ) : null}
                </p>
                <div className="ml-auto flex shrink-0 items-center gap-2" data-testid="studio-header-actions">
            {canPrompt ? (
              <button
                type="button"
                aria-pressed={playgroundOpen}
                aria-label={playgroundOpen ? t('studio.playground.close') : t('studio.playground.open')}
                title={playgroundOpen ? t('studio.playground.close') : t('studio.playground.open')}
                className={cn(adminSecondaryButtonSmClass, STUDIO_TOUCH_TARGET_CLASS, STUDIO_TOUCH_TARGET_ICON_X_CLASS)}
                onClick={() => setPlaygroundOpen((value) => !value)}
              >
                <PanelRight className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">{t('studio.playground.title')}</span>
              </button>
            ) : null}
            <button
              type="button"
              disabled={publishDisabled}
              aria-disabled={publishDisabled}
              title={publishTooltip}
              aria-label={publishTitle}
              data-testid="studio-publish"
              className={cn(
                adminSecondaryButtonSmClass,
                STUDIO_TOUCH_TARGET_CLASS,
                STUDIO_TOUCH_TARGET_X_CLASS,
                !publishDisabled &&
                  'border-transparent bg-admin-primary text-admin-on-primary hover:brightness-95 hover:bg-admin-primary',
                publishDisabled && 'opacity-60',
              )}
              onClick={() => {
                if (publishDisabled) return
                publishMutation.mutate()
              }}
            >
              {publishMutation.isPending ? t('studio.publish.publishing') : t('studio.publish.label')}
            </button>
                </div>
              </div>
              <nav className="-mb-px flex gap-2 overflow-x-auto sm:gap-4" aria-label={t('workspace.title')}>
                {tabs.map((tab) => {
                  const selected = activeTab === tab.key
                  return (
                    <NavLink
                      key={tab.key}
                      to={tab.to}
                      end={tab.end}
                      aria-current={selected ? 'page' : undefined}
                      className={cn(
                        // <sm：触控目标 ≥44（min-h/min-w 11）；≥sm 保持原 py-1.5 的紧凑高度。
                        'admin-focus-ring inline-flex shrink-0 items-center justify-center border-b-2 border-transparent py-1.5 text-v5-base font-medium text-admin-muted transition hover:text-admin max-sm:min-h-11 max-sm:min-w-11 max-sm:px-2',
                        // Studio Tab：中性墨色下划线；亮色下主按钮/焦点同走 V4 中性墨色（theme.css .studio-skin-v4），暗色仍为紫。
                        selected && 'border-foreground font-semibold text-admin',
                      )}
                    >
                      {t(`studio.tabs.${tab.key}`)}
                    </NavLink>
                  )
                })}
              </nav>
            </div>
            {/* Runs 诚实说明改由列表下 `studio.runs.note` 单条承载，避免与卡片区 future 叠放。 */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto px-4 py-3">
              <Suspense fallback={<RouteFallback />}>
                {/* key：切换 Agent 时整棵子树重挂载，配合 useUnsavedChangesGuard 与面板级 key */}
                <Outlet
                  key={site.id}
                  context={{ site, openPlayground } satisfies AgentWorkspaceOutletContext}
                />
              </Suspense>
            </div>
          </section>

          {/* 右栏 Playground：在 Studio 内始终挂载（关闭仅隐藏），切换中栏页签/config 不丢预览线程；<xl 为叠层 */}
          {canPrompt ? (
            <aside
              aria-label={t('studio.playground.title')}
              className={cn(
                'fixed top-11 right-0 bottom-0 z-40 w-[min(26rem,100vw)] min-h-0 flex-col overflow-hidden border-l border-admin bg-admin-workspace shadow-admin-overlay xl:static xl:z-auto xl:w-auto xl:shadow-none',
                showPlayground ? 'flex' : 'hidden',
              )}
            >
              <div className="flex shrink-0 gap-1 border-b border-v5-border px-2 py-1.5" role="tablist" aria-label={t('studio.probe.title')}>
                {(
                  [
                    ['probe', t('studio.probe.tab')],
                    ['chat', t('studio.playground.chat')],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={railTab === key}
                    data-rail-tab={key}
                    className={cn(
                      'h-v5-sm rounded-v5-sm px-2.5 text-v5-base transition-colors',
                      railTab === key
                        ? 'bg-v5-selected font-medium text-v5-text'
                        : 'text-v5-secondary hover:bg-v5-hover',
                    )}
                    onClick={() => setRailTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {railTab === 'probe' ? (
                <ProbeBench key={`probe-${site.id}`} agentId={site.id} dirty={hasUnsaved} />
              ) : null}
              {/* key：切换 Agent 时预览 runtime / selection / trace 整体重挂载，不跨 Agent 泄漏。 */}
              <div className={cn('min-h-0 flex-1 flex-col', railTab === 'chat' ? 'flex' : 'hidden')}>
              <AgentAiPreviewChat
                key={site.id}
                agentId={site.id}
                variant="playground"
                viewKick={playgroundViewKick}
                onViewKickConsumed={onPlaygroundViewKickConsumed}
                onClosePlayground={() => setPlaygroundOpen(false)}
              />
              </div>
            </aside>
          ) : null}
        </div>
        {/* 放在皮肤作用域内（FormDialog 是 fixed，不影响布局），「放弃并离开」按钮与 Studio 同色。 */}
        {unsavedDialog}
      </div>
    </>
  )
}
