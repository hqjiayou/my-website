import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { DataTable, StatusTag, type DataTableColumn } from '@/components/admin'
import type {
  AiEvalCase,
  AiEvalReportDetail,
  AiEvalUsage,
  AiExperimentSummaryDetail,
  AiRescoreReportDetail,
} from '@/types/ai'

/**
 * 「实验与评测」详情渲染（Issue #276 UoW-4）：报告 JSON 由后端透传（设计稿
 * R3），本文件只按 kind 读已声明的最小字段集，其余一律容错呈「—」——报告
 * 形状随管线版本演进（#274 前的旧报告缺身份字段），任何缺字段都不许整页崩。
 */

const DASH = '—'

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

function SectionTitle({ children }: { children: string }) {
  return <h4 className="text-sm font-semibold text-admin">{children}</h4>
}

function IdentityRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <span className="w-32 shrink-0 text-xs text-admin-muted">{label}</span>
      <span className="min-w-0 flex-1 break-all text-sm text-admin">{value ?? DASH}</span>
    </div>
  )
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <article className="rounded-xl border border-admin bg-admin-surface p-4">
      <p className="text-xs text-admin-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-admin">{value}</p>
    </article>
  )
}

function PartialBadge({ show, label }: { show: boolean | undefined; label: string }) {
  if (!show) return null
  return <StatusTag status="PARTIAL" tone="info" label={label} />
}

