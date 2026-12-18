import { useQuery } from '@tanstack/react-query'
import { AlertCircle, History } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { aiApi } from '@/api/apps/aiApi'
import { AdminPageHeader, DataTable, FilterTabs, StatusTag, type DataTableColumn } from '@/components/admin'
import { ErrorState } from '@/components/page/errorState'
import { adminSecondaryButtonSmClass } from '@/components/admin/controls'
import { CHART_COLOR_FALLBACKS } from '@/pages/agents/chartPalette'
import type { AiUsageDaily, AiUsageRecent, AiUsageSource } from '@/types/ai'
import { cn } from '@/lib/cn'
import { queryKeys } from '@/utils/http/queryKeys'

type SourceFilter = 'ALL' | AiUsageSource
type TrendMode = 'tokens' | 'calls' | 'table'
type BreakdownMode = 'agent' | 'model'

const DAYS_OPTIONS = ['7', '14', '30', '90'] as const
const SOURCES: readonly SourceFilter[] = ['ALL', 'PORTAL', 'ADMIN_PREVIEW', 'GATEWAY_V1']

const numericColumn = 'text-right tabular-nums'
const numericHeader = 'text-right'

function formatCount(value: number): string {
  return value.toLocaleString()
}

/** 大数缩写只用于坐标轴；KPI 与表格给完整数字。 */
function formatAxis(value: number): string {
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M'
  if (value >= 1_000) return (value / 1_000).toFixed(0) + 'k'
  return String(value)
}

function readThemeColor(name: string): string {
  const fallback = 'rgb(' + CHART_COLOR_FALLBACKS[name] + ')'
  if (typeof window === 'undefined') return fallback
  const raw = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return raw ? 'rgb(' + raw + ')' : fallback
}

interface BreakdownRow {
  key: string
  label: string
  calls: number
  tokens: number
}

/**
 * AI 用量仪表盘（V5 2.4，Langfuse 式）：后端一次返回 daily/byAgent/byModel/recent 四段聚合，
 * 本页只做筛选与呈现。tokens 未知的调用单独计数（unknownTokenCalls / 明细 null），不并入 0，
 * 「平均每次 tokens」也只除以 tokens 已知的调用数。筛选与视图切换写进 URL（replace）。
 */
