import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Suspense, useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { agentApi, aiApi, type Site } from '@/api'
import { StatusTag } from '@/components/admin'
import { adminSecondaryButtonClass } from '@/components/admin/controls'
import { RouteFallback } from '@/components/page'
import { ConfirmDialog } from '@/components/page/confirmDialog'
import { usePageCrumb } from '@/hooks/pageCrumbStore'
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'
import { isApiError } from '@/utils/http/apiError'
import { queryKeys } from '@/utils/http/queryKeys'

import { AgentAiPreviewChat, type PlaygroundViewKick } from './agentAiPreviewChat'
import { describeChanges, diffSnapshots } from './console/AgentStudioVersionDiff'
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

type WorkspaceTabKey = 'build' | 'playground' | 'runs' | 'versions' | 'settings'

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
 * <sm 触控（FE-4a）：按钮本体不变，用伪元素把可点区纵向扩到 44。
 * 与 UserMenu 头像触发钮同一手法；横向已 ≥ 44（含图标按钮的 padding）或由文字撑开。
 */
const STUDIO_TOUCH_TARGET_CLASS =
  'relative max-sm:before:absolute max-sm:before:top-1/2 max-sm:before:h-11 max-sm:before:-translate-y-1/2'
const STUDIO_TOUCH_TARGET_X_CLASS = 'max-sm:before:inset-x-0'

