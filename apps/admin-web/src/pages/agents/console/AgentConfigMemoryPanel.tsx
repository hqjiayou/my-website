import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import type { AiAgentMemoryMode } from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'

import { memoryModeLabelKey } from './memoryModes'

const MODES: AiAgentMemoryMode[] = ['ON', 'READ_ONLY', 'OFF']


/**
 * Studio Memory 面板（V4 FE-3e）：记忆策略三态（工作副本，发布后对正式对话生效）＋计数摘要。
 * 按 Q8 默认，管理端不展示任何记忆正文与用户标识。
 */
export function AgentConfigMemoryPanel({ agentId }: { agentId: number }) {
  const { t, i18n } = useTranslation('sites')
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.aiPromptUpdate)

  const policyQuery = useQuery({
    queryKey: queryKeys.sites.ai.memoryPolicy(agentId),
    queryFn: () => aiApi.getMemoryPolicy(agentId),
  })
  const summaryQuery = useQuery({
    queryKey: queryKeys.sites.ai.memorySummary(agentId),
    queryFn: () => aiApi.getMemorySummary(agentId),
  })

  const saveMutation = useMutation({
    mutationFn: (memoryMode: AiAgentMemoryMode) => aiApi.updateMemoryPolicy(agentId, { memoryMode }),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.sites.ai.memoryPolicy(agentId), saved)
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.memorySummary(agentId) })
      // 记忆策略属工作副本：Publish 按钮的"有未发布改动"随之变化
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.workingCopySnapshot(agentId) })
      toast.success(t('studio.build.capabilities.memorySaved'))
    },
    onError: () => toast.error(t('studio.build.capabilities.memorySaveFailed')),
  })

  const current = saveMutation.isPending ? saveMutation.variables : policyQuery.data?.memoryMode
  const summary = summaryQuery.data

  return (
    <div className="space-y-5" data-testid="studio-memory-panel">
      <p className="text-v5-base text-admin-muted">{t('studio.build.capabilities.memoryIntro')}</p>

      <fieldset className="space-y-2" disabled={!canUpdate || policyQuery.isPending || saveMutation.isPending}>
        <legend className="mb-2 text-v5-sm font-semibold text-admin">
          {t('studio.build.capabilities.memoryModeLegend')}
        </legend>
        {policyQuery.isError ? (
          <p className="text-v5-base text-admin-danger">{t('studio.build.capabilities.memoryLoadFailed')}</p>
        ) : (
          MODES.map((mode) => {
            const checked = current === mode
            return (
              <label
                key={mode}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition',
                  checked ? 'border-admin-primary bg-admin-surface-muted' : 'border-admin hover:bg-admin-surface-muted',
                )}
              >
                <input
                  type="radio"
                  name="memory-mode"
                  value={mode}
                  checked={checked}
                  onChange={() => saveMutation.mutate(mode)}
                  className="admin-v4-radio mt-1"
                />
                <span className="min-w-0">
                  <span className="block text-v5-base font-medium text-admin">{t(memoryModeLabelKey(mode))}</span>
                  <span className="block text-v5-sm text-admin-muted">
                    {t(`${memoryModeLabelKey(mode)}Hint`)}
                  </span>
                </span>
              </label>
            )
          })
        )}
        {!canUpdate ? (
          <p className="text-v5-sm text-admin-muted">{t('studio.build.capabilities.memoryReadOnlyPermission')}</p>
        ) : null}
      </fieldset>

      <section className="space-y-1.5 rounded-md border border-admin px-3 py-2.5" data-testid="studio-memory-stats">
        <h3 className="text-v5-sm font-semibold text-admin">{t('studio.build.capabilities.memoryStatsTitle')}</h3>
        {summaryQuery.isPending ? (
          <p className="text-v5-base text-admin-muted">{t('aiWorkspace.loading')}</p>
        ) : summaryQuery.isError || !summary ? (
          <p className="text-v5-base text-admin-muted">{t('studio.build.capabilities.memoryLoadFailed')}</p>
        ) : (
          <>
            <p className="text-v5-base tabular-nums text-admin">
              {t('studio.build.capabilities.memoryStats', {
                count: summary.memoryCount,
                users: summary.userCount,
              })}
            </p>
            {summary.lastCreatedAt ? (
              <p className="text-v5-sm text-admin-muted">
                {t('studio.build.capabilities.memoryLastWrite', {
                  time: new Date(summary.lastCreatedAt).toLocaleString(i18n.language),
                })}
              </p>
            ) : null}
          </>
        )}
        <p className="text-v5-sm text-admin-muted">{t('studio.build.capabilities.memoryPrivacy')}</p>
      </section>

      <p className="text-v5-sm text-admin-muted">{t('studio.build.capabilities.memoryPublishHint')}</p>
    </div>
  )
}
