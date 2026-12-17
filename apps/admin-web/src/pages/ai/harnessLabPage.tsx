import { useQuery } from '@tanstack/react-query'
import { AlertCircle } from 'lucide-react'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'

import { aiApi } from '@/api/apps/aiApi'
import {
  AdminPageHeader,
  DataTable,
  FilterTabs,
  FormDialog,
  SearchToolbar,
  StatusTag,
  type DataTableColumn,
} from '@/components/admin'
import { adminFilterFieldClass, adminSecondaryButtonSmClass } from '@/components/admin/controls'
import { Select } from '@/components/admin/select'
import type {
  AiEvalReportDetail,
  AiExperimentSummaryDetail,
  AiHarnessLabReportItem,
  AiHarnessLabReportKind,
  AiRescoreReportDetail,
} from '@/types/ai'
import { cn } from '@/lib/cn'
import { queryKeys } from '@/utils/http/queryKeys'

import {
  EvalReportDetail,
  ExperimentSummaryDetail as ExperimentDetail,
  RawJsonBlock,
  RescoreReportDetail,
} from './harnessLabDetail'

type LabTab = 'evals' | 'experiments'
type EvalKindFilter = 'ALL' | 'eval' | 'rescore'

/** 评测对比列：一列一个指标（headline 键），值为 0–1 比例。 */
const EVAL_METRICS = [
  { key: 'passed', label: 'harnessLab.metricPassed' },
  { key: 'refusal_correct', label: 'harnessLab.metricRefusalCorrect' },
  { key: 'retrieval_hit', label: 'harnessLab.metricRetrievalHit' },
  { key: 'citation_precision', label: 'harnessLab.metricCitationPrecision' },
  { key: 'keyword_coverage', label: 'harnessLab.metricKeywordCoverage' },
] as const

const BASELINE_ARM = 'baseline'