export function AgentWorkspaceLayout() {
  const { t } = useTranslation('sites')
  const location = useLocation()
  const queryClient = useQueryClient()
  const { when: hasUnsaved, dialog: unsavedDialog } = useUnsavedChangesGuard()
  const { agentId } = useParams()
  const parsedId = Number(agentId)
  // G3-A：Playground 是寬面頁籤（?view=playground），不再常駐右欄；探針為其內子頁籤（?panel=probe），不新路由。
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const playgroundOpen = searchParams.get('view') === 'playground'
  const railTab: 'probe' | 'chat' = searchParams.get('panel') === 'probe' ? 'probe' : 'chat'
  const [playgroundViewKick, setPlaygroundViewKick] = useState<PlaygroundViewKick | null>(null)
  const openPlayground = useCallback(
    (view: 'chat' | 'trace' = 'chat') => {
      setPlaygroundViewKick({ view, nonce: Date.now() })
      navigate(`${ROUTES.apps.agent(parsedId)}?view=playground`)
    },
    [navigate, parsedId],
  )
  const setRailTab = useCallback(
    (panel: 'probe' | 'chat') => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.set('view', 'playground')
          if (panel === 'probe') next.set('panel', 'probe')
          else next.delete('panel')
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )
  const onPlaygroundViewKickConsumed = useCallback(() => setPlaygroundViewKick(null), [])
  const canList = useHasPermission(PERMISSION_CODES.agentList)
  const canUpdate = useHasPermission(PERMISSION_CODES.agentUpdate)
  const canPrompt = useHasPermission(PERMISSION_CODES.aiPromptRead)
  const canKnowledge = useHasPermission(PERMISSION_CODES.aiKbList)
  const canConversations = useHasPermission(PERMISSION_CODES.aiConversationList)
  const canModel = useHasPermission(PERMISSION_CODES.aiModelRead)
  const canAi = canPrompt || canKnowledge || canConversations

  const [publishConfirm, setPublishConfirm] = useState<{
    expectedLiveRevisionNo: number | undefined
    liveRevisionNo: number | null
    summary: string | null
  } | null>(null)
  const [publishConfirmLoading, setPublishConfirmLoading] = useState(false)
  const publishMutation = useMutation({
    // 带上当前看到的 live 修订号作前置条件（BE-3b）：别处已发布 / 切换时服务端返回 409 + 当前值，而不是悄悄覆盖。
    mutationFn: (expectedLiveRevisionNo: number | undefined) =>
      aiApi.publishAgentRevision(parsedId, { expectedLiveRevisionNo }),
    meta: { skipGlobalErrorToast: true },
    onSuccess: (detail) => {
      setPublishConfirm(null)
      toast.success(t('studio.publish.success', { revisionNo: detail.revisionNo }))
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.publishedRevisions(parsedId) })
      // Publish 改变 live：工作副本相对 live 的判定随之失效。
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.workingCopySnapshot(parsedId) })
    },
    onError: (error: unknown) => {
      // 錯誤也關確認框：凍結前置已失效，留框再確認只會重演 409 並擋住後續操作。
      setPublishConfirm(null)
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

  // Publish 前置条件来源：未載入/失敗/無權（query 未啟用）時禁用發布，絕不省略 expectedLiveRevisionNo 盲發。
  const workingCopyQuery = useQuery({
    queryKey: queryKeys.sites.ai.workingCopySnapshot(parsedId),
    queryFn: () => aiApi.getWorkingCopySnapshot(parsedId),
    enabled: canList && Number.isFinite(parsedId),
  })

  // 頂欄 Publish 確認框（自查 P1-1）：點擊只開框，含版本摘要+未發布變更概要；
  // 開框凍結 expectedLive，確認才發；期間 live 被別處改動由後端 409 拒，不靜默覆蓋。
  const openPublishConfirm = async () => {
    const snapshot = workingCopyQuery.data
    if (!snapshot) return
    const expectedLiveRevisionNo = toExpectedLiveRevisionNo(
      snapshot.liveRevisionNo,
      workingCopyQuery.isSuccess,
    )
    let summary: string | null = null
    if (snapshot.liveRevisionNo != null) {
      setPublishConfirmLoading(true)
      try {
        const live = await queryClient.fetchQuery({
          queryKey: queryKeys.sites.ai.publishedRevision(parsedId, snapshot.liveRevisionNo),
          queryFn: () => aiApi.getPublishedRevision(parsedId, snapshot.liveRevisionNo as number),
        })
        summary = describeChanges(diffSnapshots(live.snapshot, snapshot.snapshot), t)
      } catch {
        summary = null
      } finally {
        setPublishConfirmLoading(false)
      }
    }
    setPublishConfirm({ expectedLiveRevisionNo, liveRevisionNo: snapshot.liveRevisionNo, summary })
  }

  const { data: site, isPending, isError, error } = useQuery({
    queryKey: queryKeys.sites.detail(parsedId),
    queryFn: () => agentApi.getSite(parsedId),
    enabled: Number.isFinite(parsedId),
  })
  const activeTab: WorkspaceTabKey = playgroundOpen ? 'playground' : resolveActiveTab(location.pathname)
  usePageCrumb(site?.agentName)

  const tabs = useMemo(() => {
    if (!site) return []
    const buildVisible = canAi || canModel
    const items: Array<{ key: WorkspaceTabKey; to: string; end?: boolean; visible: boolean }> = [
      { key: 'build', to: ROUTES.apps.agent(site.id), end: true, visible: buildVisible },
      { key: 'playground', to: `${ROUTES.apps.agent(site.id)}?view=playground`, visible: canPrompt },
      { key: 'runs', to: ROUTES.apps.agentRuns(site.id), visible: canConversations },
      { key: 'versions', to: ROUTES.apps.agentVersions(site.id), visible: buildVisible },
      { key: 'settings', to: ROUTES.apps.agentSettings(site.id), visible: true },
    ]
    return items.filter((item) => item.visible)
  }, [canAi, canConversations, canModel, canPrompt, site])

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
  const publishPreconditionReady = workingCopyQuery.isSuccess
  const publishDisabled =
    !canUpdate || hasUnsaved || publishMutation.isPending || !Number.isFinite(parsedId) || !publishPreconditionReady
  const publishTitle = !canUpdate
    ? t('studio.publish.noPermissionTitle')
    : !publishPreconditionReady
      ? workingCopyQuery.isError
        ? t('studio.publish.workingCopyFailedTitle')
        : !canList
          ? t('studio.publish.workingCopyNoPermissionTitle')
          : t('studio.publish.workingCopyLoadingTitle')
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

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* 主工作面：Agent 身份標題 + Build | Playground | Runs | Versions | Settings（單左欄＝全局側欄） */}
          <section data-testid="studio-main" className="flex min-h-0 min-w-0 flex-1 flex-col bg-admin-workspace">
            <div className="shrink-0 border-b border-admin-subtle px-4 pt-2">
              {/* 标题信息带：名称 · 状态 · live 版本 · 草稿态为一组（左），code / 更新时间为元信息（≥sm 靠右）。 */}
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pb-2">
                <h1 className="min-w-0 max-w-full truncate text-v5-title font-semibold tracking-[-0.2px] text-admin">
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
            <button
              type="button"
              disabled={publishDisabled}
              aria-disabled={publishDisabled}
              title={publishTooltip}
              aria-label={publishTitle}
              data-testid="studio-publish"
              className={cn(
                adminSecondaryButtonClass,
                STUDIO_TOUCH_TARGET_CLASS,
                STUDIO_TOUCH_TARGET_X_CLASS,
                !publishDisabled &&
                  'border-transparent bg-admin-primary text-admin-on-primary hover:brightness-95 hover:bg-admin-primary',
                publishDisabled && 'opacity-60',
              )}
              onClick={() => {
                if (publishDisabled || publishConfirmLoading) return
                void openPublishConfirm()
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
            {/* Outlet 與 Playground 寬面互斥顯示、雙雙常駐掛載：切頁籤不丟 Build 草稿與試聊線程。 */}
            <div
              className={cn(
                'min-h-0 min-w-0 flex-1 flex-col overflow-auto px-4 py-3 sm:px-6',
                showPlayground ? 'hidden' : 'flex',
              )}
            >
              <Suspense fallback={<RouteFallback />}>
                {/* key：切换 Agent 时整棵子树重挂载，配合 useUnsavedChangesGuard 与面板级 key */}
                <Outlet
                  key={site.id}
                  context={{ site, openPlayground } satisfies AgentWorkspaceOutletContext}
                />
              </Suspense>
            </div>
            {canPrompt ? (
              <section
                aria-label={t('studio.playground.title')}
                data-testid="studio-playground-surface"
                className={cn('min-h-0 min-w-0 flex-1 flex-col overflow-hidden', showPlayground ? 'flex' : 'hidden')}
              >
                <div
                  className="flex shrink-0 gap-1 border-b border-v5-border px-4 py-1.5 sm:px-6"
                  role="tablist"
                  aria-label={t('studio.probe.title')}
                >
                  {(
                    [
                      ['chat', t('studio.playground.chat')],
                      ['probe', t('studio.probe.tab')],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={railTab === key}
                      data-rail-tab={key}
                      className={cn(
                        'admin-focus-ring h-[var(--admin-control-height)] rounded-v5-sm px-3 text-v5-base transition-colors max-sm:min-h-11',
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
                  <div className="mx-auto flex min-h-0 w-full max-w-[55rem] flex-1 flex-col px-4 sm:px-6">
                    <ProbeBench key={`probe-${site.id}`} agentId={site.id} dirty={hasUnsaved} />
                  </div>
                ) : null}
                {/* 整頁除錯面復用：閱讀寬 720 + Inspector 340 可收起（<1280 為抽屉 overlay）；
                    key：切換 Agent 時預覽 runtime / selection / trace 整體重掛載，不跨 Agent 洩漏。 */}
                <div className={cn('min-h-0 flex-1 flex-col', railTab === 'chat' ? 'flex' : 'hidden')}>
                  <AgentAiPreviewChat
                    key={site.id}
                    agentId={site.id}
                    variant="page"
                    viewKick={playgroundViewKick}
                    onViewKickConsumed={onPlaygroundViewKickConsumed}
                  />
                </div>
              </section>
            ) : null}
          </section>
        </div>
        {/* 放在皮肤作用域内（FormDialog 是 fixed，不影响布局），「放弃并离开」按钮与 Studio 同色。 */}
        {publishConfirm ? (
          <ConfirmDialog
            title={t('studio.publish.confirmTitle')}
            description={[
              publishConfirm.liveRevisionNo != null
                ? t('studio.publish.confirmBodyLive', { revisionNo: publishConfirm.liveRevisionNo })
                : t('studio.publish.confirmBodyFirst'),
              publishConfirm.liveRevisionNo != null
                ? publishConfirm.summary
                  ? t('studio.publish.confirmSummary', { summary: publishConfirm.summary })
                  : t('studio.publish.confirmSummaryUnavailable')
                : t('studio.publish.confirmSummaryFirst'),
            ].join(' ')}
            confirmLabel={t('studio.publish.label')}
            pending={publishMutation.isPending}
            onConfirm={() => publishMutation.mutate(publishConfirm.expectedLiveRevisionNo)}
            onCancel={() => setPublishConfirm(null)}
          />
        ) : null}
        {unsavedDialog}
      </div>
    </>
  )
}
