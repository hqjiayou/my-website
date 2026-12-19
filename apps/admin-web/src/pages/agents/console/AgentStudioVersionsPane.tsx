import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { Fragment, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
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
import type {
  AiAgentPublishedRevisionDetail,
  AiAgentRuntimeSnapshot,
  AiAgentWorkingCopySnapshot,
} from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { isApiError } from '@/utils/http/apiError'
import { queryKeys } from '@/utils/http/queryKeys'

import type { AgentWorkspaceOutletContext } from '../agentWorkspaceLayout'
import { readStaleLiveRevision, readStaleWorkingCopy, toExpectedLiveRevisionNo } from '../revisionConflict'
import {
  collapseSameLines,
  describeChanges,
  DIFF_FIELD_LABEL_KEYS,
  diffSnapshots,
  EMPTY_VALUE,
  labelWithId,
  showScalar,
  splitLines,
  toNameMap,
  type DiffFieldKey,
  type DiffGroup,
  type DiffLine,
  type NameMap,
  type SnapshotNames,
} from './AgentStudioVersionDiff'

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

const MAX_OPEN_DIFF_ROWS = 40

// 修订快照写入后不可变；live 指针变化由列表失效驱动，所以详情可长期复用缓存。
function revisionDetailQuery(agentId: number, revisionNo: number) {
  return {
    queryKey: queryKeys.sites.ai.publishedRevision(agentId, revisionNo),
    queryFn: () => aiApi.getPublishedRevision(agentId, revisionNo),
    staleTime: Infinity,
  }
}

// 名称只是展示层，不值得为它频繁重取：同一展开会话内收起 / 换一条再展开不再重复请求。
// 列表被其它页面改动时由各自的 invalidate 失效。
const NAME_LISTS_STALE_MS = 60_000

/**
 * 快照里 id 的名称表。只在详情 / 差异面板挂载（= 展开）时调用，三份列表并行、互不依赖，
 * 与同页其它请求（修订详情等）也不串行。queryKey 与 Build / 平台列表页共用，不重复登记。
 * 失败、无权限、加载中都只得到空表 → 调用方显示 `#id`；这里刻意不弹 toast、不抛错，不能挡住差异展示。
 * 无权限时不发请求（权限码与各列表接口的 @PreAuthorize 一致）。
 */
function useSnapshotNames(): SnapshotNames {
  const canTemplates = useHasPermission(PERMISSION_CODES.aiPromptRead)
  const canEntries = useHasPermission(PERMISSION_CODES.aiModelRead)
  const canKnowledge = useHasPermission(PERMISSION_CODES.aiKbList)
  const templates = useQuery({
    queryKey: queryKeys.ai.promptTemplates,
    queryFn: () => aiApi.listPromptTemplates(),
    enabled: canTemplates,
    staleTime: NAME_LISTS_STALE_MS,
  })
  const entries = useQuery({
    queryKey: queryKeys.ai.modelEntries,
    queryFn: () => aiApi.listModelEntries(),
    enabled: canEntries,
    staleTime: NAME_LISTS_STALE_MS,
  })
  const bases = useQuery({
    queryKey: queryKeys.ai.knowledgeBases,
    queryFn: () => aiApi.listAllKnowledgeBases(),
    enabled: canKnowledge,
    staleTime: NAME_LISTS_STALE_MS,
  })
  // 按 id 建 Map，渲染里只做 get，不在每个 chip 里 find。
  const promptTemplates = useMemo(() => toNameMap(templates.data, (item) => item.name), [templates.data])
  const modelEntries = useMemo(() => toNameMap(entries.data, (item) => item.displayName), [entries.data])
  const knowledgeBases = useMemo(() => toNameMap(bases.data, (item) => item.name), [bases.data])
  return useMemo(
    () => ({ promptTemplates, modelEntries, knowledgeBases }),
    [promptTemplates, modelEntries, knowledgeBases],
  )
}

const addedChipClass = 'border-success/35 bg-success-muted text-success-emphasis'
const removedChipClass = 'border-danger/35 bg-danger-muted text-danger-emphasis'

type DiffPairRow =
  | { kind: 'skip'; count: number }
  | { kind: 'pair'; left: DiffLine | null; right: DiffLine | null }

/** 並排配對：same 兩邊同行；連續 del 與隨後 add 逐行配對，多出的一邊留空位。 */
function pairDiffRows(lines: DiffLine[]): DiffPairRow[] {
  const rows = collapseSameLines(lines)
  const pairs: DiffPairRow[] = []
  let index = 0
  while (index < rows.length) {
    const row = rows[index]
    if (row.op === 'skip') {
      pairs.push({ kind: 'skip', count: row.count })
      index += 1
    } else if (row.op === 'same') {
      pairs.push({ kind: 'pair', left: row, right: row })
      index += 1
    } else {
      const dels: DiffLine[] = []
      const adds: DiffLine[] = []
      while (index < rows.length && rows[index].op === 'del') {
        dels.push(rows[index] as DiffLine)
        index += 1
      }
      while (index < rows.length && rows[index].op === 'add') {
        adds.push(rows[index] as DiffLine)
        index += 1
      }
      // add 在 del 之前出現（純新增塊）時上面 del 為空，配對仍成立。
      const count = Math.max(dels.length, adds.length)
      for (let i = 0; i < count; i += 1) {
        pairs.push({ kind: 'pair', left: dels[i] ?? null, right: adds[i] ?? null })
      }
    }
  }
  return pairs
}

function DiffSideCell({ line, side }: { line: DiffLine | null; side: 'left' | 'right' }) {
  if (!line) {
    return <div aria-hidden className="min-w-0 bg-admin-surface-muted/40 px-2" />
  }
  return (
    <div
      data-diff-op={line.op}
      data-diff-side={side}
      className={cn(
        'min-w-0 whitespace-pre-wrap break-words px-2',
        line.op === 'add' ? 'bg-success-muted text-success-emphasis' : null,
        line.op === 'del' ? 'bg-danger-muted text-danger-emphasis' : null,
        line.op === 'same' ? 'text-admin-muted' : null,
      )}
    >
      {/* 符号与颜色并用，不只靠颜色表达增删。 */}
      <span aria-hidden className="mr-1.5 select-none">
        {line.op === 'add' ? '+' : line.op === 'del' ? '−' : ' '}
      </span>
      {line.text}
    </div>
  )
}

function DiffLinesView({ lines, label }: { lines: DiffLine[]; label: string }) {
  const { t } = useTranslation('sites')
  const pairs = pairDiffRows(lines)
  const added = lines.filter((line) => line.op === 'add').length
  const removed = lines.filter((line) => line.op === 'del').length
  return (
    <details open={pairs.length <= MAX_OPEN_DIFF_ROWS} className="mt-1.5">
      <summary className="cursor-pointer text-v5-sm text-admin-muted">
        {t('studio.versions.diffLinesSummary', { added, removed })}
      </summary>
      <div
        role="group"
        aria-label={label}
        data-testid="studio-diff-side-by-side"
        className="mt-1 max-h-96 overflow-auto rounded border border-admin font-mono text-v5-sm leading-5"
      >
        {pairs.map((row, index) =>
          row.kind === 'skip' ? (
            <div key={index} className="px-2 text-admin-muted">
              {t('studio.versions.diffUnchangedLines', { count: row.count })}
            </div>
          ) : (
            <div key={index} className="grid grid-cols-2">
              <DiffSideCell line={row.left} side="left" />
              <DiffSideCell line={row.right} side="right" />
            </div>
          ),
        )}
      </div>
    </details>
  )
}

/** testIdPrefix：修订详情与工作副本行可同时展开，两处的字段 testid 不能撞。 */
function DiffGroupView({ group, testIdPrefix = 'studio-diff' }: { group: DiffGroup; testIdPrefix?: string }) {
  const { t } = useTranslation('sites')
  const label = t(DIFF_FIELD_LABEL_KEYS[group.key])
  if (!group.changed) {
    return (
      <div
        data-testid={`${testIdPrefix}-${group.key}`}
        data-changed="false"
        className="flex items-center justify-between gap-3 py-0.5 text-v5-sm text-admin-muted"
      >
        <span>{label}</span>
        <span>{t('studio.versions.diffNoChange')}</span>
      </div>
    )
  }
  return (
    <div
      data-testid={`${testIdPrefix}-${group.key}`}
      data-changed="true"
      className="rounded-md border border-admin bg-admin-surface px-2.5 py-2"
    >
      <div className="flex items-center justify-between gap-3 text-v5-sm">
        <span className="font-medium text-admin">{label}</span>
        <span className="rounded border border-admin px-1.5 py-px text-v5-label leading-4 text-admin">
          {t('studio.versions.diffChanged')}
        </span>
      </div>
      {group.scalar ? (
        <div className="mt-1.5 grid grid-cols-2 gap-2 font-mono text-v5-sm" data-testid="studio-diff-scalar-pair">
          <p className="min-w-0 break-words rounded bg-danger-muted px-2 py-1 text-admin-muted" title={group.scalar.fromTitle}>
            <span aria-hidden className="mr-1.5 select-none">−</span>
            {group.scalar.from}
          </p>
          <p className="min-w-0 break-words rounded bg-success-muted px-2 py-1 font-semibold text-admin" title={group.scalar.toTitle}>
            <span aria-hidden className="mr-1.5 select-none">+</span>
            {group.scalar.to}
          </p>
        </div>
      ) : null}
      {group.set ? (
        <div className="mt-1.5 grid grid-cols-2 gap-2" data-testid="studio-diff-set-pair">
          <ul className="flex min-w-0 flex-wrap content-start gap-1.5 font-mono text-v5-sm">
            {group.set.removed.map((item) => (
              <li
                key={`del-${item.text}`}
                data-diff-op="del"
                title={item.title}
                className={cn('rounded border px-1.5 py-px', removedChipClass)}
              >
                <span aria-hidden>− </span>
                {item.text}
              </li>
            ))}
          </ul>
          <ul className="flex min-w-0 flex-wrap content-start gap-1.5 font-mono text-v5-sm">
            {group.set.added.map((item) => (
              <li
                key={`add-${item.text}`}
                data-diff-op="add"
                title={item.title}
                className={cn('rounded border px-1.5 py-px', addedChipClass)}
              >
                <span aria-hidden>+ </span>
                {item.text}
              </li>
            ))}
            {group.set.reordered ? (
              <li className="rounded border border-admin px-1.5 py-px font-sans text-admin">
                {t('studio.versions.diffReordered')}
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
      {group.lines ? <DiffLinesView lines={group.lines} label={label} /> : null}
    </div>
  )
}

function SnapshotSummary({ snapshot, names }: { snapshot: AiAgentRuntimeSnapshot; names: SnapshotNames }) {
  const { t } = useTranslation('sites')
  const promptLines = splitLines(snapshot.systemPrompt)
  const firstLine = promptLines.find((line) => line.trim() !== '')
  const joined = (values: readonly string[]) => (values.length === 0 ? EMPTY_VALUE : values.join(', '))
  const joinedIds = (ids: readonly number[], map: NameMap) =>
    ids.length === 0 ? EMPTY_VALUE : ids.map((id) => labelWithId(map, id)).join(', ')
  const rows: [DiffFieldKey, string][] = [
    [
      'systemPrompt',
      firstLine
        ? `${firstLine} (${t('studio.versions.viewPromptLines', { lines: promptLines.length })})`
        : EMPTY_VALUE,
    ],
    ['temperature', showScalar(snapshot.temperature)],
    [
      'promptTemplateId',
      snapshot.promptTemplateId === null ? EMPTY_VALUE : labelWithId(names.promptTemplates, snapshot.promptTemplateId),
    ],
    ['defaultSkillIds', joined(snapshot.defaultSkillIds)],
    ['chainKeyEntryIds', joinedIds(snapshot.chainKeyEntryIds, names.modelEntries)],
    ['chainCliEntryIds', joinedIds(snapshot.chainCliEntryIds, names.modelEntries)],
    [
      'mcp',
      snapshot.mcp.serverNames.length > 0
        ? `${snapshot.mcp.mode}: ${snapshot.mcp.serverNames.join(', ')}`
        : snapshot.mcp.mode,
    ],
    ['knowledgeBaseIds', joinedIds(snapshot.knowledgeBaseIds, names.knowledgeBases)],
    ['memoryMode', snapshot.memoryMode ?? 'ON'],
    [
      'toolPermissionModes',
      joined(
        Object.entries(snapshot.toolPermissionModes ?? {})
          .filter(([, mode]) => mode !== 'RUN')
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([skillId, mode]) => `${skillId}: ${mode}`),
      ),
    ],
  ]
  return (
    <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-v5-sm xl:grid-cols-[7.5rem_minmax(0,1fr)_7.5rem_minmax(0,1fr)]">
      {rows.map(([key, value]) => (
        <Fragment key={key}>
          <dt className="text-admin-muted">{t(DIFF_FIELD_LABEL_KEYS[key])}</dt>
          <dd className="min-w-0 truncate text-admin" title={value}>
            {value}
          </dd>
        </Fragment>
      ))}
    </dl>
  )
}

type CompareMode = 'live' | 'prev' | 'working'

const compareButtonClass =
  'admin-focus-ring h-7 rounded-[var(--admin-radius-sm)] px-2.5 text-v5-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40'

/** 修訂行按鈕：390 觸控高 ≥44（min-h 蓋過 sm 固定高）。 */
const versionRowButtonClass = `${adminSecondaryButtonSmClass} max-sm:min-h-11`

/**
 * 行内详情：快照摘要 + 与 live / 上一条 / 工作副本的差异。仅在展开时挂载，因此请求也只在展开后发出；
 * 目标与对比对象的详情用同一组 queryKey，彼此并行、已缓存的不再重复请求。
 * 方向：live / 上一条为 base → 本修订（本修订相对对方多了什么）；工作副本为 本修订（base）→ 工作副本（target）。
 */
function RevisionDetailPanel({
  agentId,
  revisionNo,
  isLive,
  liveRevisionNo,
  workingCopy,
}: {
  agentId: number
  revisionNo: number
  isLive: boolean
  liveRevisionNo: number | undefined
  workingCopy: UseQueryResult<AiAgentWorkingCopySnapshot>
}) {
  const { t } = useTranslation('sites')
  const names = useSnapshotNames()
  const liveAvailable = !isLive && liveRevisionNo !== undefined
  const prevAvailable = revisionNo > 1
  // 工作副本取不到（加载中 / 请求失败）时禁用，不拿旧数据凑数。
  const workingAvailable = workingCopy.isSuccess
  const [picked, setPicked] = useState<CompareMode | null>(null)
  // 默认优先「对比 live」其次「上一条」，「对比工作副本」只在用户主动选择时出现；选择不可用时回落。
  const mode: CompareMode | null =
    picked === 'live' && liveAvailable
      ? 'live'
      : picked === 'prev' && prevAvailable
        ? 'prev'
        : picked === 'working' && workingAvailable
          ? 'working'
          : liveAvailable
            ? 'live'
            : prevAvailable
              ? 'prev'
              : null
  const baseNo = mode === 'live' ? liveRevisionNo : mode === 'prev' ? revisionNo - 1 : undefined

  const revisionQuery = useQuery(revisionDetailQuery(agentId, revisionNo))
  const baseQuery = useQuery({ ...revisionDetailQuery(agentId, baseNo ?? 0), enabled: baseNo !== undefined })

  const revision = revisionQuery.data
  const base = baseQuery.data
  const workingSnapshot = workingCopy.data?.snapshot
  const groups = useMemo(() => {
    if (!revision) return null
    // 「恢复该修订会发生什么」：base = 工作副本（现状）、target = 该修订（恢复后），与 Restore 确认框摘要同向。
    if (mode === 'working') return workingSnapshot ? diffSnapshots(workingSnapshot, revision.snapshot, names) : null
    return base ? diffSnapshots(base.snapshot, revision.snapshot, names) : null
  }, [revision, base, mode, workingSnapshot, names])

  const loading = revisionQuery.isPending || (baseNo !== undefined && baseQuery.isPending)
  const failed = revisionQuery.isError || (baseNo !== undefined && baseQuery.isError)
  const retry = () => {
    if (revisionQuery.isError) void revisionQuery.refetch()
    if (baseNo !== undefined && baseQuery.isError) void baseQuery.refetch()
  }

  const workingUnavailableHint = workingCopy.isError
    ? t('studio.versions.diffCompareWorkingUnavailable')
    : workingCopy.isPending
      ? t('studio.versions.diffCompareWorkingLoading')
      : undefined
  const compareOptions: { mode: CompareMode; available: boolean; label: string; title?: string }[] = [
    { mode: 'live', available: liveAvailable, label: t('studio.versions.diffCompareLive') },
    { mode: 'prev', available: prevAvailable, label: t('studio.versions.diffComparePrev') },
    {
      mode: 'working',
      available: workingAvailable,
      label: t('studio.versions.diffCompareWorking'),
      title: workingAvailable ? undefined : workingUnavailableHint,
    },
  ]

  return (
    <div
      id={`studio-version-detail-${revisionNo}`}
      data-testid={`studio-version-detail-${revisionNo}`}
      className="space-y-3 border-t border-admin bg-admin-surface-muted/40 px-3.5 py-3"
    >
      <div role="group" aria-label={t('studio.versions.diffCompareLabel')} className="inline-flex gap-0.5 rounded-md border border-admin p-0.5">
        {compareOptions.map((option) => (
          <button
            key={option.mode}
            type="button"
            data-testid={`studio-version-compare-${option.mode}-${revisionNo}`}
            aria-pressed={mode === option.mode}
            disabled={!option.available}
            title={option.title}
            className={cn(
              compareButtonClass,
              mode === option.mode
                ? 'bg-admin-surface-muted font-semibold text-admin admin-active-inset'
                : 'text-admin-muted hover:text-admin',
            )}
            onClick={() => setPicked(option.mode)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {workingCopy.isError ? (
        <p className="text-v5-sm text-danger-emphasis" role="status" data-testid={`studio-version-compare-working-hint-${revisionNo}`}>
          {t('studio.versions.diffCompareWorkingUnavailable')}
        </p>
      ) : null}

      {loading ? (
        <p className="flex items-center gap-2 text-v5-sm text-admin-muted" role="status" data-testid="studio-version-detail-loading">
          <Spinner />
          {t('studio.versions.viewLoading')}
        </p>
      ) : failed ? (
        <div className="flex flex-wrap items-center gap-3" role="alert" data-testid="studio-version-detail-error">
          <p className="text-v5-sm text-danger-emphasis">{t('studio.versions.viewLoadFailed')}</p>
          <button
            type="button"
            data-testid="studio-version-detail-retry"
            className={adminSecondaryButtonSmClass}
            onClick={retry}
          >
            {t('studio.versions.viewRetry')}
          </button>
        </div>
      ) : revision ? (
        <>
          <section aria-label={t('studio.versions.viewSummaryTitle')} data-testid={`studio-version-summary-${revisionNo}`}>
            <h3 className="mb-1.5 text-v5-sm font-semibold text-admin">{t('studio.versions.viewSummaryTitle')}</h3>
            <SnapshotSummary snapshot={revision.snapshot} names={names} />
          </section>
          <section aria-label={t('studio.versions.diffTitle')}>
            <h3 className="mb-1.5 text-v5-sm font-semibold text-admin">{t('studio.versions.diffTitle')}</h3>
            {groups && mode !== null ? (
              <>
                <p className="mb-1.5 text-v5-sm text-admin-muted" data-testid="studio-diff-header">
                  {mode === 'working'
                    ? t('studio.versions.diffHeaderWorking', { revision: revisionNo })
                    : t(mode === 'live' ? 'studio.versions.diffHeaderLive' : 'studio.versions.diffHeaderPrev', {
                        base: baseNo,
                        target: revisionNo,
                      })}
                </p>
                {mode === 'working' ? (
                  <p className="mb-1.5 text-v5-sm text-admin-muted" data-testid="studio-diff-direction">
                    {t('studio.versions.diffDirectionWorking', { revision: revisionNo })}
                  </p>
                ) : null}
                <div className="space-y-1.5">
                  {groups.map((group) => (
                    <DiffGroupView key={`${mode}-${baseNo ?? 'wc'}-${group.key}`} group={group} />
                  ))}
                </div>
              </>
            ) : (
              <p className="text-v5-sm text-admin-muted" role="status" data-testid="studio-diff-empty">
                {t('studio.versions.diffCompareNone')}
              </p>
            )}
          </section>
        </>
      ) : null}
    </div>
  )
}

/**
 * 工作副本行展开：base = live、target = 工作副本（即「现在 Publish 会发布什么」）。
 * 从未发布过时没有可对比的 live，只给快照摘要并明说。
 */
function WorkingCopyDiffPanel({
  agentId,
  query,
}: {
  agentId: number
  query: UseQueryResult<AiAgentWorkingCopySnapshot>
}) {
  const { t } = useTranslation('sites')
  const names = useSnapshotNames()
  const workingCopy = query.isSuccess ? query.data : undefined
  const liveNo = workingCopy?.liveRevisionNo ?? undefined
  // live 修订详情与 RevisionDetailPanel 共用 queryKey / 缓存。
  const liveQuery = useQuery({ ...revisionDetailQuery(agentId, liveNo ?? 0), enabled: liveNo !== undefined })
  const liveSnapshot = liveQuery.data?.snapshot
  const workingSnapshot = workingCopy?.snapshot
  const groups = useMemo(
    () => (liveSnapshot && workingSnapshot ? diffSnapshots(liveSnapshot, workingSnapshot, names) : null),
    [liveSnapshot, workingSnapshot, names],
  )

  const failed = query.isError || (liveNo !== undefined && liveQuery.isError)
  const retry = () => {
    if (query.isError) void query.refetch()
    if (liveNo !== undefined && liveQuery.isError) void liveQuery.refetch()
  }

  let body: ReactNode
  if (failed) {
    body = (
      <div className="flex flex-wrap items-center gap-3" role="alert" data-testid="studio-workingcopy-error">
        <p className="text-v5-sm text-danger-emphasis">{t('studio.versions.workingCopyLoadFailed')}</p>
        <button
          type="button"
          data-testid="studio-workingcopy-retry"
          className={adminSecondaryButtonSmClass}
          onClick={retry}
        >
          {t('studio.versions.viewRetry')}
        </button>
      </div>
    )
  } else if (!workingCopy || (liveNo !== undefined && !groups)) {
    body = (
      <p className="flex items-center gap-2 text-v5-sm text-admin-muted" role="status" data-testid="studio-workingcopy-loading">
        <Spinner />
        {t('studio.versions.viewLoading')}
      </p>
    )
  } else if (liveNo === undefined) {
    body = (
      <>
        <p className="text-v5-sm text-admin-muted" role="status" data-testid="studio-workingcopy-nolive">
          {t('studio.versions.workingCopyNoLive')}
        </p>
        <section aria-label={t('studio.versions.viewSummaryTitle')} data-testid="studio-workingcopy-summary">
          <h3 className="mb-1.5 text-v5-sm font-semibold text-admin">{t('studio.versions.viewSummaryTitle')}</h3>
          <SnapshotSummary snapshot={workingCopy.snapshot} names={names} />
        </section>
      </>
    )
  } else if (groups) {
    const changed = groups.some((group) => group.changed)
    body = (
      <section aria-label={t('studio.versions.diffTitle')}>
        <h3 className="mb-1.5 text-v5-sm font-semibold text-admin">{t('studio.versions.diffTitle')}</h3>
        <p className="mb-1.5 text-v5-sm text-admin-muted" data-testid="studio-workingcopy-diff-header">
          {t('studio.versions.diffHeaderPublish', { base: liveNo })}
        </p>
        {changed ? (
          <>
            <p className="mb-1.5 text-v5-sm text-admin-muted" data-testid="studio-workingcopy-diff-direction">
              {t('studio.versions.diffDirectionPublish', { base: liveNo })}
            </p>
            <div className="space-y-1.5">
              {groups.map((group) => (
                <DiffGroupView key={group.key} group={group} testIdPrefix="studio-workingcopy-diff" />
              ))}
            </div>
          </>
        ) : (
          <p className="text-v5-sm text-admin" role="status" data-testid="studio-workingcopy-diff-none">
            {t('studio.versions.workingCopyNoChanges', { base: liveNo })}
          </p>
        )}
      </section>
    )
  }

  return (
    <div
      id="studio-workingcopy-detail"
      data-testid="studio-workingcopy-detail"
      className="space-y-3 border-t border-admin px-3.5 py-3"
    >
      {body}
    </div>
  )
}

/**
 * Studio · Versions：当前工作态一行（含相对 live 的未发布改动）+ GET published-revisions。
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

  // 工作副本会随保存 / Restore / Publish / 设为线上变化：不设长缓存，每次挂载都重新取；变更处负责失效。
  const workingCopyQuery = useQuery({
    queryKey: queryKeys.sites.ai.workingCopySnapshot(site.id),
    queryFn: () => aiApi.getWorkingCopySnapshot(site.id),
    enabled: canList,
    refetchOnMount: 'always',
  })
  const [workingCopyExpanded, setWorkingCopyExpanded] = useState(false)
  const workingCopyState = workingCopyQuery.isError
    ? 'error'
    : !workingCopyQuery.isSuccess
      ? 'loading'
      : workingCopyQuery.data.liveRevisionNo === null
        ? 'never'
        : workingCopyQuery.data.unpublishedChanges
          ? 'unpublished'
          : 'synced'

  const revisions = revisionsQuery.data ?? []
  // Restore 覆盖已保存工作副本且不可撤销：点「恢复」只记目标修订并开确认框，确认后才 mutate。
  const [restoreTarget, setRestoreTarget] = useState<number | null>(null)
  // 開框即凍結前置（live + 工作副本 hash）：確認期間列表/快照刷新不靜默換值（自查 P1-2）
  const [restoreFrozen, setRestoreFrozen] = useState<{
    expectedLiveRevisionNo: number | undefined
    expectedWorkingCopyHash: string | undefined
  } | null>(null)

  // 写回的是已持久化工作副本；Prompt/链/MCP/知识订阅都可能变，整棵 agent AI 子树（含工作副本快照）+ 详情（version）一并失效。
  const restoreMutation = useMutation({
    // 前置条件取当前看到的工作副本 hash（BE-3b）：别处刚保存的改动不会被 Restore 悄悄覆盖。
    mutationFn: (vars: {
      revisionNo: number
      expectedLiveRevisionNo: number | undefined
      expectedWorkingCopyHash: string | undefined
    }) =>
      aiApi.restorePublishedRevision(site.id, vars.revisionNo, {
        expectedLiveRevisionNo: vars.expectedLiveRevisionNo,
        expectedWorkingCopyHash: vars.expectedWorkingCopyHash,
      }),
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
      if (readStaleWorkingCopy(error) !== null) {
        // 工作副本已在别处变更：整棵 AI 子树（含工作副本快照与各编辑器）刷新后再让用户决定。
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.root(site.id) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.detail(site.id) })
        toast.error(t('studio.versions.restoreStale'))
        return
      }
      const currentLive = readStaleLiveRevision(error)
      if (currentLive !== null) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.publishedRevisions(site.id) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.workingCopySnapshot(site.id) })
        toast.error(t('studio.versions.setLiveStale', { revisionNo: currentLive }))
        return
      }
      toast.error(error instanceof Error ? error.message : t('studio.versions.restoreFailed'))
    },
  })
  const restoreDisabled = hasUnsaved || restoreMutation.isPending
  const restoreTitle = hasUnsaved ? t('studio.versions.restoreDirtyHint') : t('studio.versions.restoreHint')

  // 设为线上立刻影响 Portal 用户：同样先记目标修订、开确认框，确认后才 mutate。
  // 只切指针、不动工作副本，所以 dirty 不禁用（与「恢复」相反）。
  const [setLiveTarget, setSetLiveTarget] = useState<number | null>(null)
  const [setLiveFrozenExpectedLive, setSetLiveFrozenExpectedLive] = useState<number | undefined>(undefined)
  const liveRevisionNo = revisions.find((item) => item.live)?.revisionNo
  // 一次只展开一条；详情组件在展开时才挂载，请求随之发出。
  const [expandedNo, setExpandedNo] = useState<number | null>(null)
  // 确认框里的变化摘要只读缓存：用户看过详情（目标与对比对象都已加载）才有，不为此额外发请求。
  const setLiveDiffSummary = (() => {
    if (setLiveTarget === null || liveRevisionNo === undefined) return null
    const target = queryClient.getQueryData<AiAgentPublishedRevisionDetail>(
      queryKeys.sites.ai.publishedRevision(site.id, setLiveTarget),
    )
    const live = queryClient.getQueryData<AiAgentPublishedRevisionDetail>(
      queryKeys.sites.ai.publishedRevision(site.id, liveRevisionNo),
    )
    return target && live ? describeChanges(diffSnapshots(live.snapshot, target.snapshot), t) : null
  })()
  // 恢复确认框同理，沿用同一套 describeChanges；方向与「对比工作副本」一致：base = 工作副本、target = 该修订（恢复后）。
  const restoreDiffSummary = (() => {
    if (restoreTarget === null || !workingCopyQuery.isSuccess) return null
    const revision = queryClient.getQueryData<AiAgentPublishedRevisionDetail>(
      queryKeys.sites.ai.publishedRevision(site.id, restoreTarget),
    )
    return revision ? describeChanges(diffSnapshots(workingCopyQuery.data.snapshot, revision.snapshot), t) : null
  })()
  const setLiveMutation = useMutation({
    // 前置条件取列表里看到的 live（BE-3b）：别处已切换 / 发布时服务端 409 + 当前值，不会把别人的切换悄悄覆盖。
    mutationFn: (vars: { revisionNo: number; expectedLiveRevisionNo: number | undefined }) =>
      aiApi.setLiveRevision(site.id, vars.revisionNo, {
        expectedLiveRevisionNo: vars.expectedLiveRevisionNo,
      }),
    meta: { skipGlobalErrorToast: true },
    onSettled: () => setSetLiveTarget(null),
    onSuccess: (detail) => {
      toast.success(t('studio.versions.setLiveSuccess', { revisionNo: detail.revisionNo }))
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.publishedRevisions(site.id) })
      // live 变了：工作副本相对 live 的判定也要重算。
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.workingCopySnapshot(site.id) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.sites.detail(site.id) })
    },
    onError: (error: unknown) => {
      const currentLive = readStaleLiveRevision(error)
      if (currentLive !== null) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.publishedRevisions(site.id) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.workingCopySnapshot(site.id) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.detail(site.id) })
        toast.error(
          currentLive === 0
            ? t('studio.versions.setLiveStaleNone')
            : t('studio.versions.setLiveStale', { revisionNo: currentLive }),
        )
        return
      }
      if (isApiError(error) && (error.status === 409 || error.status === 404)) {
        // 列表可能已过期（别处已切换 / 修订已不在）：先刷新再如实提示。
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.publishedRevisions(site.id) })
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites.ai.workingCopySnapshot(site.id) })
        toast.error(t(error.status === 409 ? 'studio.versions.setLiveAlready' : 'studio.versions.setLiveNotFound'))
        return
      }
      toast.error(error instanceof Error ? error.message : t('studio.versions.setLiveFailed'))
    },
  })

  return (
    // G3-C：去掉 704 上限，Diff 並排占滿主區。
    <section className="w-full min-w-0" data-testid="studio-versions-pane">
      <header className="mb-3">
        <h2 className="text-v5-title font-semibold tracking-[-0.25px] text-admin">{t('studio.versions.title')}</h2>
      </header>

      <div className="overflow-hidden rounded-md border border-admin" role="list" aria-label={t('studio.versions.listLabel')}>
        <div
          role="listitem"
          data-testid="studio-version-current"
          className="border-b border-admin bg-admin-surface-muted last:border-b-0"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-[11px]">
            <span className="font-mono text-v5-sm text-admin">v{site.version}</span>
            <span className="text-v5-base text-admin">
              {hasUnsaved ? t('studio.versions.draftLabel') : t('studio.versions.savedLabel')}
            </span>
            <span
              className={cn(
                'rounded border px-1.5 py-px text-v5-label leading-4',
                hasUnsaved ? 'border-admin text-admin-muted' : 'border-foreground/35 text-admin',
              )}
            >
              {hasUnsaved ? t('studio.versions.badgeEditing') : t('studio.versions.badgeCurrent')}
            </span>
            {canList ? (
              <>
                <span
                  role="status"
                  data-testid="studio-workingcopy-status"
                  data-state={workingCopyState}
                  className={cn(
                    'ml-auto text-v5-sm',
                    workingCopyState === 'error' ? 'text-danger-emphasis' : null,
                    workingCopyState === 'unpublished' ? 'font-medium text-admin' : null,
                    workingCopyState === 'loading' || workingCopyState === 'synced' || workingCopyState === 'never'
                      ? 'text-admin-muted'
                      : null,
                  )}
                >
                  {workingCopyState === 'error'
                    ? t('studio.versions.workingCopyStatusFailed')
                    : workingCopyState === 'loading'
                      ? t('studio.versions.workingCopyChecking')
                      : workingCopyState === 'never'
                        ? t('studio.versions.workingCopyNeverPublished')
                        : workingCopyState === 'synced'
                          ? t('studio.versions.workingCopySynced')
                          : t('studio.versions.workingCopyUnpublished', {
                              revisionNo: workingCopyQuery.data?.liveRevisionNo,
                            })}
                </span>
                <button
                  type="button"
                  data-testid="studio-workingcopy-view"
                  aria-expanded={workingCopyExpanded}
                  aria-controls="studio-workingcopy-detail"
                  className={versionRowButtonClass}
                  onClick={() => setWorkingCopyExpanded((value) => !value)}
                >
                  {workingCopyExpanded ? t('studio.versions.workingCopyHide') : t('studio.versions.workingCopyView')}
                </button>
              </>
            ) : null}
          </div>
          {canList && workingCopyExpanded ? (
            <WorkingCopyDiffPanel agentId={site.id} query={workingCopyQuery} />
          ) : null}
        </div>

        {revisionsQuery.isPending && canList ? (
          <p className="px-3.5 py-2.5 text-v5-sm text-admin-muted" role="status">
            {t('studio.versions.loading')}
          </p>
        ) : null}

        {revisionsQuery.isError ? (
          <p className="px-3.5 py-2.5 text-v5-sm text-danger-emphasis" role="alert">
            {t('studio.versions.loadFailed')}
          </p>
        ) : null}

        {!revisionsQuery.isPending && !revisionsQuery.isError && revisions.length === 0 ? (
          <p
            className="px-3.5 py-2.5 text-v5-sm text-admin-muted"
            role="status"
            data-testid="studio-versions-empty"
          >
            {t('studio.versions.emptyPublished')}
          </p>
        ) : null}

        {revisions.map((item) => {
          const expanded = expandedNo === item.revisionNo
          return (
            <div
              key={item.revisionNo}
              role="listitem"
              data-testid={`studio-version-published-${item.revisionNo}`}
              data-revision-no={item.revisionNo}
              data-live={item.live ? 'true' : 'false'}
              className="border-b border-admin last:border-b-0"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-[11px]">
                <span className="font-mono text-v5-sm text-admin">r{item.revisionNo}</span>
                <span className="text-v5-base text-admin">{t('studio.versions.publishedLabel')}</span>
                {item.live ? (
                  <span className="rounded border border-foreground/35 px-1.5 py-px text-v5-label leading-4 text-admin">
                    {t('studio.versions.badgeLive')}
                  </span>
                ) : null}
                <span className="ml-auto text-v5-sm text-admin-muted">{formatPublishedAt(item.publishedAt)}</span>
                <button
                  type="button"
                  data-testid={`studio-version-view-${item.revisionNo}`}
                  aria-expanded={expanded}
                  aria-controls={`studio-version-detail-${item.revisionNo}`}
                  className={versionRowButtonClass}
                  onClick={() => setExpandedNo(expanded ? null : item.revisionNo)}
                >
                  {expanded ? t('studio.versions.viewHide') : t('studio.versions.view')}
                </button>
                {canUpdate ? (
                  <button
                    type="button"
                    data-testid={`studio-version-restore-${item.revisionNo}`}
                    disabled={restoreDisabled}
                    aria-disabled={restoreDisabled}
                    title={restoreTitle}
                    className={versionRowButtonClass}
                    onClick={() => {
                      if (restoreDisabled) return
                      setRestoreFrozen({
                        expectedLiveRevisionNo: toExpectedLiveRevisionNo(
                          liveRevisionNo,
                          revisionsQuery.isSuccess,
                        ),
                        expectedWorkingCopyHash: workingCopyQuery.isSuccess
                          ? workingCopyQuery.data.contentHash
                          : undefined,
                      })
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
                    className={versionRowButtonClass}
                    onClick={() => {
                      setSetLiveFrozenExpectedLive(
                        toExpectedLiveRevisionNo(liveRevisionNo, revisionsQuery.isSuccess),
                      )
                      setSetLiveTarget(item.revisionNo)
                    }}
                  >
                    {t('studio.versions.setLive')}
                  </button>
                ) : null}
              </div>
              {expanded ? (
                <RevisionDetailPanel
                  agentId={site.id}
                  revisionNo={item.revisionNo}
                  isLive={item.live}
                  liveRevisionNo={liveRevisionNo}
                  workingCopy={workingCopyQuery}
                />
              ) : null}
            </div>
          )
        })}
      </div>

      <p
        role="note"
        className="mt-2.5 rounded-md border border-dashed border-admin bg-admin-surface-muted/50 px-2.5 py-2 text-v5-sm leading-5 text-admin-muted"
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
          <p className="text-v5-base text-admin" data-testid="studio-restore-confirm-body">
            {t('studio.versions.restoreConfirmBody', { revisionNo: restoreTarget })}
          </p>
          {restoreDiffSummary !== null ? (
            <p className="text-v5-sm text-admin-muted" data-testid="studio-restore-confirm-diff">
              {t('studio.versions.diffRestoreSummary', { revisionNo: restoreTarget, summary: restoreDiffSummary })}
            </p>
          ) : null}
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
              onClick={() =>
                restoreMutation.mutate({
                  revisionNo: restoreTarget,
                  expectedLiveRevisionNo: restoreFrozen?.expectedLiveRevisionNo,
                  expectedWorkingCopyHash: restoreFrozen?.expectedWorkingCopyHash,
                })
              }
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
          <p className="text-v5-base text-admin" data-testid="studio-setlive-confirm-body">
            {t('studio.versions.setLiveConfirmBody', {
              revisionNo: setLiveTarget,
              currentRevisionNo: setLiveFrozenExpectedLive ?? liveRevisionNo ?? '—',
            })}
          </p>
          {setLiveDiffSummary !== null && liveRevisionNo !== undefined ? (
            <p className="text-v5-sm text-admin-muted" data-testid="studio-setlive-confirm-diff">
              {t('studio.versions.setLiveConfirmDiff', { liveRevisionNo, summary: setLiveDiffSummary })}
            </p>
          ) : (
            <p className="text-v5-sm text-admin-muted" data-testid="studio-setlive-confirm-diff-unavailable">
              {t('studio.versions.setLiveDiffUnavailable')}
            </p>
          )}
          <p className="text-v5-sm text-admin-muted" data-testid="studio-setlive-probe-note">
            {t('studio.versions.setLiveProbeNote')}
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
              onClick={() =>
                setLiveMutation.mutate({
                  revisionNo: setLiveTarget,
                  expectedLiveRevisionNo: setLiveFrozenExpectedLive,
                })
              }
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
