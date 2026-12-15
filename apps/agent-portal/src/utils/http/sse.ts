import { apiUrl } from '@/config/env'
import type { AgentAiChatRequest, AgentAiCitation, AgentSearchSummary } from '@/types/api'
import { getAccessToken } from '@/utils/token'

import { ApiError } from './apiError'
import { refreshAccessToken } from './axios'
import { SseBufferLimitError, SseIncrementalParser } from './sseIncrementalParser'

const STREAM_TIMEOUT_MS = 130_000

export type AgentSseEvent =
  | { event: 'START' }
  | { event: 'TEXT_DELTA'; delta: string }
  | { event: 'THINKING'; delta: string }
  | { event: 'TOOL_START'; toolName: string; toolCallId: string }
  | {
      event: 'TOOL_RESULT'
      toolName: string
      toolCallId: string
      ok: boolean
      summary?: AgentSearchSummary
    }
  | { event: 'DONE'; reply: string; providerStatus: string; citations?: AgentAiCitation[] }
  | { event: 'CONVERSATION'; conversationId: string }
  | { event: 'ERROR'; errorCode: string }

export async function streamAgentChat(
  agentId: string,
  body: AgentAiChatRequest,
  onEvent: (event: AgentSseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  await readStream(agentId, body, onEvent, signal, false)
}

async function readStream(
  agentId: string,
  body: AgentAiChatRequest,
  onEvent: (event: AgentSseEvent) => void,
  signal: AbortSignal | undefined,
  retried: boolean,
): Promise<void> {
  const controller = new AbortController()
  let timedOut = false
  const timeoutId = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, STREAM_TIMEOUT_MS)
  const abortFromCaller = () => controller.abort()
  signal?.addEventListener('abort', abortFromCaller)

  try {
    const headers = new Headers({
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
    })
    const token = getAccessToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)

    const response = await fetch(apiUrl(`/api/agent/${agentId}/ai/chat/stream`), {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })

    if (response.status === 401 && !retried) {
      await response.body?.cancel()
      await refreshAccessToken()
      await readStream(agentId, body, onEvent, signal, true)
      return
    }

    if (!response.ok) {
      const failure = await readErrorBody(response)
      throw new ApiError(failure.message, { status: response.status, code: failure.code })
    }

    const contentType = response.headers.get('content-type') ?? ''
    if (contentType.includes('application/json')) {
      const failure = await readErrorBody(response)
      throw new ApiError(failure.message, { status: response.status, code: failure.code })
    }

    await consumeSse(response, onEvent)
  } catch (error) {
    if (timedOut) throw new ApiError('等待回复超时')
    throw error
  } finally {
    window.clearTimeout(timeoutId)
    signal?.removeEventListener('abort', abortFromCaller)
  }
}

async function consumeSse(response: Response, onEvent: (event: AgentSseEvent) => void): Promise<void> {
  const reader = response.body?.getReader()
  if (!reader) throw new ApiError('响应没有可读内容')

  const parser = new SseIncrementalParser()
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (value) dispatchFrames(parser.push(value), onEvent)
    }
    dispatchFrames(parser.finish(), onEvent)
  } catch (error) {
    if (error instanceof SseBufferLimitError) {
      throw new ApiError(error.message)
    }
    throw error
  }
}

function dispatchFrames(frames: string[], onEvent: (event: AgentSseEvent) => void): void {
  for (const raw of frames) {
    const event = parseFrame(raw)
    if (event) onEvent(event)
  }
}

/** 单帧 → AgentSseEvent；供单测与 consumeSse 共用。 */
export function parseFrame(raw: string): AgentSseEvent | null {
  let eventName = ''
  const dataLines: string[] = []
  for (const line of raw.split('\n')) {
    if (!line || line.startsWith(':')) continue
    const colon = line.indexOf(':')
    if (colon === -1) continue
    const field = line.slice(0, colon)
    let value = line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'event') eventName = value
    if (field === 'data') dataLines.push(value)
  }
  if (!eventName) return null

  let data: unknown = {}
  const payload = dataLines.join('\n')
  if (payload) {
    try {
      data = JSON.parse(payload) as unknown
    } catch {
      throw new ApiError(`无法解析 ${eventName} 事件`)
    }
  }
  return toAgentEvent(eventName, data)
}

