import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { Fragment, useMemo, useState, useSyncExternalStore } from 'react'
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
import type { AiAgentPublishedRevisionDetail, AiAgentRuntimeSnapshot } from '@/types/ai'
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

const DIFF_FIELD_LABEL_KEYS = {
  systemPrompt: 'studio.versions.diffFieldPrompt',
  temperature: 'studio.versions.diffFieldTemperature',
  promptTemplateId: 'studio.versions.diffFieldTemplate',
  defaultSkillIds: 'studio.versions.diffFieldSkills',
  chainKeyEntryIds: 'studio.versions.diffFieldChainKey',
  chainCliEntryIds: 'studio.versions.diffFieldChainCli',
  mcp: 'studio.versions.diffFieldMcp',
  knowledgeBaseIds: 'studio.versions.diffFieldKnowledge',
} as const

type DiffFieldKey = keyof typeof DIFF_FIELD_LABEL_KEYS

interface DiffLine {
  op: 'add' | 'del' | 'same'
  text: string
}

/** 只有真有变化的部分才会出现；三者都缺省 = 该字段无变化。 */
interface DiffGroup {
  key: DiffFieldKey
  changed: boolean
  scalar?: { from: string; to: string }
  set?: { added: string[]; removed: string[]; reordered: boolean }
  lines?: DiffLine[]
}

const EMPTY_VALUE = '—'
// 超过该规模的 LCS 表不再构建，退化为整段删除 + 整段新增，避免超长 Prompt 卡住渲染。
const MAX_LCS_CELLS = 250_000
const MAX_OPEN_DIFF_ROWS = 40

function showScalar(value: string | number | null) {
  return value === null ? EMPTY_VALUE : String(value)
}

function splitLines(text: string | null) {
  return text ? text.split(/\r?\n/) : []
}

/** 行级差异：先裁掉公共头尾，中间段做 LCS。 */
function diffLines(base: string[], target: string[]): DiffLine[] {
  let head = 0
  while (head < base.length && head < target.length && base[head] === target[head]) head++
  let tail = 0
  while (
    tail < base.length - head &&
    tail < target.length - head &&
    base[base.length - 1 - tail] === target[target.length - 1 - tail]
  ) {
    tail++
  }
  const a = base.slice(head, base.length - tail)
  const b = target.slice(head, target.length - tail)

  const middle: DiffLine[] = []
  if (a.length * b.length > MAX_LCS_CELLS) {
    middle.push(...a.map((text): DiffLine => ({ op: 'del', text })), ...b.map((text): DiffLine => ({ op: 'add', text })))
  } else {
    const lcs = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1))
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        middle.push({ op: 'same', text: a[i] })
        i++
        j++
      } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
        middle.push({ op: 'del', text: a[i++] })
      } else {
        middle.push({ op: 'add', text: b[j++] })
      }
    }
    while (i < a.length) middle.push({ op: 'del', text: a[i++] })
    while (j < b.length) middle.push({ op: 'add', text: b[j++] })
  }

  return [
    ...base.slice(0, head).map((text): DiffLine => ({ op: 'same', text })),
    ...middle,
    ...base.slice(base.length - tail).map((text): DiffLine => ({ op: 'same', text })),
  ]
}

function diffSet(base: readonly (string | number)[], target: readonly (string | number)[], format: (v: string) => string) {
  const baseSet = new Set(base.map(String))
  const targetSet = new Set(target.map(String))
  const added = [...targetSet].filter((v) => !baseSet.has(v)).map(format)
  const removed = [...baseSet].filter((v) => !targetSet.has(v)).map(format)
  // 集合相同但顺序不同（链的顺序有语义）：单独标出，不能当作「无变化」。
  const reordered = added.length === 0 && removed.length === 0 && base.join(',') !== target.join(',')
  return added.length > 0 || removed.length > 0 || reordered ? { added, removed, reordered } : undefined
}