/** 评测报告详情：指标卡＋身份块＋逐题表＋基线翻转＋用量延迟。 */
export function EvalReportDetail({ report }: { report: AiEvalReportDetail }) {
  const { t } = useTranslation('aiAdmin')
  const overall = report.summary?.overall
  const fingerprint = report.fingerprint
  const judge = report.eval_binding?.judge
  const cases = report.cases ?? []
  const diff = report.baselineDiff
  const passToFail = diff?.flips?.passToFail ?? []
  const failToPass = diff?.flips?.failToPass ?? []

  const caseColumns: DataTableColumn<AiEvalCase>[] = [
    { id: 'id', header: t('harnessLab.caseId'), cell: (row) => row.id },
    { id: 'category', header: t('harnessLab.caseCategory'), cell: (row) => row.category ?? DASH },
    {
      id: 'passed',
      header: t('harnessLab.casePassed'),
      cell: (row) => {
        if (row.blocked) {
          return <StatusTag status="BLOCKED" tone="danger" label={t('harnessLab.blockedBadge')} />
        }
        if (row.unscored) {
          return <StatusTag status="UNSCORED" tone="neutral" label={t('harnessLab.unscoredBadge')} />
        }
        const passed = row.scores?.passed
        if (passed == null) return DASH
        return (
          <StatusTag
            status={passed ? 'PASS' : 'FAIL'}
            tone={passed ? 'active' : 'danger'}
            label={passed ? t('harnessLab.passYes') : t('harnessLab.passNo')}
          />
        )
      },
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

      <div className="space-y-1.5">
        <SectionTitle>{t('harnessLab.detailIdentity')}</SectionTitle>
        <IdentityRow label={t('harnessLab.idModel')} value={report.model ?? fingerprint?.model} />
        <IdentityRow label={t('harnessLab.idPassRule')} value={report.passRule ?? fingerprint?.passRule} />
        <IdentityRow label={t('harnessLab.idPace')} value={report.paceSeconds} />
        <IdentityRow
          label={t('harnessLab.idCases')}
          value={fingerprint?.casesFile?.count ?? cases.length}
        />
        <IdentityRow label={t('harnessLab.idCasesFile')} value={fingerprint?.casesFile?.path} />
        <IdentityRow label={t('harnessLab.idCorpus')} value={shortHash(fingerprint?.corpus?.sha256)} />
        <IdentityRow label={t('harnessLab.idCorpusDocs')} value={fingerprint?.corpus?.documents} />
        <IdentityRow label={t('harnessLab.idCasesHash')} value={shortHash(fingerprint?.casesContentSha256)} />
        <IdentityRow
          label={t('harnessLab.idHarnessHash')}
          value={shortHash(fingerprint?.harnessContentSha256)}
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
      </div>

      {diff ? (
        <div className="space-y-1.5">
          <SectionTitle>{t('harnessLab.detailFlips')}</SectionTitle>
          <p className="text-sm text-admin-muted">
            {t('harnessLab.flipsBaseline', {
              model: diff.baselineModel ?? DASH,
              at: diff.baselineGeneratedAt ?? DASH,
            })}
          </p>
          <p className="text-sm text-admin">
            <span className="text-admin-muted">{t('harnessLab.passToFail')}：</span>
            {passToFail.length > 0 ? passToFail.join('、') : DASH}
          </p>
          <p className="text-sm text-admin">
            <span className="text-admin-muted">{t('harnessLab.failToPass')}：</span>
            {failToPass.length > 0 ? failToPass.join('、') : DASH}
          </p>
          {(diff.fingerprintWarnings ?? []).length > 0 ? (
            <p className="text-sm text-danger-emphasis">
              {t('harnessLab.fingerprintWarnings')}：
              {(diff.fingerprintWarnings ?? []).join('；')}
            </p>
          ) : null}
        </div>
      ) : null}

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

      <div className="space-y-2">
        <SectionTitle>{t('harnessLab.detailCases')}</SectionTitle>
        <DataTable columns={caseColumns} data={cases} rowKey={(row) => row.id} />
      </div>
    </div>
  )
}

type RescoreCase = NonNullable<AiRescoreReportDetail['cases']>[number]

/** rescore 留痕详情：只重判不可答题，呈原判/现判对照，不套评测的逐题表。 */
export function RescoreReportDetail({ report }: { report: AiRescoreReportDetail }) {
  const { t } = useTranslation('aiAdmin')
  const summary = report.summary
  const flipped = new Set(summary?.flipped_ids ?? [])
  const cases = report.cases ?? []

  const boolCell = (value: boolean | null | undefined) => (value == null ? DASH : value ? '✓' : '✗')

  const columns: DataTableColumn<RescoreCase>[] = [
    { id: 'id', header: t('harnessLab.caseId'), cell: (row) => row.id },
    {
      id: 'original',
      header: t('harnessLab.rescoreColOriginal'),
      cell: (row) => `${boolCell(row.original_refusal_correct)} / ${boolCell(row.original_passed)}`,
    },
    {
      id: 'current',
      header: t('harnessLab.rescoreColCurrent'),
      cell: (row) => `${boolCell(row.current_refusal_correct)} / ${boolCell(row.current_passed)}`,
    },
    {
      id: 'cues',
      header: t('harnessLab.rescoreCues'),
      cell: (row) => ((row.matched_cues ?? []).length > 0 ? (row.matched_cues ?? []).join('、') : DASH),
    },
    {
      id: 'citations',
      header: t('harnessLab.rescoreCitations'),
      cell: (row) => (row.has_citations == null ? DASH : row.has_citations ? '✓' : '✗'),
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
          <p className="text-sm text-admin-muted">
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
      <DataTable columns={columns} data={cases} rowKey={(row) => row.id} />
      <RawJsonBlock payload={report} />
    </div>
  )
}

interface ExperimentArmRow {
  arm: string
  description?: string
  passRate?: number | null
  delta?: number | null
  passToFail: string[]
  failToPass: string[]
  keyRegressions: string[]
  libraryEntries?: number
  proposerCalls?: number
  budgetText: string
}

/** 三臂实验详情：对照数据在 comparison 段，臂摘要在 arms 段，两段在此拼表。 */
export function ExperimentSummaryDetail({ report }: { report: AiExperimentSummaryDetail }) {
  const { t } = useTranslation('aiAdmin')
  const arms = report.arms ?? {}
  const comparison = report.comparison
  const baselineArm = comparison?.baseline_arm ?? 'A'

  const rows: ExperimentArmRow[] = Object.keys(arms)
    .sort()
    .map((armName) => {
      const arm = arms[armName]
      const flips = comparison?.flips_vs_baseline?.[armName]
      const budget = arm.budget
      return {
        arm: armName,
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
      }
    })

  const columns: DataTableColumn<ExperimentArmRow>[] = [
    { id: 'arm', header: t('harnessLab.expArm'), cell: (row) => row.arm },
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
        row.arm === baselineArm || row.delta == null
          ? DASH
          : `${row.delta >= 0 ? '+' : ''}${(row.delta * 100).toFixed(1)}%`,
    },
    {
      id: 'flips',
      header: t('harnessLab.expFlips'),
      className: 'tabular-nums',
      cell: (row) => `${row.passToFail.length} / ${row.failToPass.length}`,
    },
    {
      id: 'keyRegressions',
      header: t('harnessLab.expKeyRegressions'),
      cell: (row) =>
        row.keyRegressions.length > 0 ? (
          <span className="text-danger-emphasis">{row.keyRegressions.join('、')}</span>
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
    { id: 'budget', header: t('harnessLab.expBudget'), className: 'tabular-nums', cell: (row) => row.budgetText },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-admin-muted">
        <span>
          {t('harnessLab.expTasks', {
            opt: report.task_sets?.optimization?.length ?? 0,
            val: report.task_sets?.validation?.length ?? 0,
          })}
        </span>
        <span>{t('harnessLab.expBaselineArm', { arm: baselineArm })}</span>
      </div>
      <DataTable columns={columns} data={rows} rowKey={(row) => row.arm} />
      <p className="text-sm text-admin-muted">{t('harnessLab.expVerdict')}</p>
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
        className="text-sm font-semibold text-admin underline-offset-2 hover:underline"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        {t('harnessLab.rawJsonTitle')}
      </button>
      {open ? (
        <pre className="max-h-96 overflow-auto rounded-xl border border-admin bg-admin-surface-muted p-4 text-xs text-admin">
          {JSON.stringify(payload, null, 2)}
        </pre>
      ) : null}
    </div>
  )
}
