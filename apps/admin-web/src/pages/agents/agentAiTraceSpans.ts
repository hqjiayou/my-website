import type { AiAgentSpan, AiAgentTrace } from '@/types/ai'

/** AGENT + TOOL，及 schemaVersion=2 的真实 MODEL；其它 kind 丢弃，禁止 PREPARE 等假节点。 */
export function displayableTraceSpans(trace: AiAgentTrace | null | undefined): AiAgentSpan[] {
  if (!trace?.spans?.length) return []
  return trace.spans.filter(
    (span) =>
      span.kind === 'AGENT' || span.kind === 'TOOL' || (span.kind === 'MODEL' && trace.schemaVersion === 2),
  )
}
