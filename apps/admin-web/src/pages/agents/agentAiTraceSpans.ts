import type { AiAgentSpan, AiAgentTrace } from '@/types/ai'

/** 仅 AGENT + TOOL；其它 kind 丢弃，禁止 PREPARE/MODEL 假树。 */
export function displayableTraceSpans(trace: AiAgentTrace | null | undefined): AiAgentSpan[] {
  if (!trace?.spans?.length) return []
  return trace.spans.filter((span) => span.kind === 'AGENT' || span.kind === 'TOOL')
}
