import { Copy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { cn } from '@/lib/cn'
import type { AiAgentSpan, AiAgentTrace, AiCitation, AiRunMeta, AiRunUsage } from '@/types/ai'

import { displayableTraceSpans } from './agentAiTraceSpans'

/** spec（provider:model）取冒号后模型段，与执行层回报的裸 model_name 同口径比较。 */
function modelPartOfSpec(spec: string): string {
  const idx = spec.indexOf(':')
  return idx >= 0 ? spec.slice(idx + 1) : spec
}

function usageHasAny(usage: AiRunUsage): boolean {
  return (
    usage.requests != null ||
    usage.toolCalls != null ||
    usage.inputTokens != null ||
    usage.outputTokens != null
  )
}


const SPAN_STATUS_CLASS: Record<AiAgentSpan['status'], string> = {
  running: 'text-info-emphasis',
  ok: 'text-success-emphasis',
  error: 'text-danger-emphasis',
}

/**
 * 轻量只读 span 树：有真实 spans 才渲染。
 * TOOL 节点有 I/O 摘录（V4 BE-1d，Preview 才有、已脱敏 + 截断）时折叠展示，可复制；无摘录不画假 I/O。
 * 根 AGENT 在上，其子 TOOL 缩进；挂不到根的 TOOL 仍按到达序列出。
 */
export function AiTraceSpanTree({
  trace,
  className,
  waterfall = false,
}: {
  trace: AiAgentTrace
  className?: string
  /** 阶段 2.3（Langfuse 式）：每个节点右侧加耗时瀑布条（相对本轮起点的偏移 + 时长），只用真实时钟，缺就不画。 */
  waterfall?: boolean
}) {
  const { t } = useTranslation('sites')
  const spans = displayableTraceSpans(trace)
  if (spans.length === 0) return null

  const byId = new Map(spans.map((span) => [span.spanId, span]))
  const roots = spans.filter(
    (span) =>
      span.spanId === trace.rootSpanId ||
      span.parentSpanId == null ||
      !byId.has(span.parentSpanId),
  )
  // 根优先 AGENT；其余按原序。若 rootSpanId 命中则只以它为根。
  const rootSpan = byId.get(trace.rootSpanId)
  const orderedRoots = rootSpan
    ? [rootSpan, ...roots.filter((span) => span.spanId !== rootSpan.spanId)]
    : roots
  const attached = new Set<string>()

  function childrenOf(parentId: string) {
    return spans.filter((span) => span.parentSpanId === parentId)
  }

  function collectAttached(spanId: string) {
    attached.add(spanId)
    for (const child of childrenOf(spanId)) collectAttached(child.spanId)
  }
  for (const root of orderedRoots) collectAttached(root.spanId)

  const orphanTools = spans.filter((span) => span.kind === 'TOOL' && !attached.has(span.spanId))

  const traceStart = Date.parse(trace.startedAt)
  const spanDurations = spans.map((span) => (typeof span.durationMs === 'number' ? span.durationMs : 0))
  const totalMs = Math.max(typeof trace.durationMs === 'number' ? trace.durationMs : 0, ...spanDurations, 1)

  function renderBar(span: AiAgentSpan) {
    const isRoot = span.spanId === trace.rootSpanId
    const duration = typeof span.durationMs === 'number' ? span.durationMs : isRoot ? trace.durationMs ?? null : null
    const started = span.startedAt ? Date.parse(span.startedAt) : Number.NaN
    const offset = Number.isFinite(started) && Number.isFinite(traceStart) ? Math.max(0, started - traceStart) : 0
    const left = Math.min(100, (offset / totalMs) * 100)
    const width = duration == null ? 0 : Math.max(1, Math.min(100 - left, (duration / totalMs) * 100))
    return (
      <span className="flex w-40 shrink-0 items-center gap-2 max-sm:w-24" data-testid="trace-span-bar">
        <span className="relative h-1.5 min-w-0 flex-1 rounded-v5-xs bg-v5-hover" aria-hidden>
          {duration == null ? null : (
            <span
              className={cn(
                'absolute inset-y-0 rounded-v5-xs',
                span.status === 'error' ? 'bg-v5-danger' : span.kind === 'MODEL' ? 'bg-v5-accent' : 'bg-v5-tertiary',
              )}
              style={{ left: `${left}%`, width: `${width}%` }}
            />
          )}
        </span>
        <span className="w-12 shrink-0 text-right text-v5-label tabular-nums text-v5-tertiary" data-testid="trace-span-duration">
          {duration == null ? '—' : `${duration} ms`}
        </span>
      </span>
    )
  }

  function renderSpan(span: AiAgentSpan, depth: number, isLast: boolean) {
    const kids = childrenOf(span.spanId)
    return (
      <li key={span.spanId} className="text-v5-sm">
        <div className="flex justify-between gap-2" style={depth > 0 ? { paddingLeft: depth * 12 } : undefined}>
          <span className="flex min-w-0 items-center gap-1.5 truncate font-mono text-admin">
            {depth > 0 ? (
              <span className="shrink-0 text-admin-muted" aria-hidden>
                {isLast ? '└' : '├'}
              </span>
            ) : null}
            {span.status === 'running' ? (
              <span className="inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-info" aria-hidden />
            ) : null}
            <span
              className="truncate"
              data-testid={
                span.kind === 'TOOL' ? 'trace-span-tool' : span.kind === 'MODEL' ? 'trace-span-model' : 'trace-span-agent'
              }
            >
              {span.name}
            </span>
            {span.kind === 'MODEL' ? <ModelSpanFacts span={span} /> : null}
          </span>
          <span className="flex shrink-0 items-center gap-3">
            {waterfall ? renderBar(span) : null}
            <span className={cn('shrink-0', SPAN_STATUS_CLASS[span.status])}>
              {t(
                `aiWorkspace.preview.run.toolState.${
                  span.status === 'error' ? 'failed' : span.status === 'ok' ? 'ok' : 'running'
                }`,
              )}
            </span>
          </span>
        </div>
        <AiTraceSpanIo span={span} indent={depth > 0 ? depth * 12 + 12 : 0} />
        {kids.length ? (
          <ul className="mt-0.5 space-y-0.5">
            {kids.map((child, index) => renderSpan(child, depth + 1, index === kids.length - 1))}
          </ul>
        ) : null}
      </li>
    )
  }

  return (
    <ul className={cn('space-y-1', className)} data-testid="trace-span-tree">
      {orderedRoots.map((span, index) => renderSpan(span, 0, index === orderedRoots.length - 1))}
      {orphanTools.map((span, index) => renderSpan(span, orderedRoots.length ? 1 : 0, index === orphanTools.length - 1))}
    </ul>
  )
}

/** MODEL 节点只展示服务端真实回报的模型名 / 耗时 / token；缺什么就不写什么。 */
function ModelSpanFacts({ span }: { span: AiAgentSpan }) {
  const { t } = useTranslation('sites')
  const attributes = span.attributes ?? {}
  const facts: string[] = []
  if (typeof attributes.model === 'string' && attributes.model) facts.push(attributes.model)
  if (typeof span.durationMs === 'number') facts.push(`${span.durationMs} ms`)
  const inputTokens = typeof attributes.inputTokens === 'number' ? attributes.inputTokens : null
  const outputTokens = typeof attributes.outputTokens === 'number' ? attributes.outputTokens : null
  if (inputTokens != null || outputTokens != null) {
    facts.push(
      t('aiWorkspace.preview.run.modelSpanTokens', {
        input: inputTokens ?? '—',
        output: outputTokens ?? '—',
      }),
    )
  }
  if (facts.length === 0) return null
  return (
    <span className="truncate text-admin-muted" data-testid="trace-span-model-facts">
      {facts.join(' · ')}
    </span>
  )
}

function spanIoText(value: unknown): string | null {
  if (value == null) return null
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function AiTraceSpanIoBlock({ label, text, testId }: { label: string; text: string; testId: string }) {
  const { t } = useTranslation('common')

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(t('actions.copied'))
    } catch {
      toast.error(t('error.unknown'))
    }
  }

  return (
    <div className="space-y-0.5">
      <div className="flex items-center justify-between gap-2 text-admin-muted">
        <span>{label}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="admin-focus-ring inline-flex items-center rounded p-0.5 transition hover:bg-admin-surface-muted"
          title={t('actions.copy')}
          aria-label={`${t('actions.copy')} ${label}`}
          data-testid={`${testId}-copy`}
        >
          <Copy className="h-3 w-3" aria-hidden />
        </button>
      </div>
      <pre
        className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-admin-surface-muted p-1.5 font-mono text-v5-sm leading-snug text-admin"
        data-testid={testId}
      >
        {text}
      </pre>
    </div>
  )
}