function diffScalar(from: string, to: string) {
  return from === to ? undefined : { from, to }
}

function diffGroup(key: DiffFieldKey, parts: Pick<DiffGroup, 'scalar' | 'set' | 'lines'>): DiffGroup {
  return { key, changed: Boolean(parts.scalar || parts.set || parts.lines), ...parts }
}

/** 两份修订快照的按字段分组差异；约定 base 为「旧」、target 为「新」。 */
function diffSnapshots(base: AiAgentRuntimeSnapshot, target: AiAgentRuntimeSnapshot): DiffGroup[] {
  const promptLines = diffLines(splitLines(base.systemPrompt), splitLines(target.systemPrompt))
  const asId = (v: string) => `#${v}`
  return [
    diffGroup('systemPrompt', { lines: promptLines.some((line) => line.op !== 'same') ? promptLines : undefined }),
    diffGroup('temperature', { scalar: diffScalar(showScalar(base.temperature), showScalar(target.temperature)) }),
    diffGroup('promptTemplateId', {
      scalar: diffScalar(showScalar(base.promptTemplateId), showScalar(target.promptTemplateId)),
    }),
    diffGroup('defaultSkillIds', { set: diffSet(base.defaultSkillIds, target.defaultSkillIds, String) }),
    diffGroup('chainKeyEntryIds', { set: diffSet(base.chainKeyEntryIds, target.chainKeyEntryIds, asId) }),
    diffGroup('chainCliEntryIds', { set: diffSet(base.chainCliEntryIds, target.chainCliEntryIds, asId) }),
    diffGroup('mcp', {
      scalar: diffScalar(base.mcp.mode, target.mcp.mode),
      set: diffSet(base.mcp.serverNames, target.mcp.serverNames, String),
    }),
    diffGroup('knowledgeBaseIds', { set: diffSet(base.knowledgeBaseIds, target.knowledgeBaseIds, asId) }),
  ]
}

/** 「Prompt 变更、技能 +2」式一行摘要；供「设为线上」确认框使用。 */
function describeChanges(groups: DiffGroup[], t: TFunction) {
  const parts = groups
    .filter((group) => group.changed)
    .map((group) => {
      const field = t(DIFF_FIELD_LABEL_KEYS[group.key])
      const set = group.set
      if (set && !group.scalar && !group.lines && set.added.length + set.removed.length > 0) {
        const counts = [
          set.added.length > 0 ? `+${set.added.length}` : '',
          set.removed.length > 0 ? `−${set.removed.length}` : '',
        ]
          .filter(Boolean)
          .join(' ')
        return t('studio.versions.diffSummaryCounts', { field, counts })
      }
      return t('studio.versions.diffSummaryChanged', { field })
    })
  return parts.length === 0
    ? t('studio.versions.diffSummaryNone')
    : parts.join(t('studio.versions.diffSummarySeparator'))
}

type DiffRow = DiffLine | { op: 'skip'; count: number }

/** 长段无变化行折叠成一行「N 行未变」，变化行上下各留 1 行上下文。 */
function collapseSameLines(lines: DiffLine[], context = 1): DiffRow[] {
  const keep = lines.map(
    (line, i) =>
      line.op !== 'same' ||
      lines.slice(Math.max(0, i - context), i + context + 1).some((near) => near.op !== 'same'),
  )
  const rows: DiffRow[] = []
  let skipped = 0
  lines.forEach((line, i) => {
    if (keep[i]) {
      if (skipped > 0) rows.push({ op: 'skip', count: skipped })
      skipped = 0
      rows.push(line)
    } else {
      skipped++
    }
  })
  if (skipped > 0) rows.push({ op: 'skip', count: skipped })
  return rows
}

// 修订快照写入后不可变；live 指针变化由列表失效驱动，所以详情可长期复用缓存。
function revisionDetailQuery(agentId: number, revisionNo: number) {
  return {
    queryKey: queryKeys.sites.ai.publishedRevision(agentId, revisionNo),
    queryFn: () => aiApi.getPublishedRevision(agentId, revisionNo),
    staleTime: Infinity,
  }
}

