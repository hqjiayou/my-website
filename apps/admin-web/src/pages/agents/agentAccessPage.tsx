import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useOutletContext } from 'react-router-dom'

import { aiApi } from '@/api'
import { StatusTag } from '@/components/admin'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useHasPermission } from '@/router/permission'
import type { AiAgentChain, AiChainMode, AiModelEntry } from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { modelIdFromSpec } from '@/utils/modelSpec'

import type { AgentWorkspaceOutletContext } from './agentWorkspaceLayout'

/**
 * 该模式当前生效的平台入口（与 Java 平台链同规则，Issue #210 UoW-6）：入口已全平台
 * 注册、与查看的 agent 无关；带来源标注的入口（原专属）优先层在前，层内默认在前、
 * id 升序，第一个默认即主用。
 *
 * 边界（Issue #216 / Agent Console V2）：本页是只读「平台入口参考」＋本 Agent 链摘要，
 * 禁止 create/updateModelEntry（尤其 defaultEntry 写路径）。平台入口维护只在
 * `/ai/model-entries`；本 Agent 链编辑只在配置 · 模型页的 `updateAgentChain`。
 */
function entryFor(entries: AiModelEntry[], mode: 'CLI' | 'KEY') {
  const enabled = entries.filter((entry) => entry.enabled && (entry.mode ?? 'KEY') === mode)
  const tier = (provenanceMarked: boolean) =>
    enabled
      .filter((entry) => (provenanceMarked ? entry.sourceAgentId != null : entry.sourceAgentId == null))
      .sort((a, b) => Number(b.defaultEntry) - Number(a.defaultEntry) || a.id - b.id)
  return [...tier(true), ...tier(false)].find((entry) => entry.defaultEntry) ?? null
}

function ScopeNote({ entry, agentId }: { entry: AiModelEntry | null; agentId: number }) {
  const { t } = useTranslation('sites')
  if (entry == null) return <p className="text-v5-sm text-admin-muted">{t('access.none')}</p>
  if (entry.sourceAgentId === agentId) return <p className="text-v5-sm text-admin-muted">{t('access.usingAgent')}</p>
  return <p className="text-v5-sm text-admin-muted">{t('access.usingGlobal')}</p>
}

function PlatformEntryCard({
  mode,
  entry,
  agentId,
  embedded,
}: {
  mode: 'CLI' | 'KEY'
  entry: AiModelEntry | null
  agentId: number
  embedded: boolean
}) {
  const { t } = useTranslation('sites')
  const isCli = mode === 'CLI'
  return (
    <article
      className={cn(
        'flex h-full flex-col border border-admin bg-admin-surface',
        embedded ? 'rounded-lg p-3' : 'rounded-xl p-5',
      )}
    >
      <div className={cn('mb-3 flex items-start justify-between gap-3 border-b border-admin', embedded ? 'pb-2' : 'pb-3')}>
        <div>
          <h3 className="text-v5-base font-semibold text-admin">
            {t(isCli ? 'access.cliTitle' : 'access.keyTitle')}
            <span className="ml-2 text-v5-sm font-medium text-admin-muted">{t('access.referenceBadge')}</span>
          </h3>
          <p className="mt-1 text-v5-sm leading-5 text-admin-muted">
            {t(isCli ? 'access.cliDescription' : 'access.keyDescription')}
          </p>
        </div>
        <span
          className={
            isCli
              ? 'shrink-0 rounded-md bg-info-muted px-2 py-0.5 text-v5-sm font-medium text-info-emphasis'
              : 'shrink-0 rounded-md bg-primary/10 px-2 py-0.5 text-v5-sm font-medium text-primary'
          }
        >
          {mode}
        </span>
      </div>
      <div className="mb-3">
        <ScopeNote entry={entry} agentId={agentId} />
      </div>
      {entry ? (
        <div className="space-y-2">
          <p className="text-v5-base font-medium text-admin">{entry.displayName}</p>
          <p className="font-mono text-v5-sm text-admin-muted break-all">{modelIdFromSpec(entry.modelSpec)}</p>
          <div className="flex flex-wrap gap-1.5">
            <StatusTag status="ACTIVE" label={t('aiWorkspace.runtime.enabled')} />
            <StatusTag status="info" tone="info" label={t('aiWorkspace.chainPreset.defaultMark')} />
          </div>
        </div>
      ) : null}
      <p className="mt-3 text-v5-base">
        <Link to={ROUTES.ai.modelEntries} className="admin-touch-link font-medium text-admin underline-offset-2 hover:underline">
          {t('access.openModelEntries')}
        </Link>
      </p>
    </article>
  )
}