/** 单节点 I/O 摘录：默认折叠；截断 / 省略 / 超预算丢弃都明示，不猜测原文。 */
function AiTraceSpanIo({ span, indent }: { span: AiAgentSpan; indent: number }) {
  const { t } = useTranslation('sites')
  const input = spanIoText(span.input)
  const output = spanIoText(span.output)
  const attributes = span.attributes ?? {}
  const truncated = attributes.ioTruncated === true
  const omitted = attributes.outputOmitted === true
  const dropped = attributes.ioDropped === true
  const expired = attributes.ioExpired === true
  if (input == null && output == null && !omitted && !dropped && !expired) return null
  return (
    <details
      className="mt-0.5 text-v5-sm"
      style={indent ? { paddingLeft: indent } : undefined}
      data-testid="trace-span-io"
    >
      <summary className="admin-focus-ring cursor-pointer select-none rounded text-admin-muted hover:text-admin">
        {t('aiWorkspace.preview.run.spanIo.summary')}
        {truncated ? (
          <span className="ml-1.5 text-warning-emphasis" data-testid="trace-span-io-truncated">
            {t('aiWorkspace.preview.run.spanIo.truncated')}
          </span>
        ) : null}
        {expired ? (
          <span className="ml-1.5 text-admin-muted" data-testid="trace-span-io-expired">
            {t('aiWorkspace.preview.run.spanIo.expired')}
          </span>
        ) : null}
      </summary>
      <div className="mt-1 space-y-1.5">
        {input != null ? (
          <AiTraceSpanIoBlock
            label={t('aiWorkspace.preview.run.spanIo.input')}
            text={input}
            testId="trace-span-input"
          />
        ) : null}
        {output != null ? (
          <AiTraceSpanIoBlock
            label={t('aiWorkspace.preview.run.spanIo.output')}
            text={output}
            testId="trace-span-output"
          />
        ) : null}
        {omitted ? <p className="text-admin-muted">{t('aiWorkspace.preview.run.spanIo.outputOmitted')}</p> : null}
        {dropped ? <p className="text-admin-muted">{t('aiWorkspace.preview.run.spanIo.dropped')}</p> : null}
        {expired ? <p className="text-admin-muted">{t('aiWorkspace.preview.run.spanIo.expiredNote')}</p> : null}
      </div>
    </details>
  )
}