function toAgentEvent(eventName: string, data: unknown): AgentSseEvent | null {
  const record = isRecord(data) ? data : {}
  switch (eventName) {
    case 'START':
      return { event: 'START' }
    case 'TEXT_DELTA':
      return { event: 'TEXT_DELTA', delta: readDelta(record) }
    case 'THINKING':
      return { event: 'THINKING', delta: readDelta(record) }
    case 'TOOL_START':
      return {
        event: 'TOOL_START',
        toolName: readString(record, 'toolName'),
        toolCallId: readString(record, 'toolCallId'),
      }
    case 'TOOL_RESULT':
      return {
        event: 'TOOL_RESULT',
        toolName: readString(record, 'toolName'),
        toolCallId: readString(record, 'toolCallId'),
        ok: record.ok === true,
        summary: readSearchSummary(record),
      }
    case 'DONE':
      return {
        event: 'DONE',
        reply: readString(record, 'reply'),
        providerStatus: readString(record, 'providerStatus'),
        citations: readCitations(record),
      }
    case 'CONVERSATION':
      return { event: 'CONVERSATION', conversationId: readConversationId(record) }
    case 'ERROR':
      return { event: 'ERROR', errorCode: readString(record, 'errorCode') }
    default:
      return null
  }
}

/**
 * agent-services 的 TEXT_DELTA 同时带 text 与 delta，两者是同一段增量。
 * Java 原样转发。两个都接起来会把回复写两遍，所以只取 delta，没有 delta 时才用 text。
 */
function readDelta(record: Record<string, unknown>): string {
  if (typeof record.delta === 'string') return record.delta
  if (typeof record.text === 'string') return record.text
  return ''
}

function readConversationId(record: Record<string, unknown>): string {
  const value = record.conversationId
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value)
  return ''
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value : ''
}

/** 知识搜索摘要：字段缺失或格式不对时整段丢弃，不让事件解析失败。 */
function readSearchSummary(record: Record<string, unknown>): AgentSearchSummary | undefined {
  const raw = record.summary
  if (!isRecord(raw)) return undefined
  const sources: AgentAiCitation[] = []
  if (Array.isArray(raw.sources)) {
    for (const item of raw.sources) {
      const citation = readCitation(item)
      if (citation) sources.push(citation)
    }
  }
  return {
    query: typeof raw.query === 'string' ? raw.query : '',
    hitCount: typeof raw.hitCount === 'number' ? raw.hitCount : sources.length,
    sources,
  }
}

/**
 * 没有 grounding 时 citations 不出现，Java 也可能发送空数组。
 * 缺失、非数组，或没有任何格式正确的条目时为 undefined，不让 DONE 解析失败。
 */
function readCitations(record: Record<string, unknown>): AgentAiCitation[] | undefined {
  if (!Object.prototype.hasOwnProperty.call(record, 'citations') || record.citations == null) return undefined
  if (!Array.isArray(record.citations)) return undefined
  const citations: AgentAiCitation[] = []
  for (const item of record.citations) {
    const citation = readCitation(item)
    if (!citation) continue
    citations.push(citation)
  }
  return citations.length > 0 ? citations : undefined
}

function readCitation(value: unknown): AgentAiCitation | null {
  if (!isRecord(value)) return null
  const { sourceId, chunkIndex, score } = value
  if (typeof sourceId !== 'string' || sourceId.length === 0) return null
  if (typeof chunkIndex !== 'number' || !Number.isInteger(chunkIndex)) return null
  if (typeof score !== 'number' || !Number.isFinite(score)) return null
  const citation: AgentAiCitation = { sourceId, chunkIndex, score }
  if (typeof value.title === 'string' && value.title.length > 0) citation.title = value.title
  if (typeof value.cite === 'number' && Number.isInteger(value.cite)) citation.cite = value.cite
  if (isRecord(value.location)) {
    const location: NonNullable<AgentAiCitation['location']> = {}
    if (typeof value.location.page === 'number' && Number.isInteger(value.location.page)) {
      location.page = value.location.page
    }
    if (typeof value.location.sheet === 'string' && value.location.sheet.length > 0) {
      location.sheet = value.location.sheet
    }
    if (typeof value.location.rowStart === 'number' && Number.isInteger(value.location.rowStart)) {
      location.rowStart = value.location.rowStart
    }
    if (typeof value.location.rowEnd === 'number' && Number.isInteger(value.location.rowEnd)) {
      location.rowEnd = value.location.rowEnd
    }
    if (location.page != null || location.sheet || location.rowStart != null || location.rowEnd != null) {
      citation.location = location
    }
  }
  return citation
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function readErrorBody(response: Response): Promise<{ message: string; code: number | null }> {
  try {
    const body = (await response.json()) as { message?: unknown; code?: unknown }
    const message = typeof body.message === 'string' && body.message ? body.message : `请求失败（HTTP ${response.status}）`
    const code = typeof body.code === 'number' ? body.code : null
    return { message, code }
  } catch {
    return { message: `请求失败（HTTP ${response.status}）`, code: null }
  }
}
