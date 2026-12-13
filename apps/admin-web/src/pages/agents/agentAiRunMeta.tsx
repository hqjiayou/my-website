import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/cn'
import type { AiAgentSpan, AiAgentTrace, AiCitation, AiRunMeta, AiRunUsage } from '@/types/ai'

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

/** 仅 AGENT + TOOL；其它 kind 丢弃，禁止 PREPARE/MODEL 假树。 */
export function displayableTraceSpans(trace: AiAgentTrace | null | undefined): AiAgentSpan[] {
  if (!trace?.spans?.length) return []
  return trace.spans.filter((span) => span.kind === 'AGENT' || span.kind === 'TOOL')
}

const SPAN_STATUS_CLASS: Record<AiAgentSpan['status'], string> = {
  running: 'text-info-emphasis',
  ok: 'text-success-emphasis',
  error: 'text-danger-emphasis',
}

/**
 * 轻量只读 span 树：有真实 spans 才渲染；不画 Input/Output。
 * 根 AGENT 在上，其子 TOOL 缩进；挂不到根的 TOOL 仍按到达序列出。
 */
export function AiTraceSpanTree({
  trace,
  className,
}: {
  trace: AiAgentTrace
  className?: string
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

  function renderSpan(span: AiAgentSpan, depth: number, isLast: boolean) {
    const kids = childrenOf(span.spanId)
    return (
      <li key={span.spanId} className="text-xs">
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
            <span className="truncate" data-testid={span.kind === 'TOOL' ? 'trace-span-tool' : 'trace-span-agent'}>
              {span.name}
            </span>
          </span>
          <span className={cn('shrink-0', SPAN_STATUS_CLASS[span.status])}>
            {t(
              `aiWorkspace.preview.run.toolState.${
                span.status === 'error' ? 'failed' : span.status === 'ok' ? 'ok' : 'running'
              }`,
            )}
          </span>
        </div>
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

/** 仅拼接真实提供的用量字段；全缺时由调用方走「未提供」。 */
export function AiRunUsageLine({ usage }: { usage: AiRunUsage }) {
  const { t } = useTranslation('sites')
  if (!usageHasAny(usage)) {
    return <p className="font-mono text-xs text-admin-muted">{t('aiWorkspace.preview.run.notProvided')}</p>
  }
  return (
    <p className="font-mono text-xs text-admin-muted">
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
            className="rounded-md bg-admin-surface-muted px-1.5 py-0.5 font-mono text-xs text-admin"
            data-testid="run-meta-bundle"
          >
            {t('aiWorkspace.runMeta.bundleLive', { revisionNo: meta.bundle.revisionNo })}
          </p>
        ) : meta.bundle?.source === 'WORKING_COPY' ? (
          <p
            className="rounded-md bg-admin-surface-muted px-1.5 py-0.5 font-mono text-xs text-admin"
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
              className={`rounded-md px-1.5 py-0.5 font-mono text-xs ${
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
          <p className="mb-1 text-xs text-admin-muted">{t('aiWorkspace.runMeta.traceTree')}</p>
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
            <p className="text-xs text-admin-muted">
              {t('aiWorkspace.runMeta.skills', { ids: meta.skillsApplied.join(', ') })}
            </p>
          ) : null}
          {meta.model ? (
            <p className="font-mono text-xs text-admin-muted">
              {t('aiWorkspace.runMeta.modelActual', { model: meta.model })}
            </p>
          ) : null}
          {meta.requestedModel && meta.model && modelPartOfSpec(meta.requestedModel) !== meta.model ? (
            <p className="font-mono text-xs text-admin-muted">
              {t('aiWorkspace.runMeta.modelRequested', { model: meta.requestedModel })}
            </p>
          ) : null}
          {meta.mode ? (
            <p className="text-xs text-admin-muted">{t('aiWorkspace.runMeta.mode', { mode: meta.mode })}</p>
          ) : null}
        </div>
      ) : null}
      {meta.citations?.length ? (
        <ul className="space-y-0.5">
          {meta.citations.map((citation, index) => (
            <li key={`${citation.sourceId}-${citation.chunkIndex}-${index}`} className="text-xs text-admin-muted">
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