/** 仅拼接真实提供的用量字段；全缺时由调用方走「未提供」。 */
export function AiRunUsageLine({ usage }: { usage: AiRunUsage }) {
  const { t } = useTranslation('sites')
  if (!usageHasAny(usage)) {
    return <p className="font-mono text-v5-sm text-admin-muted">{t('aiWorkspace.preview.run.notProvided')}</p>
  }
  return (
    <p className="font-mono text-v5-sm text-admin-muted">
      {t('aiWorkspace.runMeta.usage', {
        requests: usage.requests ?? '—',
        toolCalls: usage.toolCalls ?? '—',
        inputTokens: usage.inputTokens ?? '—',
        outputTokens: usage.outputTokens ?? '—',
      })}
    </p>
  )
}

/** 会话消息下的运行元数据：用量 / 工具轨迹 / 生效 skills（仅后台观测）。 */
export function AiRunMetaSummary({ meta }: { meta: AiRunMeta }) {
  const { t } = useTranslation('sites')
  const historySpans = displayableTraceSpans(meta.trace ?? null)
  return (
    <div className="mt-2 space-y-1 border-t border-admin pt-2">
      {/* 归属（r{n} · 线上 / 工作副本）与用量同一行：归属在前，作为这一轮「跑的是哪一版」的第一信息。 */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {meta.bundle?.source === 'LIVE' && meta.bundle.revisionNo != null ? (
          <p
            className="rounded-md bg-admin-surface-muted px-1.5 py-0.5 font-mono text-v5-sm text-admin"
            data-testid="run-meta-bundle"
          >
            {t('aiWorkspace.runMeta.bundleLive', { revisionNo: meta.bundle.revisionNo })}
          </p>
        ) : meta.bundle?.source === 'WORKING_COPY' ? (
          <p
            className="rounded-md bg-admin-surface-muted px-1.5 py-0.5 font-mono text-v5-sm text-admin"
            data-testid="run-meta-bundle"
          >
            {t('aiWorkspace.runMeta.bundleWorkingCopy')}
          </p>
        ) : null}
        <AiRunUsageLine usage={meta.usage} />
      </div>
      {meta.tools.length ? (
        <ul className="flex flex-wrap gap-1">
          {meta.tools.map((tool, index) => (
            <li
              key={`${tool.name}-${index}`}
              className={`rounded-md px-1.5 py-0.5 font-mono text-v5-sm ${
                tool.ok ? 'bg-success-muted text-success-emphasis' : 'bg-danger-muted text-danger-emphasis'
              }`}
              title={t(`aiWorkspace.preview.run.toolState.${tool.ok ? 'ok' : 'failed'}`)}
            >
              {tool.name}
            </li>
          ))}
        </ul>
      ) : null}
      {historySpans.length && meta.trace ? (
        <div className="pt-1">
          <p className="mb-1 text-v5-sm text-admin-muted">{t('aiWorkspace.runMeta.traceTree')}</p>
          <AiTraceSpanTree trace={meta.trace} />
        </div>
      ) : null}
      {/* skills / 模型 / 模式：短条目并成一个换行流，而不是每项独占一行。 */}
      {meta.skillsApplied.length ||
      meta.model ||
      (meta.requestedModel && meta.model && modelPartOfSpec(meta.requestedModel) !== meta.model) ||
      meta.mode ? (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {meta.skillsApplied.length ? (
            <p className="text-v5-sm text-admin-muted">
              {t('aiWorkspace.runMeta.skills', { ids: meta.skillsApplied.join(', ') })}
            </p>
          ) : null}
          {meta.model ? (
            <p className="font-mono text-v5-sm text-admin-muted">
              {t('aiWorkspace.runMeta.modelActual', { model: meta.model })}
            </p>
          ) : null}
          {meta.requestedModel && meta.model && modelPartOfSpec(meta.requestedModel) !== meta.model ? (
            <p className="font-mono text-v5-sm text-admin-muted">
              {t('aiWorkspace.runMeta.modelRequested', { model: meta.requestedModel })}
            </p>
          ) : null}
          {meta.mode ? (
            <p className="text-v5-sm text-admin-muted">{t('aiWorkspace.runMeta.mode', { mode: meta.mode })}</p>
          ) : null}
        </div>
      ) : null}
      {meta.citations?.length ? (
        <ul className="space-y-0.5">
          {meta.citations.map((citation, index) => (
            <li key={`${citation.sourceId}-${citation.chunkIndex}-${index}`} className="text-v5-sm text-admin-muted">
              {t('aiWorkspace.runMeta.citation', {
                n: citation.cite ?? index + 1,
                title: citation.title || citation.sourceId,
                location: citationLocationText(citation, t),
              })}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function citationLocationText(
  citation: AiCitation,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const page = citation.location?.page
  if (typeof page === 'number' && page > 0) {
    return ` · ${t('aiWorkspace.preview.citations.page', { page })}`
  }
  const sheet = citation.location?.sheet
  return sheet ? ` · ${sheet}` : ''
}
