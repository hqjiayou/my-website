/**
 * Admin 预览 SSE mock 事件流 helper。
 * 事件名对齐 Java AgentStreamListener / admin preview 转发：
 * CONVERSATION | START | THINKING | TOOL_START | TOOL_RESULT | TEXT_DELTA | DONE | ERROR
 * （VISUALIZATION 可选）。不改 previewChat 业务；供 Debug e2e / gate 复用。
 */

export type PreviewSseFrameOptions = {
  conversationId?: number
  text?: string
  model?: string
  skillsApplied?: string[]
  skillsMissing?: string[]
  includeThinking?: boolean
  includeToolRound?: boolean
  /** 为 true 时 DONE 附带 schemaVersion=2 真实 AGENT+MODEL+TOOL spans（禁止假 PREPARE）。 */
  includeTrace?: boolean
}

/** 契约对齐的最小 DONE.trace（schemaVersion=2：AGENT 根 + 两次真实计时的 MODEL + 可选 TOOL）。 */
export function buildMockDoneTrace(options: {
  toolName?: string
  toolCallId?: string
  includeTool?: boolean
} = {}) {
  const includeTool = options.includeTool !== false
  const rootSpanId = 'span-agent-root'
  const toolCallId = options.toolCallId ?? 't1'
  const toolName = options.toolName ?? 'kb_search'
  const spans = [
    {
      spanId: rootSpanId,
      parentSpanId: null,
      kind: 'AGENT',
      name: 'Agent execution',
      status: 'ok',
      startedAt: '2026-12-10T12:00:00.000Z',
      endedAt: '2026-12-10T12:00:01.200Z',
      durationMs: 1200,
      attributes: {},
      input: null,
      output: null,
    },
  ]
  spans.push({
    spanId: 'span-model-1',
    parentSpanId: rootSpanId,
    kind: 'MODEL',
    name: 'Model call',
    status: 'ok',
    startedAt: '2026-12-10T12:00:00.010Z',
    endedAt: '2026-12-10T12:00:00.090Z',
    durationMs: 80,
    attributes: { requestIndex: 1, model: 'muse-wonder-1.0', inputTokens: 120, outputTokens: 12 },
    input: null,
    output: null,
  })
  if (includeTool) {
    spans.push({
      spanId: 'span-tool-1',
      parentSpanId: rootSpanId,
      kind: 'TOOL',
      name: toolName,
      status: 'ok',
      startedAt: '2026-12-10T12:00:00.100Z',
      endedAt: '2026-12-10T12:00:00.180Z',
      durationMs: 80,
      attributes: { toolCallId, ok: true, ioTruncated: true },
      // BE-1d：Preview TOOL 节点带脱敏 + 截断后的文本摘录。
      input: '{"query": "opening hours", "api_key": "[redacted]"}',
      output: 'Opening hours: 9:00–18:00 …[truncated]',
    })
  }
  spans.push({
    spanId: 'span-model-2',
    parentSpanId: rootSpanId,
    kind: 'MODEL',
    name: 'Model call',
    status: 'ok',
    startedAt: '2026-12-10T12:00:00.200Z',
    endedAt: '2026-12-10T12:00:01.150Z',
    durationMs: 950,
    attributes: { requestIndex: 2, model: 'muse-wonder-1.0' },
    input: null,
    output: null,
  })
  return {
    traceId: '019a0000-0000-7000-8000-0000000000aa',
    schemaVersion: 2,
    source: 'ADMIN_PREVIEW',
    status: 'completed',
    startedAt: '2026-12-10T12:00:00.000Z',
    endedAt: '2026-12-10T12:00:01.200Z',
    durationMs: 1200,
    rootSpanId,
    spans,
  }
}

/** 单帧：`event: NAME\\ndata: JSON\\n\\n` */
export function sseFrame(event: string, payload: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`
}

/** 最小可消费成功流：conversation → start → text → done。 */
export function buildMinimalPreviewSseBody(options: PreviewSseFrameOptions = {}): string {
  const conversationId = options.conversationId ?? 101
  const text = options.text ?? 'Mock preview reply.'
  const model = options.model ?? 'openai:gpt-test'
  return (
    sseFrame('CONVERSATION', { conversationId }) +
    sseFrame('START', {
      skillsApplied: options.skillsApplied ?? [],
      skillsMissing: options.skillsMissing ?? [],
    }) +
    sseFrame('TEXT_DELTA', { delta: text }) +
    sseFrame('DONE', {
      model,
      todos: [],
      usage: null,
      citations: [],
    })
  )
}

/**
 * 完整一轮 mock 事件流（含 thinking / tool），对齐 check-preview-sse 契约字段。
 * 后续 Debug 测试可直接 fulfill 本 body。
 */
export function buildCompletePreviewSseBody(options: PreviewSseFrameOptions = {}): string {
  const conversationId = options.conversationId ?? 101
  const text = options.text ?? 'Mock preview reply with tool context.'
  const model = options.model ?? 'openai:gpt-test'
  const includeThinking = options.includeThinking !== false
  const includeToolRound = options.includeToolRound !== false

  let body =
    sseFrame('CONVERSATION', { conversationId }) +
    sseFrame('START', {
      skillsApplied: options.skillsApplied ?? ['orchestration'],
      skillsMissing: options.skillsMissing ?? [],
    })

  if (includeThinking) {
    body += sseFrame('THINKING', { delta: 'mock-think' })
  }
  if (includeToolRound) {
    body +=
      sseFrame('TOOL_START', { toolCallId: 't1', toolName: 'kb_search' }) +
      sseFrame('TOOL_RESULT', {
        toolCallId: 't1',
        toolName: 'kb_search',
        ok: true,
        summary: { query: 'mock', hitCount: 1 },
      })
  }

  const donePayload: Record<string, unknown> = {
    model,
    todos: [{ id: 't1', title: 'mock step', status: 'COMPLETED' }],
    usage: { requests: 1, toolCalls: includeToolRound ? 1 : 0, inputTokens: 8, outputTokens: 12 },
    citations: [{ sourceId: 's1', chunkIndex: 0, score: 0.9, cite: 1, title: 'Mock Doc' }],
  }
  if (options.includeTrace) {
    donePayload.trace = buildMockDoneTrace({
      includeTool: includeToolRound,
      toolName: 'kb_search',
      toolCallId: 't1',
    })
  }

  body += sseFrame('TEXT_DELTA', { delta: text }) + sseFrame('DONE', donePayload)

  return body
}

export function buildErrorPreviewSseBody(errorCode = 'SYSTEM_ERROR', message = 'mock preview failed'): string {
  return sseFrame('ERROR', { errorCode, message })
}

/** 无 DONE：对端提前关连接；前端应收尾为 interrupted，不得伪造 completed。 */
export function buildIncompletePreviewSseBody(options: PreviewSseFrameOptions = {}): string {
  const conversationId = options.conversationId ?? 101
  const text = options.text ?? 'Partial mock reply without DONE.'
  return (
    sseFrame('CONVERSATION', { conversationId }) +
    sseFrame('START', {
      skillsApplied: options.skillsApplied ?? [],
      skillsMissing: options.skillsMissing ?? [],
    }) +
    sseFrame('TEXT_DELTA', { delta: text })
  )
}

/** MODEL_ENTRY_UNAVAILABLE：用于验证只清发起请求的模式入口。 */
export function buildModelEntryUnavailableSseBody(
  message = 'entry not on chain',
): string {
  return sseFrame('ERROR', { errorCode: 'MODEL_ENTRY_UNAVAILABLE', message })
}
