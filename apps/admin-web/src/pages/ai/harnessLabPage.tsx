import { useQuery } from '@tanstack/react-query'
import { AlertCircle, FileText } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { aiApi } from '@/api/apps/aiApi'
import {
  AdminPageHeader,
  DataTable,
  FilterTabs,
  SearchToolbar,
  StatusTag,
  type DataTableColumn,
} from '@/components/admin'
import { adminFilterFieldClass, adminSecondaryButtonSmClass } from '@/components/admin/controls'
import type {
  AiEvalReportDetail,
  AiExperimentSummaryDetail,
  AiHarnessLabReportItem,
  AiHarnessLabReportKind,
  AiRescoreReportDetail,
} from '@/types/ai'
import { queryKeys } from '@/utils/http/queryKeys'

import {
  EvalReportDetail,
  ExperimentSummaryDetail as ExperimentDetail,
  RawJsonBlock,
  RescoreReportDetail,
} from './harnessLabDetail'
import { Select } from '@/components/admin/select'

type LabTab = 'evals' | 'experiments'
type EvalKindFilter = 'ALL' | 'eval' | 'rescore'

function formatPercent(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return `${(value * 100).toFixed(1)}%`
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
  if (kind === 'eval') {
    return <StatusTag status="EVAL" tone="active" label={t('harnessLab.kindEval')} />
  }
  if (kind === 'rescore') {
    return <StatusTag status="RESCORE" tone="info" label={t('harnessLab.rescoreBadge')} />
  }
  if (kind === 'experiment') {
    return <StatusTag status="EXPERIMENT" tone="neutral" label={t('harnessLab.kindExperiment')} />
  }
  return <StatusTag status={kind.toUpperCase()} tone="neutral" label={kind} />
}

/**
 * 「实验与评测」页（Issue #276）：工具组只读分析工作台，展示 agent-services
 * 离线评测管线落在本地 evals/reports 的报告。页签：评测（eval＋rescore）与
 * 三臂实验；清单里的 run/other 不进页签。本页不触发运行、不做 apply/rollback/
 * 删除或生产采纳。
 */
