import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { useOutletContext } from 'react-router-dom'
import { toast } from 'sonner'

import { aiApi } from '@/api'
import { FormDialog, Spinner } from '@/components/admin'
import {
  adminDangerButtonMdClass,
  adminFormActionsClass,
  adminSecondaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { getUnsavedDirtySnapshot, subscribeUnsavedDirty } from '@/hooks/unsavedDirtyStore'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'
import { isApiError } from '@/utils/http/apiError'
import { queryKeys } from '@/utils/http/queryKeys'

import type { AgentWorkspaceOutletContext } from '../agentWorkspaceLayout'

function formatPublishedAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Studio · Versions：当前工作态一行 + GET published-revisions。
 * 无假 v11 历史；Restore 只改写工作副本，不切 live；「设为线上」只切 live 指针，不动工作副本。
 */
export function AgentStudioVersionsPane() {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const hasUnsaved = useSyncExternalStore(subscribeUnsavedDirty, getUnsavedDirtySnapshot, () => false)
  const canList = useHasPermission(PERMISSION_CODES.agentList)
  const canUpdate = useHasPermission(PERMISSION_CODES.agentUpdate)
  const queryClient = useQueryClient()

  const revisionsQuery = useQuery({
    queryKey: queryKeys.sites.ai.publishedRevisions(site.id),
    queryFn: () => aiApi.listPublishedRevisions(site.id),
    enabled: canList,
  })

  const revisions = revisionsQuery.data ?? []
  // Restore 覆盖已保存工作副本且不可撤销：点「恢复」只记目标修订并开确认框，确认后才 mutate。
  const [restoreTarget, setRestoreTarget] = useState<number | null>(null)

  // 写回的是已持久化工作副本；Prompt/链/MCP/知识订阅都可能变，整棵 agent AI 子树 + 详情（version）一并失效。
  const restoreMutation = useMutation({
    mutationFn: (revisionNo: number) => aiApi.restorePublishedRevision(site.id, revisionNo),
    meta: { skipGlobalErrorToast: true },
    onSettled: () => setRestoreTarget(null),
    onSuccess: (result) => {
      toast.success(t('studio.versions.restoreSuccess', { revisionNo: result.restoredRevisionNo }))
      if (result.skippedKnowledgeBaseIds.length > 0) {
        toast.message(t('studio.versions.restoreSkippedKb', { count: result.skippedKnowledgeBaseIds.length }))
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.root(site.id) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.detail(site.id) })
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : t('studio.versions.restoreFailed'))
    },
  })
  const restoreDisabled = hasUnsaved || restoreMutation.isPending
  const restoreTitle = hasUnsaved ? t('studio.versions.restoreDirtyHint') : t('studio.versions.restoreHint')

  // 设为线上立刻影响 Portal 用户：同样先记目标修订、开确认框，确认后才 mutate。
  // 只切指针、不动工作副本，所以 dirty 不禁用（与「恢复」相反）。
  const [setLiveTarget, setSetLiveTarget] = useState<number | null>(null)
  const liveRevisionNo = revisions.find((item) => item.live)?.revisionNo
  const setLiveMutation = useMutation({
    mutationFn: (revisionNo: number) => aiApi.setLiveRevision(site.id, revisionNo),
    meta: { skipGlobalErrorToast: true },
    onSettled: () => setSetLiveTarget(null),
    onSuccess: (detail) => {
      toast.success(t('studio.versions.setLiveSuccess', { revisionNo: detail.revisionNo }))
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.publishedRevisions(site.id) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.detail(site.id) })
    },
    onError: (error: unknown) => {
      if (isApiError(error) && (error.status === 409 || error.status === 404)) {
        // 列表可能已过期（别处已切换 / 修订已不在）：先刷新再如实提示。
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.publishedRevisions(site.id) })
        toast.error(t(error.status === 409 ? 'studio.versions.setLiveAlready' : 'studio.versions.setLiveNotFound'))
        return
      }
      toast.error(error instanceof Error ? error.message : t('studio.versions.setLiveFailed'))
    },
  })

  return (
    <section className="max-w-[44rem]">
      <header className="mb-3">
        <h2 className="text-[19px] font-semibold tracking-[-0.25px] text-admin">{t('studio.versions.title')}</h2>
      </header>

      <div className="overflow-hidden rounded-md border border-admin" role="list" aria-label={t('studio.versions.listLabel')}>
        <div
          role="listitem"
          data-testid="studio-version-current"
          className="flex items-center gap-3 border-b border-admin bg-admin-surface-muted px-3.5 py-[11px] last:border-b-0"
        >
          <span className="font-mono text-xs text-admin">v{site.version}</span>
          <span className="text-sm text-admin">
            {hasUnsaved ? t('studio.versions.draftLabel') : t('studio.versions.savedLabel')}
          </span>
          <span
            className={cn(
              'rounded border px-1.5 py-px text-[10.5px] leading-4',
              hasUnsaved ? 'border-admin text-admin-muted' : 'border-foreground/35 text-admin',
            )}
          >
            {hasUnsaved ? t('studio.versions.badgeEditing') : t('studio.versions.badgeCurrent')}
          </span>
        </div>

        {revisionsQuery.isPending && canList ? (
          <p className="px-3.5 py-2.5 text-xs text-admin-muted" role="status">
            {t('studio.versions.loading')}
          </p>
        ) : null}

        {revisionsQuery.isError ? (
          <p className="px-3.5 py-2.5 text-xs text-danger-emphasis" role="alert">
            {t('studio.versions.loadFailed')}
          </p>
        ) : null}

        {!revisionsQuery.isPending && !revisionsQuery.isError && revisions.length === 0 ? (
          <p
            className="px-3.5 py-2.5 text-xs text-admin-muted"
            role="status"
            data-testid="studio-versions-empty"
          >
            {t('studio.versions.emptyPublished')}
          </p>
        ) : null}

        {revisions.map((item) => (
          <div
            key={item.revisionNo}
            role="listitem"
            data-testid={`studio-version-published-${item.revisionNo}`}
            data-revision-no={item.revisionNo}
            data-live={item.live ? 'true' : 'false'}
            className="flex items-center gap-3 border-b border-admin px-3.5 py-[11px] last:border-b-0"
          >
            <span className="font-mono text-xs text-admin">r{item.revisionNo}</span>
            <span className="text-sm text-admin">{t('studio.versions.publishedLabel')}</span>
            {item.live ? (
              <span className="rounded border border-foreground/35 px-1.5 py-px text-[10.5px] leading-4 text-admin">
                {t('studio.versions.badgeLive')}
              </span>
            ) : null}
            <span className="ml-auto text-xs text-admin-muted">{formatPublishedAt(item.publishedAt)}</span>
            {canUpdate ? (
              <button
                type="button"
                data-testid={`studio-version-restore-${item.revisionNo}`}
                disabled={restoreDisabled}
                aria-disabled={restoreDisabled}
                title={restoreTitle}
                className={adminSecondaryButtonSmClass}
                onClick={() => {
                  if (restoreDisabled) return
                  setRestoreTarget(item.revisionNo)
                }}
              >
                {t('studio.versions.restore')}
              </button>
            ) : null}
            {canUpdate && !item.live ? (
              <button
                type="button"
                data-testid={`studio-version-setlive-${item.revisionNo}`}
                disabled={setLiveMutation.isPending}
                title={t('studio.versions.setLiveHint')}
                className={adminSecondaryButtonSmClass}
                onClick={() => setSetLiveTarget(item.revisionNo)}
              >
                {t('studio.versions.setLive')}
              </button>
            ) : null}
          </div>
        ))}
      </div>

      <p
        role="note"
        className="mt-2.5 rounded-md border border-dashed border-admin bg-admin-surface-muted/50 px-2.5 py-2 text-xs leading-5 text-admin-muted"
      >
        {t('studio.versions.note')}
      </p>

      {restoreTarget !== null ? (
        <FormDialog
          title={t('studio.versions.restoreConfirmTitle', { revisionNo: restoreTarget })}
          closeLabel={t('list.actions.cancel')}
          onClose={() => {
            if (!restoreMutation.isPending) setRestoreTarget(null)
          }}
          size="s"
          danger
        >
          <p className="text-sm text-admin" data-testid="studio-restore-confirm-body">
            {t('studio.versions.restoreConfirmBody', { revisionNo: restoreTarget })}
          </p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              disabled={restoreMutation.isPending}
              onClick={() => setRestoreTarget(null)}
            >
              {t('list.actions.cancel')}
            </button>
            <button
              type="button"
              data-testid="studio-restore-confirm"
              className={adminDangerButtonMdClass}
              disabled={restoreMutation.isPending}
              onClick={() => restoreMutation.mutate(restoreTarget)}
            >
              {restoreMutation.isPending ? <Spinner /> : null}
              {t('studio.versions.restoreConfirmAction')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      {setLiveTarget !== null ? (
        <FormDialog
          title={t('studio.versions.setLiveConfirmTitle', { revisionNo: setLiveTarget })}
          closeLabel={t('list.actions.cancel')}
          onClose={() => {
            if (!setLiveMutation.isPending) setSetLiveTarget(null)
          }}
          size="s"
          danger
        >
          <p className="text-sm text-admin" data-testid="studio-setlive-confirm-body">
            {t('studio.versions.setLiveConfirmBody', {
              revisionNo: setLiveTarget,
              currentRevisionNo: liveRevisionNo ?? '—',
            })}
          </p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              disabled={setLiveMutation.isPending}
              onClick={() => setSetLiveTarget(null)}
            >
              {t('list.actions.cancel')}
            </button>
            <button
              type="button"
              data-testid="studio-setlive-confirm"
              className={adminDangerButtonMdClass}
              disabled={setLiveMutation.isPending}
              onClick={() => setLiveMutation.mutate(setLiveTarget)}
            >
              {setLiveMutation.isPending ? <Spinner /> : null}
              {t('studio.versions.setLiveConfirmAction')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </section>
  )
}
