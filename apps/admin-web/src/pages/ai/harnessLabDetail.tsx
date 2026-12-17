import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { DataTable, FilterTabs, StatusTag, type DataTableColumn } from '@/components/admin'
import { adminFilterFieldClass } from '@/components/admin/controls'
import type {
  AiEvalCase,
  AiEvalMetricBlock,
  AiEvalReportDetail,
  AiEvalUsage,
  AiExperimentSummaryDetail,
  AiRescoreReportDetail,
} from '@/types/ai'
import { Select } from '@/components/admin/select'

/**
 * 「实验与评测」详情渲染（Issue #276）：报告 JSON 由后端透传，只按 kind 读已
 * 声明字段；缺字段容错为「—」或不渲染整段。禁止伪造 Candidate／阶段／指标。
 */

const DASH = '—'

type CaseResultFilter = 'ALL' | 'PASS' | 'FAIL' | 'BLOCKED' | 'UNSCORED'

function formatPercent(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return DASH
  return `${(value * 100).toFixed(1)}%`
}

function formatCount(value: number | null | undefined): string {
  return value == null ? DASH : value.toLocaleString()
}

function formatMs(value: number | null | undefined): string {
  return value == null ? DASH : `${value.toLocaleString()} ms`
}

function shortHash(value: string | null | undefined): string {
  if (!value) return DASH
  return value.length > 16 ? `${value.slice(0, 16)}…` : value
}

function usageCell(usage: AiEvalUsage | undefined): string {
  if (!usage) return DASH
  const parts = [usage.requests, usage.toolCalls, usage.inputTokens, usage.outputTokens]
  if (parts.every((part) => part == null)) return DASH
  return parts.map((part) => (part == null ? DASH : part.toLocaleString())).join(' / ')
}

function hasUsageTotals(usage: AiEvalUsage | undefined): boolean {
  if (!usage) return false
  return [usage.requests, usage.toolCalls, usage.inputTokens, usage.outputTokens].some(
    (part) => part != null,
  )
}

function caseResult(row: AiEvalCase): Exclude<CaseResultFilter, 'ALL'> | 'UNKNOWN' {
  if (row.blocked) return 'BLOCKED'
  if (row.unscored) return 'UNSCORED'
  if (row.scores?.passed === true) return 'PASS'
  if (row.scores?.passed === false) return 'FAIL'
  return 'UNKNOWN'
}

function SectionTitle({ children }: { children: string }) {
  return <h4 className="text-v5-base font-semibold text-admin">{children}</h4>
}

function IdentityRow({ label, value }: { label: string; value: ReactNode }) {
  if (value == null || value === '' || value === DASH) return null
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <span className="w-32 shrink-0 text-v5-sm text-admin-muted">{label}</span>
      <span className="min-w-0 flex-1 break-all text-v5-base text-admin">{value}</span>
    </div>
  )
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <article className="rounded-xl border border-admin bg-admin-surface p-4">
      <p className="text-v5-sm text-admin-muted">{label}</p>
      <p className="mt-1 whitespace-nowrap text-v5-title font-semibold tabular-nums text-admin">{value}</p>
    </article>
  )
}

function PartialBadge({ show, label }: { show: boolean | undefined; label: string }) {
  if (!show) return null
  return <StatusTag status="PARTIAL" tone="info" label={label} />
}

function CaseResultTag({ row }: { row: AiEvalCase }) {
  const { t } = useTranslation('aiAdmin')
  const result = caseResult(row)
  if (result === 'BLOCKED') {
    return <StatusTag status="BLOCKED" tone="danger" label={t('harnessLab.blockedBadge')} />
  }
  if (result === 'UNSCORED') {
    return <StatusTag status="UNSCORED" tone="neutral" label={t('harnessLab.unscoredBadge')} />
  }
  if (result === 'PASS') {
    return <StatusTag status="PASS" tone="active" label={t('harnessLab.passYes')} />
  }
  if (result === 'FAIL') {
    return <StatusTag status="FAIL" tone="danger" label={t('harnessLab.passNo')} />
  }
  return <span className="text-v5-base text-admin-muted">{DASH}</span>
}