const addedChipClass = 'border-success/35 bg-success-muted text-success-emphasis'
const removedChipClass = 'border-danger/35 bg-danger-muted text-danger-emphasis'

function DiffLinesView({ lines, label }: { lines: DiffLine[]; label: string }) {
  const { t } = useTranslation('sites')
  const rows = collapseSameLines(lines)
  const added = lines.filter((line) => line.op === 'add').length
  const removed = lines.filter((line) => line.op === 'del').length
  return (
    <details open={rows.length <= MAX_OPEN_DIFF_ROWS} className="mt-1.5">
      <summary className="cursor-pointer text-xs text-admin-muted">
        {t('studio.versions.diffLinesSummary', { added, removed })}
      </summary>
      <div
        role="group"
        aria-label={label}
        className="mt-1 max-h-64 overflow-auto rounded border border-admin font-mono text-xs leading-5"
      >
        {rows.map((row, index) =>
          row.op === 'skip' ? (
            <div key={index} className="px-2 text-admin-muted">
              {t('studio.versions.diffUnchangedLines', { count: row.count })}
            </div>
          ) : (
            <div
              key={index}
              data-diff-op={row.op}
              className={cn(
                'whitespace-pre-wrap break-words px-2',
                row.op === 'add' ? 'bg-success-muted text-success-emphasis' : null,
                row.op === 'del' ? 'bg-danger-muted text-danger-emphasis' : null,
                row.op === 'same' ? 'text-admin-muted' : null,
              )}
            >
              {/* 符号与颜色并用，不只靠颜色表达增删。 */}
              <span aria-hidden className="mr-1.5 select-none">
                {row.op === 'add' ? '+' : row.op === 'del' ? '−' : ' '}
              </span>
              {row.text}
            </div>
          ),
        )}
      </div>
    </details>
  )
}

function DiffGroupView({ group }: { group: DiffGroup }) {
  const { t } = useTranslation('sites')
  const label = t(DIFF_FIELD_LABEL_KEYS[group.key])
  if (!group.changed) {
    return (
      <div
        data-testid={`studio-diff-${group.key}`}
        data-changed="false"
        className="flex items-center justify-between gap-3 py-0.5 text-xs text-admin-muted"
      >
        <span>{label}</span>
        <span>{t('studio.versions.diffNoChange')}</span>
      </div>
    )
  }
  return (
    <div
      data-testid={`studio-diff-${group.key}`}
      data-changed="true"
      className="rounded-md border border-admin bg-admin-surface px-2.5 py-2"
    >
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-admin">{label}</span>
        <span className="rounded border border-admin px-1.5 py-px text-[10.5px] leading-4 text-admin">
          {t('studio.versions.diffChanged')}
        </span>
      </div>
      {group.scalar ? (
        <p className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-xs">
          <span className="text-admin-muted">{group.scalar.from}</span>
          <span aria-hidden className="text-admin-muted">
            →
          </span>
          <span className="font-semibold text-admin">{group.scalar.to}</span>
        </p>
      ) : null}
      {group.set ? (
        <ul className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-xs">
          {group.set.added.map((item) => (
            <li key={`add-${item}`} data-diff-op="add" className={cn('rounded border px-1.5 py-px', addedChipClass)}>
              <span aria-hidden>+ </span>
              {item}
            </li>
          ))}
          {group.set.removed.map((item) => (
            <li key={`del-${item}`} data-diff-op="del" className={cn('rounded border px-1.5 py-px', removedChipClass)}>
              <span aria-hidden>− </span>
              {item}
            </li>
          ))}
          {group.set.reordered ? (
            <li className="rounded border border-admin px-1.5 py-px font-sans text-admin">
              {t('studio.versions.diffReordered')}
            </li>
          ) : null}
        </ul>
      ) : null}
      {group.lines ? <DiffLinesView lines={group.lines} label={label} /> : null}
    </div>
  )
}

