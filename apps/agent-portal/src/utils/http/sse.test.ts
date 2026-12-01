import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from './apiError'
import { parseFrame, streamAgentChat, type AgentSseEvent } from './sse'
import { SseIncrementalParser } from './sseIncrementalParser'

vi.mock('@/config/env', () => ({
  apiUrl: (path: string) => path,
}))

vi.mock('@/utils/token', () => ({
  getAccessToken: vi.fn(() => 'token-1'),
}))

const refreshAccessToken = vi.fn(async () => 'token-2')
vi.mock('./axios', () => ({
  refreshAccessToken: () => refreshAccessToken(),
}))

const encoder = new TextEncoder()

function sseBody(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  let index = 0
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(chunks[index++])
      else controller.close()
    },
  })
}

function frame(event: string, payload: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`
}

describe('parseFrame', () => {
  it('解析已知事件；注释与未知事件返回 null', () => {
    expect(parseFrame(': ping')).toBeNull()
    expect(parseFrame('event: UNKNOWN\ndata: {}')).toBeNull()
    expect(parseFrame('event: START\ndata: {}')).toEqual({ event: 'START' })
    expect(parseFrame('event: TEXT_DELTA\ndata: {"delta":"hi"}')).toEqual({
      event: 'TEXT_DELTA',
      delta: 'hi',
    })
    expect(parseFrame('event: TEXT_DELTA\ndata: {"text":"fallback"}')).toEqual({
      event: 'TEXT_DELTA',
      delta: 'fallback',
    })
    expect(parseFrame('event: THINKING\ndata: {"delta":"…"}')).toEqual({
      event: 'THINKING',
      delta: '…',
    })
    expect(parseFrame('event: TOOL_START\ndata: {"toolName":"t","toolCallId":"1"}')).toEqual({
      event: 'TOOL_START',
      toolName: 't',
      toolCallId: '1',
    })
    expect(
      parseFrame('event: TOOL_RESULT\ndata: {"toolName":"t","toolCallId":"1","ok":true}'),
    ).toEqual({
      event: 'TOOL_RESULT',
      toolName: 't',
      toolCallId: '1',
      ok: true,
      summary: undefined,
    })
    expect(
      parseFrame(
        'event: DONE\ndata: {"reply":"r","providerStatus":"LIVE","citations":[{"sourceId":"s","chunkIndex":0,"score":0.9}]}',
      ),
    ).toEqual({
      event: 'DONE',
      reply: 'r',
      providerStatus: 'LIVE',
      citations: [{ sourceId: 's', chunkIndex: 0, score: 0.9 }],
    })
    expect(parseFrame('event: CONVERSATION\ndata: {"conversationId":"42"}')).toEqual({
      event: 'CONVERSATION',
      conversationId: '42',
    })
    expect(parseFrame('event: ERROR\ndata: {"errorCode":"SYSTEM_ERROR"}')).toEqual({
      event: 'ERROR',
      errorCode: 'SYSTEM_ERROR',
    })
  })

  it('多行 data: 拼接后再 JSON.parse', () => {
    const raw = 'event: TEXT_DELTA\ndata: {"delta":\ndata: "ab"}'
    expect(parseFrame(raw)).toEqual({ event: 'TEXT_DELTA', delta: 'ab' })
  })

  it('非法 JSON 抛 ApiError', () => {
    expect(() => parseFrame('event: TEXT_DELTA\ndata: {')).toThrow(ApiError)
    expect(() => parseFrame('event: TEXT_DELTA\ndata: {')).toThrow(/無法解析 TEXT_DELTA/)
  })
})

describe('streamAgentChat', () => {
  const originalFetch = globalThis.fetch
  const originalWindow = globalThis.window

  beforeEach(() => {
    refreshAccessToken.mockClear()
    refreshAccessToken.mockResolvedValue('token-2')
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    })
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    if (originalWindow === undefined) {
      // @ts-expect-error test cleanup
      delete globalThis.window
    } else {
      globalThis.window = originalWindow
    }
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('消费 SSE 流并保留事件顺序（含跨 chunk）', async () => {
    const body =
      frame('START', {}) +
      frame('TEXT_DELTA', { delta: '你好' }) +
      frame('DONE', { reply: '你好', providerStatus: 'LIVE' })
    const bytes = encoder.encode(body)
    const mid = Math.floor(bytes.length / 2)
    globalThis.fetch = vi.fn(async () =>
      new Response(sseBody([bytes.slice(0, mid), bytes.slice(mid)]), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    ) as unknown as typeof fetch

    const events: AgentSseEvent[] = []
    await streamAgentChat('1', { message: 'hi', mode: 'KEY' }, (event) => events.push(event))
    expect(events.map((event) => event.event)).toEqual(['START', 'TEXT_DELTA', 'DONE'])
    expect(events[1]).toEqual({ event: 'TEXT_DELTA', delta: '你好' })
  })

  it('401 后 refresh 再重试一次，且只 refresh 一次', async () => {
    const okBody = frame('START', {}) + frame('DONE', { reply: 'ok', providerStatus: 'LIVE' })
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(sseBody([encoder.encode('ignored')]), {
          status: 401,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(sseBody([encoder.encode(okBody)]), {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const events: AgentSseEvent[] = []
    await streamAgentChat('1', { message: 'hi', mode: 'KEY' }, (event) => events.push(event))
    expect(refreshAccessToken).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(events.map((event) => event.event)).toEqual(['START', 'DONE'])
  })

  it('调用方 AbortSignal 中止请求', async () => {
    const controller = new AbortController()
    globalThis.fetch = vi.fn((_url, init) => {
      const signal = init?.signal
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'))
        })
        controller.abort()
      })
    }) as unknown as typeof fetch

    await expect(
      streamAgentChat('1', { message: 'hi', mode: 'KEY' }, () => undefined, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('超时 abort 映射为 ApiError', async () => {
    vi.useFakeTimers()
    // useFakeTimers 之后再绑 window，使 sse.ts 的 window.setTimeout 走假时钟
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    })
    globalThis.fetch = vi.fn((_url, init) => {
      const signal = init?.signal
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          const error = new Error('Aborted')
          error.name = 'AbortError'
          reject(error)
        })
      })
    }) as unknown as typeof fetch

    const pending = streamAgentChat('1', { message: 'hi', mode: 'KEY' }, () => undefined)
    const expectation = expect(pending).rejects.toThrow('等待回覆逾時')
    await vi.advanceTimersByTimeAsync(130_000)
    await expectation
  })

  it('超长缓冲经 consumeSse 转为 ApiError', async () => {
    const parser = new SseIncrementalParser(8)
    expect(() => parser.push(encoder.encode('abcdefghijk'))).toThrow()

    globalThis.fetch = vi.fn(async () =>
      new Response(sseBody([encoder.encode('x'.repeat(1_048_577) + '\n\n')]), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    ) as unknown as typeof fetch

    await expect(
      streamAgentChat('1', { message: 'hi', mode: 'KEY' }, () => undefined),
    ).rejects.toBeInstanceOf(ApiError)
  })

  it('非法 JSON 帧在流中抛错', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(sseBody([encoder.encode('event: TEXT_DELTA\ndata: {\n\n')]), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    ) as unknown as typeof fetch

    await expect(
      streamAgentChat('1', { message: 'hi', mode: 'KEY' }, () => undefined),
    ).rejects.toThrow(/無法解析 TEXT_DELTA/)
  })
})