export function AiHarnessLabPage() {
  const { t } = useTranslation('aiAdmin')
  const [tab, setTab] = useState<LabTab>('evals')
  const [evalKind, setEvalKind] = useState<EvalKindFilter>('ALL')
  const [query, setQuery] = useState('')
  const [modelFilter, setModelFilter] = useState('ALL')
  const [selectedName, setSelectedName] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: queryKeys.ai.harnessLabReports,
    queryFn: () => aiApi.getHarnessLabReports(),
  })

  const reports = listQuery.data?.reports ?? []
  const evalItems = useMemo(
    () => sortByGeneratedAtDesc(reports.filter((item) => item.kind === 'eval' || item.kind === 'rescore')),
    [reports],
  )
  const experimentItems = useMemo(
    () => sortByGeneratedAtDesc(reports.filter((item) => item.kind === 'experiment')),
    [reports],
  )

  const tabItems = tab === 'evals' ? evalItems : experimentItems

  const modelOptions = useMemo(() => {
    const set = new Set<string>()
    for (const item of tabItems) {
      if (item.model) set.add(item.model)
    }
    return [...set].sort()
  }, [tabItems])

  const items = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return tabItems.filter((item) => {
      if (tab === 'evals' && evalKind !== 'ALL' && item.kind !== evalKind) return false
      if (modelFilter !== 'ALL' && (item.model ?? '') !== modelFilter) return false
      if (!needle) return true
      const haystack = `${item.name} ${item.model ?? ''}`.toLowerCase()
      return haystack.includes(needle)
    })
  }, [tabItems, tab, evalKind, modelFilter, query])

  const selectedItem = reports.find((item) => item.name === selectedName) ?? null

  const detailQuery = useQuery({
    queryKey: queryKeys.ai.harnessLabReport(selectedName ?? ''),
    queryFn: () => aiApi.getHarnessLabReport(selectedName ?? ''),
    enabled: selectedName != null,
  })

  const tableState = {
    isLoading: listQuery.isPending,
    isError: listQuery.isError,
    errorMessage: t('harnessLab.loadFailed'),
    onRetry: () => void listQuery.refetch(),
    emptyMessage: t('harnessLab.emptyTitle'),
  }

  function toggleDetail(name: string) {
    setSelectedName((current) => (current === name ? null : name))
  }

  function resetFilters() {
    setQuery('')
    setModelFilter('ALL')
    setEvalKind('ALL')
  }

  const evalColumns: DataTableColumn<AiHarnessLabReportItem>[] = [
    {
      id: 'name',
      header: t('harnessLab.colName'),
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-admin">{row.name}</span>
          <KindBadge kind={row.kind} />
        </span>
      ),
    },
    { id: 'model', header: t('harnessLab.colModel'), cell: (row) => row.model ?? '—' },
    {
      id: 'generatedAt',
      header: t('harnessLab.colGeneratedAt'),
      cell: (row) => formatTime(row.generatedAt),
    },
    {
      id: 'metrics',
      header: t('harnessLab.colMetrics'),
      className: 'tabular-nums',
      cell: (row) =>
        row.kind === 'rescore'
          ? '—'
          : `${t('harnessLab.metricPassed')} ${formatPercent(row.headline.passed)} · ${t(
              'harnessLab.metricRefusalCorrect',
            )} ${formatPercent(row.headline.refusal_correct)}`,
    },
    {
      id: 'actions',
      header: t('harnessLab.colActions'),
      cell: (row) => (
        <button
          type="button"
          className={adminSecondaryButtonSmClass}
          onClick={() => toggleDetail(row.name)}
        >
          {row.name === selectedName ? t('harnessLab.closeDetail') : t('harnessLab.viewDetail')}
        </button>
      ),
    },
  ]

  const experimentColumns: DataTableColumn<AiHarnessLabReportItem>[] = [
    {
      id: 'name',
      header: t('harnessLab.colName'),
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-admin">{row.name}</span>
          <KindBadge kind={row.kind} />
        </span>
      ),
    },
    { id: 'model', header: t('harnessLab.colModel'), cell: (row) => row.model ?? '—' },
    {
      id: 'generatedAt',
      header: t('harnessLab.colGeneratedAt'),
      cell: (row) => formatTime(row.generatedAt),
    },
    {
      id: 'metrics',
      header: t('harnessLab.colMetrics'),
      className: 'tabular-nums',
      cell: (row) => {
        const arms = row.headline.arms ?? {}
        const names = Object.keys(arms).sort()
        if (names.length === 0) return '—'
        return names.map((arm) => `${arm} ${formatPercent(arms[arm])}`).join(' · ')
      },
    },
    {
      id: 'actions',
      header: t('harnessLab.colActions'),
      cell: (row) => (
        <button
          type="button"
          className={adminSecondaryButtonSmClass}
          onClick={() => toggleDetail(row.name)}
        >
          {row.name === selectedName ? t('harnessLab.closeDetail') : t('harnessLab.viewDetail')}
        </button>
      ),
    },
  ]

  return (
    <section className="admin-content-data space-y-4">
      <AdminPageHeader
        title={t('harnessLab.title')}
        description={t('harnessLab.description')}
        action={
          <span className="inline-flex items-center gap-2">
            <StatusTag status="READONLY" tone="neutral" label={t('harnessLab.readonlyBadge')} />
          </span>
        }
        hint={t('harnessLab.readonlyHint')}
      />

      <FilterTabs
        tabs={[
          { key: 'evals', label: t('harnessLab.tabEvals'), count: evalItems.length },
          { key: 'experiments', label: t('harnessLab.tabExperiments'), count: experimentItems.length },
        ]}
        activeKey={tab}
        onChange={(key) => {
          setTab(key as LabTab)
          setSelectedName(null)
          setEvalKind('ALL')
          setModelFilter('ALL')
          setQuery('')
        }}
      />

      {tab === 'evals' ? (
        <FilterTabs
          tabs={[
            { key: 'ALL', label: t('harnessLab.filterAll'), count: evalItems.length },
            {
              key: 'eval',
              label: t('harnessLab.kindEval'),
              count: evalItems.filter((item) => item.kind === 'eval').length,
            },
            {
              key: 'rescore',
              label: t('harnessLab.rescoreBadge'),
              count: evalItems.filter((item) => item.kind === 'rescore').length,
            },
          ]}
          activeKey={evalKind}
          onChange={(key) => {
            setEvalKind(key as EvalKindFilter)
            setSelectedName(null)
          }}
        />
      ) : null}

      <SearchToolbar
        value={query}
        onChange={setQuery}
        onReset={resetFilters}
        onRefresh={() => void listQuery.refetch()}
        isRefreshing={listQuery.isFetching}
        placeholder={t('harnessLab.searchPlaceholder')}
        extra={
          modelOptions.length > 0 ? (
            <label className="inline-flex items-center gap-2 text-v5-sm text-admin-muted">
              <span>{t('harnessLab.colModel')}</span>
              <Select
                className={adminFilterFieldClass}
                value={modelFilter}
                onChange={(event) => {
                  setModelFilter(event.target.value)
                  setSelectedName(null)
                }}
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

      {listQuery.data?.truncated ? (
        <p className="text-v5-base text-admin-muted">{t('harnessLab.truncatedNotice')}</p>
      ) : null}

      {!listQuery.isPending && !listQuery.isError && items.length === 0 ? (
        <article className="rounded-xl border border-admin bg-admin-surface p-5">
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
            <span className="admin-empty-mark">
              <FileText className="h-6 w-6" aria-hidden />
            </span>
            <p className="text-v5-base font-medium text-admin">
              {tabItems.length === 0 ? t('harnessLab.emptyTitle') : t('harnessLab.filterEmptyTitle')}
            </p>
            <p className="max-w-md text-v5-sm text-admin-muted">
              {tabItems.length === 0 ? t('harnessLab.emptyHint') : t('harnessLab.filterEmptyHint')}
            </p>
          </div>
        </article>
      ) : (
        <DataTable
          columns={tab === 'evals' ? evalColumns : experimentColumns}
          data={items}
          rowKey={(row) => row.name}
          {...tableState}
        />
      )}

      {selectedItem ? (
        <article className="rounded-xl border border-admin bg-admin-surface p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 truncate text-v5-section font-semibold text-admin">
                  {selectedItem.name}
                </h3>
                <KindBadge kind={selectedItem.kind} />
                <StatusTag status="READONLY" tone="neutral" label={t('harnessLab.readonlyBadge')} />
              </div>
              <p className="text-v5-sm text-admin-muted">
                {[selectedItem.model, formatTime(selectedItem.generatedAt)].filter(Boolean).join(' · ')}
              </p>
            </div>
            <button
              type="button"
              className={adminSecondaryButtonSmClass}
              onClick={() => setSelectedName(null)}
            >
              {t('harnessLab.closeDetail')}
            </button>
          </div>
          {detailQuery.isPending ? (
            <div className="space-y-2" aria-hidden>
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-lg bg-admin-surface-muted" />
              ))}
            </div>
          ) : detailQuery.isError ? (
            <div className="flex items-center gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3">
              <AlertCircle className="h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
              <p className="min-w-0 flex-1 text-v5-base text-danger-emphasis">
                {t('harnessLab.detailLoadFailed')}
              </p>
              <button
                type="button"
                className={adminSecondaryButtonSmClass}
                onClick={() => void detailQuery.refetch()}
              >
                {t('retry')}
              </button>
            </div>
          ) : detailQuery.data ? (
            <div className="space-y-5">
              {selectedItem.kind === 'eval' ? (
                <EvalReportDetail report={detailQuery.data as AiEvalReportDetail} />
              ) : selectedItem.kind === 'rescore' ? (
                <RescoreReportDetail report={detailQuery.data as AiRescoreReportDetail} />
              ) : selectedItem.kind === 'experiment' ? (
                <ExperimentDetail report={detailQuery.data as AiExperimentSummaryDetail} />
              ) : (
                <p className="text-v5-base text-admin-muted">{t('harnessLab.unsupportedKind')}</p>
              )}
              <RawJsonBlock payload={detailQuery.data} />
            </div>
          ) : null}
        </article>
      ) : null}
    </section>
  )
}