function SnapshotSummary({ snapshot }: { snapshot: AiAgentRuntimeSnapshot }) {
  const { t } = useTranslation('sites')
  const promptLines = splitLines(snapshot.systemPrompt)
  const firstLine = promptLines.find((line) => line.trim() !== '')
  const joined = (values: readonly (string | number)[], prefix = '') =>
    values.length === 0 ? EMPTY_VALUE : values.map((v) => `${prefix}${v}`).join(', ')
  const rows: [DiffFieldKey, string][] = [
    [
      'systemPrompt',
      firstLine
        ? `${firstLine} (${t('studio.versions.viewPromptLines', { lines: promptLines.length })})`
        : EMPTY_VALUE,
    ],
    ['temperature', showScalar(snapshot.temperature)],
    ['promptTemplateId', snapshot.promptTemplateId === null ? EMPTY_VALUE : `#${snapshot.promptTemplateId}`],
    ['defaultSkillIds', joined(snapshot.defaultSkillIds)],
    ['chainKeyEntryIds', joined(snapshot.chainKeyEntryIds, '#')],
    ['chainCliEntryIds', joined(snapshot.chainCliEntryIds, '#')],
    [
      'mcp',
      snapshot.mcp.serverNames.length > 0
        ? `${snapshot.mcp.mode}: ${snapshot.mcp.serverNames.join(', ')}`
        : snapshot.mcp.mode,
    ],
    ['knowledgeBaseIds', joined(snapshot.knowledgeBaseIds, '#')],
  ]
  return (
    <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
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

type CompareMode = 'live' | 'prev'

const compareButtonClass =
  'admin-focus-ring h-7 rounded-[var(--admin-radius-sm)] px-2.5 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40'

/**
 * 行内详情：快照摘要 + 与 live / 上一条的差异。仅在展开时挂载，因此请求也只在展开后发出；
 * 目标与对比对象的详情用同一组 queryKey，彼此并行、已缓存的不再重复请求。
 */
function RevisionDetailPanel({
  agentId,
  revisionNo,
  isLive,
  liveRevisionNo,
}: {
  agentId: number
  revisionNo: number
  isLive: boolean
  liveRevisionNo: number | undefined
}) {
  const { t } = useTranslation('sites')
  const liveAvailable = !isLive && liveRevisionNo !== undefined
  const prevAvailable = revisionNo > 1
  const [picked, setPicked] = useState<CompareMode | null>(null)
  // 默认优先「对比 live」；用户选择不可用（如目标已是 live）时回落到另一个。
  const mode: CompareMode | null =
    picked === 'live' && liveAvailable
      ? 'live'
      : picked === 'prev' && prevAvailable
        ? 'prev'
        : liveAvailable
          ? 'live'
          : prevAvailable
            ? 'prev'
            : null
  const baseNo = mode === 'live' ? liveRevisionNo : mode === 'prev' ? revisionNo - 1 : undefined

  const targetQuery = useQuery(revisionDetailQuery(agentId, revisionNo))
  const baseQuery = useQuery({ ...revisionDetailQuery(agentId, baseNo ?? 0), enabled: baseNo !== undefined })

  const target = targetQuery.data
  const base = baseQuery.data
  const groups = useMemo(
    () => (target && base ? diffSnapshots(base.snapshot, target.snapshot) : null),
    [target, base],
  )

  const loading = targetQuery.isPending || (baseNo !== undefined && baseQuery.isPending)
  const failed = targetQuery.isError || (baseNo !== undefined && baseQuery.isError)
  const retry = () => {
    if (targetQuery.isError) void targetQuery.refetch()
    if (baseNo !== undefined && baseQuery.isError) void baseQuery.refetch()
  }

  const compareOptions: { mode: CompareMode; available: boolean; label: string }[] = [
    { mode: 'live', available: liveAvailable, label: t('studio.versions.diffCompareLive') },
    { mode: 'prev', available: prevAvailable, label: t('studio.versions.diffComparePrev') },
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

      {loading ? (
        <p className="flex items-center gap-2 text-xs text-admin-muted" role="status" data-testid="studio-version-detail-loading">
          <Spinner />
          {t('studio.versions.viewLoading')}
        </p>
      ) : failed ? (
        <div className="flex flex-wrap items-center gap-3" role="alert" data-testid="studio-version-detail-error">
          <p className="text-xs text-danger-emphasis">{t('studio.versions.viewLoadFailed')}</p>
          <button
            type="button"
            data-testid="studio-version-detail-retry"
            className={adminSecondaryButtonSmClass}
            onClick={retry}
          >
            {t('studio.versions.viewRetry')}
          </button>
        </div>
      ) : target ? (
        <>
          <section aria-label={t('studio.versions.viewSummaryTitle')} data-testid={`studio-version-summary-${revisionNo}`}>
            <h3 className="mb-1.5 text-xs font-semibold text-admin">{t('studio.versions.viewSummaryTitle')}</h3>
            <SnapshotSummary snapshot={target.snapshot} />
          </section>
          <section aria-label={t('studio.versions.diffTitle')}>
            <h3 className="mb-1.5 text-xs font-semibold text-admin">{t('studio.versions.diffTitle')}</h3>
            {groups && baseNo !== undefined ? (
              <>
                <p className="mb-1.5 text-xs text-admin-muted" data-testid="studio-diff-header">
                  {t(mode === 'live' ? 'studio.versions.diffHeaderLive' : 'studio.versions.diffHeaderPrev', {
                    base: baseNo,
                    target: revisionNo,
                  })}
                </p>
                <div className="space-y-1.5">
                  {groups.map((group) => (
                    <DiffGroupView key={`${baseNo}-${group.key}`} group={group} />
                  ))}
                </div>
              </>
            ) : (
              <p className="text-xs text-admin-muted" role="status" data-testid="studio-diff-empty">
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
  // 一次只展开一条；详情组件在展开时才挂载，请求随之发出。
  const [expandedNo, setExpandedNo] = useState<number | null>(null)
  // 确认框里的变化摘要只读缓存：用户看过详情（目标与 live 都已加载）才有，不为此额外发请求。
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
              <div className="flex items-center gap-3 px-3.5 py-[11px]">
                <span className="font-mono text-xs text-admin">r{item.revisionNo}</span>
                <span className="text-sm text-admin">{t('studio.versions.publishedLabel')}</span>
                {item.live ? (
                  <span className="rounded border border-foreground/35 px-1.5 py-px text-[10.5px] leading-4 text-admin">
                    {t('studio.versions.badgeLive')}
                  </span>
                ) : null}
                <span className="ml-auto text-xs text-admin-muted">{formatPublishedAt(item.publishedAt)}</span>
                <button
                  type="button"
                  data-testid={`studio-version-view-${item.revisionNo}`}
                  aria-expanded={expanded}
                  aria-controls={`studio-version-detail-${item.revisionNo}`}
                  className={adminSecondaryButtonSmClass}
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
              {expanded ? (
                <RevisionDetailPanel
                  agentId={site.id}
                  revisionNo={item.revisionNo}
                  isLive={item.live}
                  liveRevisionNo={liveRevisionNo}
                />
              ) : null}
            </div>
          )
        })}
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
          {setLiveDiffSummary !== null && liveRevisionNo !== undefined ? (
            <p className="text-xs text-admin-muted" data-testid="studio-setlive-confirm-diff">
              {t('studio.versions.setLiveConfirmDiff', { liveRevisionNo, summary: setLiveDiffSummary })}
            </p>
          ) : null}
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