function asRatio(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function formatPercent(value: number | null): string {
  return value == null ? '—' : (value * 100).toFixed(1) + '%'
}

function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function sortByGeneratedAtDesc(items: AiHarnessLabReportItem[]): AiHarnessLabReportItem[] {
  return [...items].sort((a, b) => {
    const left = Date.parse(a.generatedAt)
    const right = Date.parse(b.generatedAt)
    if (Number.isNaN(left) && Number.isNaN(right)) return a.name.localeCompare(b.name)
    if (Number.isNaN(left)) return 1
    if (Number.isNaN(right)) return -1
    return right - left
  })
}

function KindBadge({ kind }: { kind: AiHarnessLabReportKind }) {
  const { t } = useTranslation('aiAdmin')
  if (kind === 'eval') return <StatusTag status="EVAL" tone="active" label={t('harnessLab.kindEval')} />
  if (kind === 'rescore') return <StatusTag status="RESCORE" tone="info" label={t('harnessLab.rescoreBadge')} />
  if (kind === 'experiment') {
    return <StatusTag status="EXPERIMENT" tone="neutral" label={t('harnessLab.kindExperiment')} />
  }
  return <StatusTag status={kind.toUpperCase()} tone="neutral" label={kind} />
}

/**
 * 指标格：值 + 相对基线的差（百分点）。任一侧缺失就只显示值（缺值为「—」），不编造差值。
 * 正差 success、负差 danger、零差 tertiary；数字等宽，右对齐便于纵向比较。
 */
function MetricCell({ value, baseline, testId }: { value: number | null; baseline?: number | null; testId?: string }) {
  const delta = value != null && baseline != null ? (value - baseline) * 100 : null
  return (
    <span className="inline-flex items-baseline justify-end gap-1.5 tabular-nums" data-testid={testId}>
      <span className={value == null ? 'text-v5-tertiary' : 'text-v5-text'}>{formatPercent(value)}</span>
      {delta != null ? (
        <span
          data-testid="lab-delta"
          className={cn(
            'text-v5-sm',
            Math.abs(delta) < 0.05 ? 'text-v5-tertiary' : delta > 0 ? 'text-success-emphasis' : 'text-danger-emphasis',
          )}
        >
          {Math.abs(delta) < 0.05 ? '±0' : (delta > 0 ? '+' : '−') + Math.abs(delta).toFixed(1)}
        </span>
      ) : null}
    </span>
  )
}

/**
 * 「实验与评测」页（Issue #276；V5 2.5 Langfuse 式对比表）：只读分析 agent-services 本地
 * evals/reports。评测页签一列一个指标，差值相对「同模型上一份评测」；三臂实验页签一列一臂，
 * 差值相对 baseline 臂。页签 / 子类 / 模型 / 搜索 / 选中报告都写 URL（replace），刷新与分享可还原；
 * 详情在右侧 560 SidePeek。本页不触发运行、不做 apply / rollback / 删除或生产采纳。
 */
export function AiHarnessLabPage() {
  const { t } = useTranslation('aiAdmin')
  const [params, setParams] = useSearchParams()
  const tab: LabTab = params.get('tab') === 'experiments' ? 'experiments' : 'evals'
  const kindParam = params.get('kind')
  const evalKind: EvalKindFilter = kindParam === 'eval' || kindParam === 'rescore' ? kindParam : 'ALL'
  const modelFilter = params.get('model') || 'ALL'
  const query = params.get('q') ?? ''
  const selectedName = params.get('report')
  const tableRef = useRef<HTMLDivElement>(null)
  const lastReportRef = useRef<string | null>(selectedName)
  useEffect(() => {
    if (selectedName) lastReportRef.current = selectedName
  }, [selectedName])

  // 以地址栏当前值为底再改：SearchToolbar 的防抖回调可能握着旧渲染的 setParams，
  // 用它自带的 prev 会把刚切换的 kind / model 冲掉（e2e 21 在负载下复现过）。
  const patch = (next: Record<string, string | null>) =>
    setParams(
      () => {
        const out = new URLSearchParams(window.location.search)
        for (const [key, value] of Object.entries(next)) {
          if (value == null || value === '') out.delete(key)
          else out.set(key, value)
        }
        return out
      },
      { replace: true },
    )

  const listQuery = useQuery({
    queryKey: queryKeys.ai.harnessLabReports,
    queryFn: () => aiApi.getHarnessLabReports(),
  })

  const reports = useMemo(() => listQuery.data?.reports ?? [], [listQuery.data])
  const evalItems = useMemo(
    () => sortByGeneratedAtDesc(reports.filter((item) => item.kind === 'eval' || item.kind === 'rescore')),
    [reports],
  )
  const experimentItems = useMemo(
    () => sortByGeneratedAtDesc(reports.filter((item) => item.kind === 'experiment')),
    [reports],
  )
  const tabItems = tab === 'evals' ? evalItems : experimentItems

  /** 评测基线：同模型、时间更早的上一份 eval（rescore 不参与对比）。 */
  const evalBaseline = useMemo(() => {
    const map = new Map<string, AiHarnessLabReportItem>()
    const evals = evalItems.filter((item) => item.kind === 'eval')
    evals.forEach((item, index) => {
      const older = evals.slice(index + 1).find((other) => other.model != null && other.model === item.model)
      if (older) map.set(item.name, older)
    })
    return map
  }, [evalItems])

  const armNames = useMemo(() => {
    const set = new Set<string>()
    for (const item of experimentItems) for (const arm of Object.keys(item.headline.arms ?? {})) set.add(arm)
    return [...set].sort((a, b) => (a === BASELINE_ARM ? -1 : b === BASELINE_ARM ? 1 : a.localeCompare(b)))
  }, [experimentItems])

  const modelOptions = useMemo(() => {
    const set = new Set<string>()
    for (const item of tabItems) if (item.model) set.add(item.model)
    return [...set].sort()
  }, [tabItems])

  const items = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return tabItems.filter((item) => {
      if (tab === 'evals' && evalKind !== 'ALL' && item.kind !== evalKind) return false
      if (modelFilter !== 'ALL' && (item.model ?? '') !== modelFilter) return false
      if (!needle) return true
      return (item.name + ' ' + (item.model ?? '')).toLowerCase().includes(needle)
    })
  }, [tabItems, tab, evalKind, modelFilter, query])

  const selectedItem = reports.find((item) => item.name === selectedName) ?? null

  const detailQuery = useQuery({
    queryKey: queryKeys.ai.harnessLabReport(selectedName ?? ''),
    queryFn: () => aiApi.getHarnessLabReport(selectedName ?? ''),
    enabled: selectedName != null,
  })

  const filtered = tabItems.length > 0 && items.length === 0
  const nameColumn: DataTableColumn<AiHarnessLabReportItem> = {
    id: 'name',
    header: t('harnessLab.colName'),
    headerClassName: 'min-w-56',
    cell: (row) => (
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate text-v5-base text-v5-text" title={row.name}>
          {row.name}
        </span>
        <span className="shrink-0 whitespace-nowrap">
          <KindBadge kind={row.kind} />
        </span>
      </span>
    ),
  }
  const modelColumn: DataTableColumn<AiHarnessLabReportItem> = {
    id: 'model',
    header: t('harnessLab.colModel'),
    headerClassName: 'w-32',
    cell: (row) => <span className="whitespace-nowrap text-v5-sm text-v5-secondary">{row.model ?? '—'}</span>,
  }
  const timeColumn: DataTableColumn<AiHarnessLabReportItem> = {
    id: 'generatedAt',
    header: t('harnessLab.colGeneratedAt'),
    headerClassName: 'w-40',
    cell: (row) => (
      <span className="whitespace-nowrap text-v5-sm tabular-nums text-v5-secondary">{formatTime(row.generatedAt)}</span>
    ),
  }

  const evalColumns: DataTableColumn<AiHarnessLabReportItem>[] = [
    nameColumn,
    modelColumn,
    timeColumn,
    ...EVAL_METRICS.map(
      (metric): DataTableColumn<AiHarnessLabReportItem> => ({
        id: metric.key,
        header: t(metric.label),
        headerClassName: 'w-28 text-right',
        className: 'text-right',
        cell: (row) => {
          // rescore 只重判拒答口径：其余指标不适用，显示「—」
          if (row.kind === 'rescore' && metric.key !== 'refusal_correct') return <MetricCell value={null} />
          const base = row.kind === 'eval' ? evalBaseline.get(row.name) : undefined
          return (
            <MetricCell
              value={asRatio(row.headline[metric.key])}
              baseline={base ? asRatio(base.headline[metric.key]) : undefined}
              testId={'lab-metric-' + metric.key}
            />
          )
        },
      }),
    ),
    {
      id: 'count',
      header: t('harnessLab.metricCount'),
      headerClassName: 'w-16 text-right',
      className: 'text-right tabular-nums text-v5-sm text-v5-secondary',
      cell: (row) => (typeof row.headline.count === 'number' ? row.headline.count : '—'),
    },
  ]

  const experimentColumns: DataTableColumn<AiHarnessLabReportItem>[] = [
    nameColumn,
    modelColumn,
    timeColumn,
    ...armNames.map(
      (arm): DataTableColumn<AiHarnessLabReportItem> => ({
        id: 'arm-' + arm,
        header: arm === BASELINE_ARM ? t('harnessLab.armBaselineHeader', { arm }) : arm,
        mobileLabel: arm,
        headerClassName: 'w-32 text-right',
        className: 'text-right',
        cell: (row) => {
          const arms = row.headline.arms ?? {}
          const value = asRatio(arms[arm])
          const baseline = arm === BASELINE_ARM ? undefined : asRatio(arms[BASELINE_ARM])
          return <MetricCell value={value} baseline={baseline} testId={'lab-arm-' + arm} />
        },
      }),
    ),
  ]

  const detailBody = (() => {
    if (!selectedItem) return null
    if (detailQuery.isPending) {
      return (
        <div className="space-y-2" aria-hidden>
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-14 animate-pulse rounded-v5-md bg-v5-hover" />
          ))}
        </div>
      )
    }
    if (detailQuery.isError) {
      return (
        <div role="alert" className="flex items-center gap-3 rounded-v5-md border border-danger/35 bg-danger-muted px-4 py-3">
          <AlertCircle className="h-4 w-4 shrink-0 text-danger-emphasis" aria-hidden />
          <p className="min-w-0 flex-1 text-v5-base text-danger-emphasis">{t('harnessLab.detailLoadFailed')}</p>
          <button type="button" className={adminSecondaryButtonSmClass} onClick={() => void detailQuery.refetch()}>
            {t('retry')}
          </button>
        </div>
      )
    }
    if (!detailQuery.data) return null
    return (
      <div className="space-y-5" data-testid="lab-detail">
        {selectedItem.kind === 'eval' ? (
          <EvalReportDetail report={detailQuery.data as AiEvalReportDetail} />
        ) : selectedItem.kind === 'rescore' ? (
          <RescoreReportDetail report={detailQuery.data as AiRescoreReportDetail} />
        ) : selectedItem.kind === 'experiment' ? (
          <ExperimentDetail report={detailQuery.data as AiExperimentSummaryDetail} />
        ) : (
          <p className="text-v5-base text-v5-secondary">{t('harnessLab.unsupportedKind')}</p>
        )}
        <RawJsonBlock payload={detailQuery.data} />
      </div>
    )
  })()

  return (
    <section className="admin-content-data space-y-4" data-testid="harness-lab">
      <AdminPageHeader
        title={t('harnessLab.title')}
        description={t('harnessLab.description')}
        action={<StatusTag status="READONLY" tone="neutral" label={t('harnessLab.readonlyBadge')} />}
        hint={t('harnessLab.readonlyHint')}
      />

      <FilterTabs
        tabs={[
          { key: 'evals', label: t('harnessLab.tabEvals'), count: evalItems.length },
          { key: 'experiments', label: t('harnessLab.tabExperiments'), count: experimentItems.length },
        ]}
        activeKey={tab}
        onChange={(key) => patch({ tab: key === 'experiments' ? key : null, kind: null, model: null, q: null, report: null })}
      />

      {tab === 'evals' ? (
        <FilterTabs
          size="sm"
          tabs={[
            { key: 'ALL', label: t('harnessLab.filterAll'), count: evalItems.length },
            { key: 'eval', label: t('harnessLab.kindEval'), count: evalItems.filter((item) => item.kind === 'eval').length },
            {
              key: 'rescore',
              label: t('harnessLab.rescoreBadge'),
              count: evalItems.filter((item) => item.kind === 'rescore').length,
            },
          ]}
          activeKey={evalKind}
          onChange={(key) => patch({ kind: key === 'ALL' ? null : key })}
        />
      ) : null}

      <SearchToolbar
        value={query}
        onChange={(value) => patch({ q: value })}
        onReset={() => patch({ q: null, model: null, kind: null })}
        onRefresh={() => void listQuery.refetch()}
        isRefreshing={listQuery.isFetching}
        placeholder={t('harnessLab.searchPlaceholder')}
        extra={
          modelOptions.length > 0 ? (
            <label className="inline-flex items-center gap-2 text-v5-sm text-v5-secondary">
              <span>{t('harnessLab.colModel')}</span>
              <Select
                className={adminFilterFieldClass}
                value={modelFilter}
                onChange={(event) => patch({ model: event.target.value === 'ALL' ? null : event.target.value })}
              >
                <option value="ALL">{t('harnessLab.filterAll')}</option>
                {modelOptions.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </Select>
            </label>
          ) : null
        }
      />

      {listQuery.data?.truncated ? <p className="text-v5-sm text-v5-secondary">{t('harnessLab.truncatedNotice')}</p> : null}
      {items.length > 0 ? (
        <p className="text-v5-sm text-v5-secondary" data-testid="lab-delta-note">
          {tab === 'evals' ? t('harnessLab.deltaNoteEvals') : t('harnessLab.deltaNoteExperiments', { arm: BASELINE_ARM })}
        </p>
      ) : null}

      <div ref={tableRef} data-testid="lab-table">
        <DataTable
          density="default"
          columns={tab === 'evals' ? evalColumns : experimentColumns}
          data={items}
          rowKey={(row) => row.name}
          isLoading={listQuery.isPending}
          isError={listQuery.isError}
          errorMessage={t('harnessLab.loadFailed')}
          onRetry={() => void listQuery.refetch()}
          emptyMessage={filtered ? t('harnessLab.filterEmptyTitle') : t('harnessLab.emptyTitle')}
          emptyDescription={filtered ? t('harnessLab.filterEmptyHint') : t('harnessLab.emptyHint')}
          onRowClick={(row) => patch({ report: row.name })}
        />
      </div>

      {selectedName ? (
        <FormDialog
          placement="end"
          title={selectedItem?.name ?? selectedName}
          description={selectedItem ? [selectedItem.model, formatTime(selectedItem.generatedAt)].filter(Boolean).join(' · ') : undefined}
          closeLabel={t('harnessLab.closeDetail')}
          onClose={() => patch({ report: null })}
          onCloseAutoFocus={(event) => {
            const name = lastReportRef.current
            if (!name) return
            const row = tableRef.current?.querySelector<HTMLElement>(`tr[data-row-key="${CSS.escape(name)}"]`)
            if (row) {
              event.preventDefault()
              row.focus()
            }
          }}
        >
          <DetailFrame>
            {selectedItem ? (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <KindBadge kind={selectedItem.kind} />
                <StatusTag status="READONLY" tone="neutral" label={t('harnessLab.readonlyBadge')} />
              </div>
            ) : listQuery.isPending ? null : (
              <p className="text-v5-base text-v5-secondary">{t('harnessLab.reportMissing')}</p>
            )}
            {detailBody}
          </DetailFrame>
        </FormDialog>
      ) : null}
    </section>
  )
}

function DetailFrame({ children }: { children: ReactNode }) {
  return <div data-testid="lab-peek">{children}</div>
}