const CHAIN_ROWS: AiChainMode[] = ['CLI', 'KEY']

function AgentChainSummaryCard({
  agentId,
  chain,
  entryById,
  embedded,
}: {
  agentId: number
  chain: AiAgentChain | undefined
  entryById: Map<number, AiModelEntry>
  embedded: boolean
}) {
  const { t } = useTranslation('sites')
  return (
    <article
      className={cn('border border-admin bg-admin-surface', embedded ? 'rounded-lg p-3' : 'rounded-xl p-5')}
    >
      <div className={cn('mb-3 border-b border-admin', embedded ? 'pb-2' : 'pb-3')}>
        <h3 className="text-v5-base font-semibold text-admin">{t('aiWorkspace.chainPreset.title')}</h3>
        <p className="mt-1 text-v5-sm leading-5 text-admin-muted">{t('access.chainHint')}</p>
      </div>
      <ul className="space-y-2">
        {CHAIN_ROWS.map((mode) => {
          const ids = chain ? (mode === 'KEY' ? chain.keyEntryIds : chain.cliEntryIds) : []
          // Agent 链主用＝名单序首位（与链编辑器 index===0 一致），不拿平台 defaultEntry 冒充。
          const primaryId = ids[0]
          const primary = primaryId != null ? entryById.get(primaryId) : undefined
          return (
            <li key={mode} className="flex flex-wrap items-center gap-2 text-v5-base">
              <span className="w-10 shrink-0 text-v5-sm font-semibold uppercase text-admin-muted">{mode}</span>
              {ids.length === 0 ? (
                <span className="text-admin-muted">{t('aiWorkspace.chainPreset.noMembers')}</span>
              ) : (
                <>
                  <span className="text-admin-muted">{t('access.chainMembers', { count: ids.length })}</span>
                  <span className="text-admin">
                    {t('aiWorkspace.chainPreset.primaryMark')}：
                    {primary
                      ? primary.displayName || modelIdFromSpec(primary.modelSpec)
                      : `#${primaryId}`}
                  </span>
                </>
              )}
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-v5-base">
        <Link
          to={ROUTES.apps.agentConfigModels(agentId)}
          className="admin-touch-link font-medium text-admin underline-offset-2 hover:underline"
        >
          {t('access.openRuntime')}
        </Link>
      </p>
    </article>
  )
}

/** 只读 Access 块；可嵌在 Settings（embedded）。无平台 defaultEntry 写路径。 */
export function AgentAccessPage({ embedded = false }: { embedded?: boolean } = {}) {
  const { t } = useTranslation('sites')
  const { site } = useOutletContext<AgentWorkspaceOutletContext>()
  const canRead = useHasPermission(PERMISSION_CODES.aiModelRead)

  const entriesQuery = useQuery({
    queryKey: ['ai', 'model-entries'],
    queryFn: () => aiApi.listModelEntries(),
    enabled: canRead,
  })
  const chainQuery = useQuery({
    queryKey: ['sites', site.id, 'ai', 'chain'],
    queryFn: () => aiApi.getAgentChain(site.id),
    enabled: canRead,
  })

  if (!canRead) {
    return <p className="text-v5-base text-admin-muted">{t('access.noPermission')}</p>
  }
  if (entriesQuery.isPending || chainQuery.isPending) {
    return <p className="text-v5-base text-admin-muted">{t('access.loading')}</p>
  }
  if (entriesQuery.isError || chainQuery.isError) {
    return (
      <p className="text-v5-base text-danger-emphasis" role="alert">
        {t('access.loadError')}
      </p>
    )
  }

  const entries = entriesQuery.data ?? []
  const entryById = new Map(entries.map((entry) => [entry.id, entry]))

  return (
    <section className={cn('@container/agent-access w-full', embedded ? 'space-y-2' : 'space-y-3')}>
      <div className="grid gap-3 @[40rem]:grid-cols-2">
        <PlatformEntryCard mode="CLI" entry={entryFor(entries, 'CLI')} agentId={site.id} embedded={embedded} />
        <PlatformEntryCard mode="KEY" entry={entryFor(entries, 'KEY')} agentId={site.id} embedded={embedded} />
      </div>
      <AgentChainSummaryCard
        agentId={site.id}
        chain={chainQuery.data}
        entryById={entryById}
        embedded={embedded}
      />
    </section>
  )
}