function CategoryRatesTable({
  byCategory,
}: {
  byCategory: Record<string, AiEvalMetricBlock>
}) {
  const { t } = useTranslation('aiAdmin')
  const rows = Object.keys(byCategory)
    .sort()
    .map((category) => ({ category, ...(byCategory[category] ?? {}) }))

  if (rows.length === 0) return null

  const columns: DataTableColumn<(typeof rows)[number]>[] = [
    { id: 'category', header: t('harnessLab.caseCategory'), cell: (row) => row.category || DASH },
    {
      id: 'count',
      header: t('harnessLab.metricCount'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatCount(row.count),
    },
    {
      id: 'passed',
      header: t('harnessLab.metricPassed'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatPercent(row.passed),
    },
    {
      id: 'refusal',
      header: t('harnessLab.metricRefusalCorrect'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatPercent(row.refusal_correct),
    },
    {
      id: 'retrieval',
      header: t('harnessLab.metricRetrievalHit'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatPercent(row.retrieval_hit),
    },
    {
      id: 'citation',
      header: t('harnessLab.metricCitationPrecision'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatPercent(row.citation_precision),
    },
    {
      id: 'keyword',
      header: t('harnessLab.metricKeywordCoverage'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatPercent(row.keyword_coverage),
    },
  ]

  return (
    <div className="space-y-2">
      <SectionTitle>{t('harnessLab.detailByCategory')}</SectionTitle>
      <DataTable columns={columns} data={rows} rowKey={(row) => row.category} />
    </div>
  )
}

function CaseMatrix({ cases }: { cases: AiEvalCase[] }) {
  const { t } = useTranslation('aiAdmin')
  const [category, setCategory] = useState('ALL')
  const [resultFilter, setResultFilter] = useState<CaseResultFilter>('ALL')

  const categories = useMemo(() => {
    const set = new Set<string>()
    for (const item of cases) {
      if (item.category) set.add(item.category)
    }
    return [...set].sort()
  }, [cases])

  const filtered = useMemo(() => {
    return cases.filter((row) => {
      if (category !== 'ALL' && (row.category ?? '') !== category) return false
      if (resultFilter === 'ALL') return true
      return caseResult(row) === resultFilter
    })
  }, [cases, category, resultFilter])

  const counts = useMemo(() => {
    const next = { ALL: cases.length, PASS: 0, FAIL: 0, BLOCKED: 0, UNSCORED: 0 }
    for (const row of cases) {
      const result = caseResult(row)
      if (result === 'PASS' || result === 'FAIL' || result === 'BLOCKED' || result === 'UNSCORED') {
        next[result] += 1
      }
    }
    return next
  }, [cases])

  const caseColumns: DataTableColumn<AiEvalCase>[] = [
    { id: 'id', header: t('harnessLab.caseId'), cell: (row) => row.id },
    { id: 'category', header: t('harnessLab.caseCategory'), cell: (row) => row.category ?? DASH },
    {
      id: 'passed',
      header: t('harnessLab.casePassed'),
      cell: (row) => <CaseResultTag row={row} />,
    },
    {
      id: 'duration',
      header: t('harnessLab.caseDuration'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatMs(row.durationMs),
    },
    {
      id: 'usage',
      header: t('harnessLab.caseUsage'),
      className: 'tabular-nums',
      cell: (row) => usageCell(row.usage),
    },
  ]

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle>{t('harnessLab.detailCases')}</SectionTitle>
        <p className="text-v5-sm text-admin-muted">
          {t('harnessLab.caseMatrixHint', { shown: filtered.length, total: cases.length })}
        </p>
      </div>

      <FilterTabs
        tabs={[
          { key: 'ALL', label: t('harnessLab.filterAll'), count: counts.ALL },
          { key: 'PASS', label: t('harnessLab.passYes'), count: counts.PASS },
          { key: 'FAIL', label: t('harnessLab.passNo'), count: counts.FAIL },
          { key: 'BLOCKED', label: t('harnessLab.blockedBadge'), count: counts.BLOCKED },
          { key: 'UNSCORED', label: t('harnessLab.unscoredBadge'), count: counts.UNSCORED },
        ]}
        activeKey={resultFilter}
        onChange={(key) => setResultFilter(key as CaseResultFilter)}
      />

      {categories.length > 0 ? (
        <label className="inline-flex items-center gap-2 text-v5-sm text-admin-muted">
          <span>{t('harnessLab.caseCategoryFilter')}</span>
          <Select
            className={adminFilterFieldClass}
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="ALL">{t('harnessLab.filterAll')}</option>
            {categories.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </label>
      ) : null}

      {filtered.length === 0 ? (
        <p className="rounded-lg border border-admin bg-admin-surface-muted px-3 py-4 text-v5-base text-admin-muted">
          {t('harnessLab.caseFilterEmpty')}
        </p>
      ) : (
        <DataTable columns={caseColumns} data={filtered} rowKey={(row) => row.id} />
      )}
    </div>
  )
}

/** 评测报告详情：指标卡＋分类通过率＋身份块＋逐题矩阵＋基线翻转＋用量延迟。 */
export function EvalReportDetail({ report }: { report: AiEvalReportDetail }) {
  const { t } = useTranslation('aiAdmin')
  const overall = report.summary?.overall
  const byCategory = report.summary?.byCategory
  const fingerprint = report.fingerprint
  const judge = report.eval_binding?.judge
  const judgeConditions = judge?.conditions ?? []
  const cases = report.cases ?? []
  const diff = report.baselineDiff
  const passToFail = diff?.flips?.passToFail ?? []
  const failToPass = diff?.flips?.failToPass ?? []
  const showUsage =
    hasUsageTotals(report.usage) || report.meanLatencyMs != null || report.usagePartial || report.latencyPartial

  const identityModel = report.model ?? fingerprint?.model
  const identityPassRule = report.passRule ?? fingerprint?.passRule
  const hasIdentity =
    identityModel != null ||
    identityPassRule != null ||
    report.paceSeconds != null ||
    fingerprint != null ||
    judge?.passed != null

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <SectionTitle>{t('harnessLab.detailMetrics')}</SectionTitle>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          <MetricCard label={t('harnessLab.metricPassed')} value={formatPercent(overall?.passed)} />
          <MetricCard
            label={t('harnessLab.metricRefusalCorrect')}
            value={formatPercent(overall?.refusal_correct)}
          />
          <MetricCard
            label={t('harnessLab.metricRetrievalHit')}
            value={formatPercent(overall?.retrieval_hit)}
          />
          <MetricCard
            label={t('harnessLab.metricCitationPrecision')}
            value={formatPercent(overall?.citation_precision)}
          />
          <MetricCard
            label={t('harnessLab.metricKeywordCoverage')}
            value={formatPercent(overall?.keyword_coverage)}
          />
          <MetricCard label={t('harnessLab.metricCount')} value={formatCount(overall?.count)} />
        </div>
      </div>

      {byCategory && Object.keys(byCategory).length > 0 ? (
        <CategoryRatesTable byCategory={byCategory} />
      ) : null}

      <div className="space-y-1.5">
        <SectionTitle>{t('harnessLab.detailIdentity')}</SectionTitle>
        {hasIdentity ? (
          <>
            <IdentityRow label={t('harnessLab.idModel')} value={identityModel} />
            <IdentityRow label={t('harnessLab.idPassRule')} value={identityPassRule} />
            <IdentityRow label={t('harnessLab.idPace')} value={report.paceSeconds} />
            <IdentityRow
              label={t('harnessLab.idCases')}
              value={fingerprint?.casesFile?.count ?? (cases.length > 0 ? cases.length : undefined)}
            />
            <IdentityRow label={t('harnessLab.idCasesFile')} value={fingerprint?.casesFile?.path} />
            <IdentityRow
              label={t('harnessLab.idCorpus')}
              value={fingerprint?.corpus?.sha256 ? shortHash(fingerprint.corpus.sha256) : undefined}
            />
            <IdentityRow label={t('harnessLab.idCorpusDocs')} value={fingerprint?.corpus?.documents} />
            <IdentityRow
              label={t('harnessLab.idCasesHash')}
              value={
                fingerprint?.casesContentSha256
                  ? shortHash(fingerprint.casesContentSha256)
                  : undefined
              }
            />
            <IdentityRow
              label={t('harnessLab.idHarnessHash')}
              value={
                fingerprint?.harnessContentSha256
                  ? shortHash(fingerprint.harnessContentSha256)
                  : undefined
              }
            />
            <IdentityRow label={t('harnessLab.idHarnessDir')} value={fingerprint?.harnessDir} />
            <IdentityRow
              label={t('harnessLab.idSkillsSelfSelect')}
              value={
                fingerprint?.skillsSelfSelect == null
                  ? undefined
                  : fingerprint.skillsSelfSelect
                    ? t('harnessLab.on')
                    : t('harnessLab.off')
              }
            />
            <IdentityRow
              label={t('harnessLab.idJudge')}
              value={
                judge?.passed == null ? undefined : (
                  <StatusTag
                    status={judge.passed ? 'JUDGE_PASS' : 'JUDGE_FAIL'}
                    tone={judge.passed ? 'active' : 'danger'}
                    label={judge.passed ? t('harnessLab.judgePassed') : t('harnessLab.judgeFailed')}
                  />
                )
              }
            />
          </>
        ) : (
          <p className="text-v5-base text-admin-muted">{t('harnessLab.identityMissing')}</p>
        )}
        {judgeConditions.length > 0 ? (
          <div className="mt-2 space-y-1 rounded-lg border border-admin bg-admin-surface-muted px-3 py-2">
            <p className="text-v5-sm font-medium text-admin-muted">{t('harnessLab.judgeConditions')}</p>
            <ul className="space-y-1">
              {judgeConditions.map((condition, index) => (
                <li key={`${condition.name ?? 'cond'}-${index}`} className="text-v5-base text-admin">
                  <span className="font-medium">{condition.name ?? DASH}</span>
                  {condition.status ? (
                    <span className="text-admin-muted"> · {condition.status}</span>
                  ) : null}
                  {condition.detail ? (
                    <span className="text-admin-muted"> — {condition.detail}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {diff ? (
        <div className="space-y-1.5">
          <SectionTitle>{t('harnessLab.detailFlips')}</SectionTitle>
          <p className="text-v5-base text-admin-muted">
            {t('harnessLab.flipsBaseline', {
              model: diff.baselineModel ?? DASH,
              at: diff.baselineGeneratedAt ?? DASH,
            })}
          </p>
          <p className="text-v5-base text-admin">
            <span className="text-admin-muted">{t('harnessLab.passToFail')}：</span>
            {passToFail.length > 0 ? passToFail.join('、') : DASH}
          </p>
          <p className="text-v5-base text-admin">
            <span className="text-admin-muted">{t('harnessLab.failToPass')}：</span>
            {failToPass.length > 0 ? failToPass.join('、') : DASH}
          </p>
          {(diff.fingerprintWarnings ?? []).length > 0 ? (
            <p className="text-v5-base text-danger-emphasis">
              {t('harnessLab.fingerprintWarnings')}：
              {(diff.fingerprintWarnings ?? []).join('；')}
            </p>
          ) : null}
        </div>
      ) : null}

      {showUsage ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <SectionTitle>{t('harnessLab.detailUsage')}</SectionTitle>
            <PartialBadge show={report.usagePartial} label={t('harnessLab.partialBadge')} />
            <PartialBadge show={report.latencyPartial} label={t('harnessLab.partialBadge')} />
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <MetricCard label={t('harnessLab.totalRequests')} value={formatCount(report.usage?.requests)} />
            <MetricCard
              label={t('harnessLab.totalToolCalls')}
              value={formatCount(report.usage?.toolCalls)}
            />
            <MetricCard
              label={t('harnessLab.totalInputTokens')}
              value={formatCount(report.usage?.inputTokens)}
            />
            <MetricCard
              label={t('harnessLab.totalOutputTokens')}
              value={formatCount(report.usage?.outputTokens)}
            />
            <MetricCard label={t('harnessLab.meanLatency')} value={formatMs(report.meanLatencyMs)} />
          </div>
        </div>
      ) : null}

      {cases.length > 0 ? <CaseMatrix cases={cases} /> : null}
    </div>
  )
}

type RescoreCase = NonNullable<AiRescoreReportDetail['cases']>[number]

function BoolTag({ value, yes, no }: { value: boolean | null | undefined; yes: string; no: string }) {
  if (value == null) return <span className="text-admin-muted">{DASH}</span>
  return (
    <StatusTag
      status={value ? 'YES' : 'NO'}
      tone={value ? 'active' : 'danger'}
      label={value ? yes : no}
    />
  )
}

/** rescore 留痕详情：只重判不可答题，呈原判/现判对照。 */
export function RescoreReportDetail({ report }: { report: AiRescoreReportDetail }) {
  const { t } = useTranslation('aiAdmin')
  const summary = report.summary
  const flipped = new Set(summary?.flipped_ids ?? [])
  const cases = report.cases ?? []

  const columns: DataTableColumn<RescoreCase>[] = [
    { id: 'id', header: t('harnessLab.caseId'), cell: (row) => row.id },
    {
      id: 'originalRefusal',
      header: t('harnessLab.rescoreColOriginalRefusal'),
      cell: (row) => (
        <BoolTag
          value={row.original_refusal_correct}
          yes={t('harnessLab.passYes')}
          no={t('harnessLab.passNo')}
        />
      ),
    },
    {
      id: 'originalPassed',
      header: t('harnessLab.rescoreColOriginalPassed'),
      cell: (row) => (
        <BoolTag value={row.original_passed} yes={t('harnessLab.passYes')} no={t('harnessLab.passNo')} />
      ),
    },
    {
      id: 'currentRefusal',
      header: t('harnessLab.rescoreColCurrentRefusal'),
      cell: (row) => (
        <BoolTag
          value={row.current_refusal_correct}
          yes={t('harnessLab.passYes')}
          no={t('harnessLab.passNo')}
        />
      ),
    },
    {
      id: 'currentPassed',
      header: t('harnessLab.rescoreColCurrentPassed'),
      cell: (row) => (
        <BoolTag value={row.current_passed} yes={t('harnessLab.passYes')} no={t('harnessLab.passNo')} />
      ),
    },
    {
      id: 'cues',
      header: t('harnessLab.rescoreCues'),
      cell: (row) => ((row.matched_cues ?? []).length > 0 ? (row.matched_cues ?? []).join('、') : DASH),
    },
    {
      id: 'citations',
      header: t('harnessLab.rescoreCitations'),
      cell: (row) =>
        row.has_citations == null ? (
          DASH
        ) : (
          <BoolTag value={row.has_citations} yes={t('harnessLab.on')} no={t('harnessLab.off')} />
        ),
    },
    {
      id: 'flipped',
      header: t('harnessLab.rescoreFlipped'),
      cell: (row) =>
        flipped.has(row.id) ? (
          <StatusTag status="FLIPPED" tone="info" label={t('harnessLab.rescoreFlipped')} />
        ) : (
          DASH
        ),
    },
  ]

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <SectionTitle>{t('harnessLab.rescoreTitle')}</SectionTitle>
        {report.sourceGeneratedAt ? (
          <p className="text-v5-base text-admin-muted">
            {t('harnessLab.rescoreSource', { at: report.sourceGeneratedAt })}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard
            label={t('harnessLab.rescoreOriginal')}
            value={formatPercent(summary?.original_refusal_correct_rate)}
          />
          <MetricCard
            label={t('harnessLab.rescoreCurrent')}
            value={formatPercent(summary?.current_refusal_correct_rate)}
          />
          <MetricCard
            label={t('harnessLab.rescoreUnanswerable')}
            value={formatCount(summary?.unanswerable_count)}
          />
          <MetricCard label={t('harnessLab.rescoreCueCount')} value={formatCount(report.cueCount)} />
        </div>
      </div>
      {cases.length > 0 ? (
        <DataTable columns={columns} data={cases} rowKey={(row) => row.id} />
      ) : (
        <p className="text-v5-base text-admin-muted">{t('harnessLab.rescoreCasesMissing')}</p>
      )}
    </div>
  )
}

interface ExperimentArmRow {
  arm: string
  role: 'baseline' | 'candidate' | 'unknown'
  description?: string
  passRate?: number | null
  delta?: number | null
  passToFail: string[]
  failToPass: string[]
  keyRegressions: string[]
  libraryEntries?: number
  proposerCalls?: number
  budgetText: string
  budgetExhausted?: string | null
}

/** 三臂实验详情：对照数据在 comparison 段，臂摘要在 arms 段，两段在此拼表。 */
export function ExperimentSummaryDetail({ report }: { report: AiExperimentSummaryDetail }) {
  const { t } = useTranslation('aiAdmin')
  const arms = report.arms ?? {}
  const comparison = report.comparison
  const baselineArm = comparison?.baseline_arm ?? null
  const armNames = Object.keys(arms).sort()

  const rows: ExperimentArmRow[] = armNames.map((armName) => {
    const arm = arms[armName]
    const flips = comparison?.flips_vs_baseline?.[armName]
    const budget = arm.budget
    const role =
      baselineArm == null
        ? 'unknown'
        : armName === baselineArm
          ? 'baseline'
          : 'candidate'
    return {
      arm: armName,
      role,
      description: arm.description,
      passRate: arm.metrics?.pass_rate,
      delta: comparison?.pass_rate_delta_vs_baseline?.[armName],
      passToFail: flips?.passToFail ?? [],
      failToPass: flips?.failToPass ?? [],
      keyRegressions: comparison?.key_case_pass_to_fail_vs_baseline?.[armName] ?? [],
      libraryEntries: arm.library_entries,
      proposerCalls: arm.proposer_calls,
      budgetText: budget
        ? `${budget.used_rollouts ?? DASH} / ${budget.max_rollouts ?? DASH} · ${
            budget.used_proposer_calls ?? DASH
          } / ${budget.max_proposer_calls ?? DASH}`
        : DASH,
      budgetExhausted: arm.budget_exhausted_reason,
    }
  })

  const columns: DataTableColumn<ExperimentArmRow>[] = [
    {
      id: 'arm',
      header: t('harnessLab.expArm'),
      cell: (row) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="font-medium text-admin">{row.arm}</span>
          {row.role === 'baseline' ? (
            <StatusTag status="BASELINE" tone="info" label={t('harnessLab.expRoleBaseline')} />
          ) : null}
          {row.role === 'candidate' ? (
            <StatusTag status="CANDIDATE" tone="neutral" label={t('harnessLab.expRoleCandidate')} />
          ) : null}
        </span>
      ),
    },
    { id: 'description', header: t('harnessLab.expDescription'), cell: (row) => row.description ?? DASH },
    {
      id: 'passRate',
      header: t('harnessLab.expPassRate'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatPercent(row.passRate),
    },
    {
      id: 'delta',
      header: t('harnessLab.expDelta'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) =>
        row.role === 'baseline' || row.delta == null
          ? DASH
          : `${row.delta >= 0 ? '+' : '−'}${Math.abs(row.delta * 100).toFixed(1)} pp`,
    },
    {
      id: 'flips',
      header: t('harnessLab.expFlips'),
      className: 'tabular-nums',
      cell: (row) =>
        row.role === 'baseline' ? DASH : `${row.passToFail.length} / ${row.failToPass.length}`,
    },
    {
      id: 'keyRegressions',
      header: t('harnessLab.expKeyRegressions'),
      cell: (row) =>
        row.keyRegressions.length > 0 ? (
          <span className="text-danger-emphasis">{row.keyRegressions.join('、')}</span>
        ) : row.role === 'baseline' ? (
          DASH
        ) : (
          '0'
        ),
    },
    {
      id: 'library',
      header: t('harnessLab.expLibrary'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatCount(row.libraryEntries),
    },
    {
      id: 'proposer',
      header: t('harnessLab.expProposerCalls'),
      headerClassName: 'text-right',
      className: 'text-right tabular-nums',
      cell: (row) => formatCount(row.proposerCalls),
    },
    {
      id: 'budget',
      header: t('harnessLab.expBudget'),
      className: 'tabular-nums',
      cell: (row) => (
        <span>
          {row.budgetText}
          {row.budgetExhausted ? (
            <span className="mt-0.5 block text-v5-sm text-danger-emphasis">{row.budgetExhausted}</span>
          ) : null}
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-v5-base text-admin-muted">
        {report.experiment ? <span>{report.experiment}</span> : null}
        <span>
          {t('harnessLab.expTasks', {
            opt: report.task_sets?.optimization?.length ?? 0,
            val: report.task_sets?.validation?.length ?? 0,
          })}
        </span>
        {baselineArm ? (
          <span>{t('harnessLab.expBaselineArm', { arm: baselineArm })}</span>
        ) : (
          <span>{t('harnessLab.expBaselineMissing')}</span>
        )}
        {report.k != null ? <span>k={report.k}</span> : null}
      </div>
      {rows.length > 0 ? (
        <DataTable columns={columns} data={rows} rowKey={(row) => row.arm} />
      ) : (
        <p className="text-v5-base text-admin-muted">{t('harnessLab.expArmsMissing')}</p>
      )}
      <p className="text-v5-base text-admin-muted">{t('harnessLab.expVerdict')}</p>
    </div>
  )
}

/** 形状兜底：kind 未知或字段对不上时呈原始 JSON 折叠块，页面不崩。 */
export function RawJsonBlock({ payload }: { payload: unknown }) {
  const { t } = useTranslation('aiAdmin')
  const [open, setOpen] = useState(false)
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="text-v5-base font-semibold text-admin underline-offset-2 hover:underline"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        {t('harnessLab.rawJsonTitle')}
      </button>
      {open ? (
        <pre className="max-h-96 overflow-auto rounded-xl border border-admin bg-admin-surface-muted p-4 text-v5-sm text-admin">
          {JSON.stringify(payload, null, 2)}
        </pre>
      ) : null}
    </div>
  )
}
