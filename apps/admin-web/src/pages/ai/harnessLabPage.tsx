import { useQuery } from '@tanstack/react-query'
import { AlertCircle, FileText, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { aiApi } from '@/api/apps/aiApi'
import {
  AdminPageHeader,
  DataTable,
  FilterTabs,
  StatusTag,
  type DataTableColumn,
} from '@/components/admin'
import { adminSecondaryButtonSmClass } from '@/components/admin/controls'
import type {
  AiEvalReportDetail,
  AiExperimentSummaryDetail,
  AiHarnessLabReportItem,
  AiRescoreReportDetail,
} from '@/types/ai'
import { queryKeys } from '@/utils/http/queryKeys'

import {
  EvalReportDetail,
  ExperimentSummaryDetail as ExperimentDetail,
  RawJsonBlock,
  RescoreReportDetail,
} from './harnessLabDetail'

type LabTab = 'evals' | 'experiments'

function formatPercent(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—'
  return `${(value * 100).toFixed(1)}%`
}

function formatTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

/**
 * 「实验与评测」页（Issue #276 UoW-4）：工具组只读页，展示 agent-services
 * 离线评测管线落在本地 evals/reports 的报告。v1 只有评测报告＋三臂实验两
 * 页签；清单里的 run/other 条目（优化运行等）v1 不进页签（设计稿第 8 节
 * R1），等各自真有产物再加。本页不触发运行、不做在线发布/编辑/删除。
 */
export function AiHarnessLabPage() {
  const { t } = useTranslation('aiAdmin')
  const [tab, setTab] = useState<LabTab>('evals')
  const [selectedName, setSelectedName] = useState<string | null>(null)

  const listQuery = useQuery({
    queryKey: queryKeys.ai.harnessLabReports,
    queryFn: () => aiApi.getHarnessLabReports(),
  })

  const reports = listQuery.data?.reports ?? []
  const evalItems = reports.filter((item) => item.kind === 'eval' || item.kind === 'rescore')
  const experimentItems = reports.filter((item) => item.kind === 'experiment')
  const items = tab === 'evals' ? evalItems : experimentItems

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

  const evalColumns: DataTableColumn<AiHarnessLabReportItem>[] = [
    {
      id: 'name',
      header: t('harnessLab.colName'),
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-admin">{row.name}</span>
          {row.kind === 'rescore' ? (
            <StatusTag status="RESCORE" tone="info" label={t('harnessLab.rescoreBadge')} />
          ) : null}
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
          onClick={() => setSelectedName(row.name === selectedName ? null : row.name)}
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
      cell: (row) => <span className="font-medium text-admin">{row.name}</span>,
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
          onClick={() => setSelectedName(row.name === selectedName ? null : row.name)}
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
          <button
            type="button"
            className={adminSecondaryButtonSmClass}
            onClick={() => void listQuery.refetch()}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            {t('harnessLab.refresh')}
          </button>
        }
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
        }}
      />

      {listQuery.data?.truncated ? (
        <p className="text-sm text-admin-muted">{t('harnessLab.truncatedNotice')}</p>
      ) : null}

      {!listQuery.isPending && !listQuery.isError && items.length === 0 ? (
        <article className="rounded-xl border border-admin bg-admin-surface p-5">
          <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
            <span className="admin-empty-mark">
              <FileText className="h-6 w-6" aria-hidden />
            </span>
            <p className="text-sm font-medium text-admin">{t('harnessLab.emptyTitle')}</p>
            <p className="max-w-md text-xs text-admin-muted">{t('harnessLab.emptyHint')}</p>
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
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="min-w-0 truncate text-base font-semibold text-admin">{selectedItem.name}</h3>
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
              <p className="min-w-0 flex-1 text-sm text-danger-emphasis">
                {t('harnessLab.detailLoadFailed')}
              </p>
              <button
                type="button"
                className={adminSecondaryButtonSmClass}
                onClick={() => void detailQuery.refetch()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                {t('retry')}
              </button>
            </div>
          ) : detailQuery.data ? (
            selectedItem.kind === 'eval' ? (
              <EvalReportDetail report={detailQuery.data as AiEvalReportDetail} />
            ) : selectedItem.kind === 'rescore' ? (
              <RescoreReportDetail report={detailQuery.data as AiRescoreReportDetail} />
            ) : selectedItem.kind === 'experiment' ? (
              <ExperimentDetail report={detailQuery.data as AiExperimentSummaryDetail} />
            ) : (
              <RawJsonBlock payload={detailQuery.data} />
            )
          ) : null}
        </article>
      ) : null}
    </section>
  )
}