export function AiUsagePage() {
  const { t } = useTranslation('aiAdmin')
  const [params, setParams] = useSearchParams()
  const sourceParam = params.get('source') as SourceFilter | null
  const source: SourceFilter = sourceParam && SOURCES.includes(sourceParam) ? sourceParam : 'ALL'
  const daysParam = params.get('days')
  const days: string = daysParam && (DAYS_OPTIONS as readonly string[]).includes(daysParam) ? daysParam : '14'
  const trendParam = params.get('trend')
  const trend: TrendMode = trendParam === 'calls' || trendParam === 'table' ? trendParam : 'tokens'
  const breakdown: BreakdownMode = params.get('by') === 'model' ? 'model' : 'agent'

  const setParam = (key: string, value: string, fallback: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value === fallback) next.delete(key)
        else next.set(key, value)
        return next
      },
      { replace: true },
    )

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: queryKeys.ai.usage(source, Number(days)),
    queryFn: () =>
      aiApi.getAiUsage({
        source: source === 'ALL' ? undefined : source,
        days: Number(days),
        limit: 50,
      }),
  })

  const [colors] = useState(() => ({
    prompt: readThemeColor('--chart-1'),
    completion: readThemeColor('--chart-3'),
    unknown: readThemeColor('--chart-4'),
    grid: readThemeColor('--border'),
    tick: readThemeColor('--muted-foreground'),
    tooltipBackground: readThemeColor('--card'),
    tooltipText: readThemeColor('--foreground'),
  }))

  const sourceLabel = (value: AiUsageSource): string => {
    if (value === 'PORTAL') return t('usage.sourcePortal')
    if (value === 'ADMIN_PREVIEW') return t('usage.sourceAdminPreview')
    return t('usage.sourceGatewayV1')
  }

  const totals = (data?.daily ?? []).reduce(
    (acc, day) => ({
      calls: acc.calls + day.calls,
      promptTokens: acc.promptTokens + day.promptTokens,
      completionTokens: acc.completionTokens + day.completionTokens,
      unknownTokenCalls: acc.unknownTokenCalls + day.unknownTokenCalls,
    }),
    { calls: 0, promptTokens: 0, completionTokens: 0, unknownTokenCalls: 0 },
  )
  const totalTokens = totals.promptTokens + totals.completionTokens
  const knownCalls = totals.calls - totals.unknownTokenCalls
  const hasUsage = totals.calls > 0

  // loading / hard failure without cache → '—'; refetch error keeps previous data (React Query).
  const statsPlaceholder = (isPending && !data) || (isError && !data)
  const dash = (value: string) => (statsPlaceholder ? '—' : value)

  const chartRows = useMemo(
    () =>
      (data?.daily ?? []).map((day) => ({
        label: day.date.slice(5),
        date: day.date,
        prompt: day.promptTokens,
        completion: day.completionTokens,
        knownCalls: day.calls - day.unknownTokenCalls,
        unknownCalls: day.unknownTokenCalls,
      })),
    [data],
  )

  const breakdownRows: BreakdownRow[] = useMemo(() => {
    if (!data) return []
    const rows =
      breakdown === 'agent'
        ? data.byAgent.map((row) => ({
            key: String(row.agentId ?? 'none'),
            label: row.agentId == null ? t('usage.unassigned') : t('usage.agentCell', { id: row.agentId }),
            calls: row.calls,
            tokens: row.promptTokens + row.completionTokens,
          }))
        : data.byModel.map((row) => {
            const base = row.entryId == null ? t('usage.unassigned') : t('usage.entryCell', { id: row.entryId })
            return {
              key: String(row.entryId ?? 'none'),
              label: row.alias ? base + ' · ' + row.alias : base,
              calls: row.calls,
              tokens: row.promptTokens + row.completionTokens,
            }
          })
    return [...rows].sort((a, b) => b.tokens - a.tokens)
  }, [data, breakdown, t])
  const breakdownTotal = breakdownRows.reduce((sum, row) => sum + row.tokens, 0)

  const tableState = {
    isLoading: isPending && !data,
    isError: isError && !data,
    errorMessage: t('usage.loadError'),
    onRetry: () => void refetch(),
    emptyMessage: t('usage.empty'),
  }

  const dailyColumns: DataTableColumn<AiUsageDaily>[] = [
    { id: 'date', header: t('usage.colDate'), cell: (row) => row.date },
    { id: 'calls', header: t('usage.colCalls'), headerClassName: numericHeader, className: numericColumn, cell: (row) => formatCount(row.calls) },
    { id: 'prompt', header: t('usage.colPromptTokens'), headerClassName: numericHeader, className: numericColumn, cell: (row) => formatCount(row.promptTokens) },
    { id: 'completion', header: t('usage.colCompletionTokens'), headerClassName: numericHeader, className: numericColumn, cell: (row) => formatCount(row.completionTokens) },
    {
      id: 'unknown',
      header: t('usage.colUnknownCalls'),
      headerClassName: numericHeader,
      className: numericColumn,
      cell: (row) => (row.unknownTokenCalls > 0 ? formatCount(row.unknownTokenCalls) : '—'),
    },
  ]

  const breakdownColumns: DataTableColumn<BreakdownRow>[] = [
    { id: 'name', header: breakdown === 'agent' ? t('usage.colAgent') : t('usage.colEntry'), cell: (row) => row.label },
    { id: 'calls', header: t('usage.colCalls'), headerClassName: numericHeader, className: numericColumn + ' w-24', cell: (row) => formatCount(row.calls) },
    { id: 'tokens', header: t('usage.colTotalTokens'), headerClassName: numericHeader, className: numericColumn + ' w-32', cell: (row) => formatCount(row.tokens) },
    {
      id: 'share',
      header: t('usage.colShare'),
      className: 'w-48',
      cell: (row) => {
        const pct = breakdownTotal > 0 ? (row.tokens / breakdownTotal) * 100 : 0
        return (
          <div className="flex items-center gap-2" data-testid="usage-share">
            <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-v5-xs bg-v5-hover">
              <div className="h-full rounded-v5-xs bg-chart-1" style={{ width: pct.toFixed(1) + '%' }} />
            </div>
            <span className="w-12 text-right text-v5-sm tabular-nums text-admin-muted">{pct.toFixed(1)}%</span>
          </div>
        )
      },
    },
  ]

  const tokensCell = (value: number | null) =>
    value == null ? <span className="text-admin-muted">{t('usage.tokensUnknown')}</span> : formatCount(value)

  const recentColumns: DataTableColumn<AiUsageRecent>[] = [
    { id: 'time', header: t('usage.colTime'), cell: (row) => new Date(row.createdAt).toLocaleString() },
    { id: 'source', header: t('usage.colSource'), cell: (row) => sourceLabel(row.source) },
    {
      id: 'agent',
      header: t('usage.colAgent'),
      cell: (row) => (row.agentId == null ? t('usage.unassigned') : t('usage.agentCell', { id: row.agentId })),
    },
    {
      id: 'entry',
      header: t('usage.colEntry'),
      cell: (row) => {
        const base = row.entryId == null ? t('usage.unassigned') : t('usage.entryCell', { id: row.entryId })
        return row.alias ? base + ' · ' + row.alias : base
      },
    },
    {
      id: 'mode',
      header: t('usage.colMode'),
      cell: (row) => {
        if (row.mode === 'KEY') return t('settings.modeKey')
        if (row.mode === 'CLI') return t('settings.modeCli')
        return '—'
      },
    },
    { id: 'prompt', header: t('usage.colPromptTokens'), headerClassName: numericHeader, className: numericColumn, cell: (row) => tokensCell(row.promptTokens) },
    { id: 'completion', header: t('usage.colCompletionTokens'), headerClassName: numericHeader, className: numericColumn, cell: (row) => tokensCell(row.completionTokens) },
    {
      id: 'latency',
      header: t('usage.colLatency'),
      headerClassName: numericHeader,
      className: numericColumn,
      cell: (row) => (row.latencyMs == null ? '—' : formatCount(row.latencyMs) + ' ms'),
    },
    {
      id: 'status',
      header: t('usage.colStatus'),
      headerClassName: 'text-center',
      className: 'text-center',
      cell: (row) => (
        <StatusTag
          status={row.status}
          tone={row.status === 'SUCCESS' ? 'active' : 'danger'}
          label={row.status === 'SUCCESS' ? t('usage.statusSuccess') : t('usage.statusUpstreamError')}
        />
      ),
    },
  ]

  const tooltipStyle = {
    background: colors.tooltipBackground,
    border: '1px solid ' + colors.grid,
    borderRadius: 6,
    color: colors.tooltipText,
    fontSize: 12,
  }

  return (
    <section className="admin-content-data min-w-0 space-y-4" data-testid="usage-dashboard">
      <AdminPageHeader className="mb-3" title={t('usage.title')} description={t('usage.description')} />

      <div className="flex min-w-0 flex-wrap items-end gap-x-8 gap-y-3 [&>*]:min-w-0 [&>*]:max-w-full">
        <div className="space-y-1.5">
          <p className="text-v5-sm font-medium text-admin-muted">{t('usage.filterSource')}</p>
          <FilterTabs
            tabs={SOURCES.map((key) => ({
              key,
              label: key === 'ALL' ? t('usage.sourceAll') : sourceLabel(key),
            }))}
            activeKey={source}
            onChange={(key) => setParam('source', key, 'ALL')}
          />
        </div>
        <div className="space-y-1.5">
          <p className="text-v5-sm font-medium text-admin-muted">{t('usage.filterDays')}</p>
          <FilterTabs
            tabs={DAYS_OPTIONS.map((option) => ({ key: option, label: t('usage.daysValue', { days: option }) }))}
            activeKey={days}
            onChange={(key) => setParam('days', key, '14')}
          />
        </div>
      </div>

      {isError && data ? (
        <div role="alert" className="flex items-center gap-3 rounded-v5-lg border border-danger/35 bg-danger-muted px-4 py-3">
          <AlertCircle className="h-4 w-4 shrink-0 text-danger-emphasis" aria-hidden />
          <p className="min-w-0 flex-1 text-v5-base text-danger-emphasis">{t('usage.refreshFailed')}</p>
          <button type="button" className={adminSecondaryButtonSmClass} onClick={() => void refetch()}>
            {t('retry')}
          </button>
        </div>
      ) : null}

      {/* P1-7：首次加载失败只出一个整页错误态，不在每个区块重复报错。 */}
      {isError && !data ? (
        <ErrorState
          className="rounded-v5-lg border border-admin"
          title={t('usage.loadError')}
          detail={error instanceof Error ? error.message : null}
          onRetry={() => void refetch()}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 overflow-hidden rounded-v5-lg border border-admin bg-admin-surface lg:grid-cols-4" data-testid="usage-kpis">
            <StatCard
              label={t('usage.totalCalls')}
              value={dash(formatCount(totals.calls))}
              hint={statsPlaceholder ? undefined : t('usage.perDay', { value: formatCount(Math.round(totals.calls / Number(days))) })}
            />
            <StatCard
              label={t('usage.totalTokens')}
              value={dash(formatCount(totalTokens))}
              hint={
                statsPlaceholder
                  ? undefined
                  : t('usage.tokensSplit', { prompt: formatAxis(totals.promptTokens), completion: formatAxis(totals.completionTokens) })
              }
            />
            <StatCard
              label={t('usage.avgTokens')}
              value={dash(knownCalls > 0 ? formatCount(Math.round(totalTokens / knownCalls)) : '—')}
              hint={statsPlaceholder ? undefined : t('usage.avgTokensHint')}
            />
            <StatCard
              label={t('usage.totalUnknownCalls')}
              value={dash(formatCount(totals.unknownTokenCalls))}
              hint={
                statsPlaceholder || !hasUsage
                  ? undefined
                  : t('usage.unknownShare', { value: ((totals.unknownTokenCalls / totals.calls) * 100).toFixed(1) })
              }
            />
          </div>

          <Panel
            title={t('usage.dailyTitle')}
            hint={t('usage.dailyHint')}
            testId="usage-trend"
            actions={
              <Segmented
                value={trend}
                testIdPrefix="usage-trend-mode"
                options={[
                  { key: 'tokens', label: t('usage.trendTokens') },
                  { key: 'calls', label: t('usage.trendCalls') },
                  { key: 'table', label: t('usage.trendTable') },
                ]}
                onChange={(key) => setParam('trend', key, 'tokens')}
              />
            }
          >
            {trend === 'table' ? (
              <DataTable columns={dailyColumns} data={data?.daily ?? []} rowKey={(row) => row.date} {...tableState} />
            ) : isPending && !data ? (
              <div className="h-60 animate-pulse rounded-v5-md bg-v5-hover" aria-busy="true" />
            ) : !hasUsage ? (
              <div className="flex h-60 flex-col items-center justify-center gap-1 text-center" data-testid="usage-trend-empty">
                <p className="text-v5-base text-admin">{t('usage.empty')}</p>
                <p className="text-v5-sm text-admin-muted">{t('usage.emptyHint')}</p>
              </div>
            ) : (
              <div className="h-60 min-w-0 overflow-hidden" data-testid="usage-chart" role="img" aria-label={t('usage.chartLabel', { days })}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartRows} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="24%">
                    <CartesianGrid vertical={false} stroke={colors.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ fill: colors.tick, fontSize: 11 }} tickLine={false} axisLine={{ stroke: colors.grid }} minTickGap={12} />
                    <YAxis tick={{ fill: colors.tick, fontSize: 11 }} tickLine={false} axisLine={false} width={44} tickFormatter={formatAxis} />
                    <Tooltip
                      cursor={{ fill: colors.grid, opacity: 0.4 }}
                      contentStyle={tooltipStyle}
                      labelFormatter={(_, payload) => String(payload?.[0]?.payload?.date ?? '')}
                      formatter={(value) => formatCount(Number(value))}
                    />
                    {trend === 'tokens' ? (
                      <>
                        <Bar dataKey="prompt" name={t('usage.colPromptTokens')} stackId="a" fill={colors.prompt} />
                        <Bar dataKey="completion" name={t('usage.colCompletionTokens')} stackId="a" fill={colors.completion} radius={[3, 3, 0, 0]} />
                      </>
                    ) : (
                      <>
                        <Bar dataKey="knownCalls" name={t('usage.knownCalls')} stackId="a" fill={colors.prompt} />
                        <Bar dataKey="unknownCalls" name={t('usage.colUnknownCalls')} stackId="a" fill={colors.unknown} radius={[3, 3, 0, 0]} />
                      </>
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            {trend !== 'table' && hasUsage ? (
              <div className="mt-2 flex flex-wrap gap-4 text-v5-sm text-admin-muted" data-testid="usage-legend">
                <Legend color={colors.prompt} label={trend === 'tokens' ? t('usage.colPromptTokens') : t('usage.knownCalls')} />
                <Legend
                  color={trend === 'tokens' ? colors.completion : colors.unknown}
                  label={trend === 'tokens' ? t('usage.colCompletionTokens') : t('usage.colUnknownCalls')}
                />
              </div>
            ) : null}
          </Panel>

          <Panel
            title={t('usage.breakdownTitle')}
            testId="usage-breakdown"
            actions={
              <Segmented
                value={breakdown}
                testIdPrefix="usage-breakdown-mode"
                options={[
                  { key: 'agent', label: t('usage.byAgentTitle') },
                  { key: 'model', label: t('usage.byModelTitle') },
                ]}
                onChange={(key) => setParam('by', key, 'agent')}
              />
            }
          >
            <DataTable columns={breakdownColumns} data={breakdownRows} rowKey={(row) => row.key} {...tableState} />
          </Panel>

          <section className="space-y-2 pt-1">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-admin-muted" />
              <h2 className="text-v5-section font-semibold text-admin">{t('usage.recentTitle')}</h2>
            </div>
            <DataTable columns={recentColumns} data={data?.recent ?? []} rowKey={(row) => row.id} {...tableState} />
          </section>
        </>
      )}
    </section>
  )
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <article
      className="min-w-0 border-admin-subtle px-4 py-2.5 odd:border-r lg:border-r lg:last:border-r-0 [&:nth-child(-n+2)]:border-b lg:[&:nth-child(-n+2)]:border-b-0"
      data-testid="usage-kpi"
    >
      <p className="truncate text-v5-sm text-admin-muted" title={label}>{label}</p>
      <p className="truncate text-v5-title font-semibold tabular-nums text-admin">{value}</p>
      <p className="min-h-4 truncate text-v5-sm text-admin-muted" title={hint}>{hint ?? ''}</p>
    </article>
  )
}

function Panel({ title, hint, actions, testId, children }: { title: string; hint?: string; actions?: ReactNode; testId: string; children: ReactNode }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-v5-lg border border-admin bg-admin-surface p-4" data-testid={testId}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-v5-section font-semibold text-admin">{title}</h2>
          {hint ? <p className="text-v5-sm text-admin-muted">{hint}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  )
}

function Segmented<K extends string>({
  value,
  options,
  onChange,
  testIdPrefix,
}: {
  value: K
  options: { key: K; label: string }[]
  onChange: (key: K) => void
  testIdPrefix: string
}) {
  return (
    <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-v5-sm border border-admin p-0.5">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={value === option.key}
          data-testid={testIdPrefix + '-' + option.key}
          onClick={() => onChange(option.key)}
          className={cn(
            'admin-focus-ring h-8 shrink-0 rounded-v5-xs px-2.5 text-v5-sm font-medium whitespace-nowrap transition',
            value === option.key ? 'bg-v5-selected text-v5-text' : 'text-v5-secondary hover:text-v5-text',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-v5-xs" style={{ background: color }} aria-hidden />
      {label}
    </span>
  )
}
