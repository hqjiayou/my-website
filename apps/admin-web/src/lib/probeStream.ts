/**
 * 探針預覽 SSE 消費（#299 批三 A，§9-5）：必須認終態。
 * 只有收到 DONE 事件才算完成；流截斷/無終態/ERROR 一律拋錯判未完成，
 * 絕不拿半截文本去判定 pass。取消（AbortSignal）原樣拋 AbortError。
 */

export class ProbeStreamIncompleteError extends Error {
  constructor(message = 'probe stream ended without DONE (truncated)') {
    super(message)
    this.name = 'ProbeStreamIncompleteError'
  }
}

function parseBlock(
  block: string,
): { event: string; payload: Record<string, unknown>; malformed?: boolean } | null {
  let event = ''
  const dataLines: string[] = []
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
  }
  if (!event && !dataLines.length) return null
  let payload: Record<string, unknown> = {}
  if (dataLines.length) {
    try {
      payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>
    } catch {
      // 壞 JSON 幀不作證據：標 malformed，DONE 壞幀不認終態（截斷判 incomplete）
      return { event, payload: {}, malformed: true }
    }
  }
  return { event, payload }
}

export async function consumeProbeStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): Promise<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  let sawDone = false

  const handle = (block: string) => {
    const parsed = parseBlock(block)
    if (!parsed) return
    if (parsed.event === 'TEXT_DELTA' && typeof parsed.payload.delta === 'string') {
      text += parsed.payload.delta
    } else if (parsed.event === 'DONE' && !parsed.malformed) {
      sawDone = true
    } else if (parsed.event === 'ERROR') {
      throw new Error(
        typeof parsed.payload.message === 'string' ? parsed.payload.message : 'probe run error',
      )
    }
  }

  const onAbort = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    for (;;) {
      signal?.throwIfAborted()
      const { done, value } = await reader.read()
      signal?.throwIfAborted()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n\n')
      buffer = parts.pop() ?? ''
      for (const block of parts) handle(block)
    }
    // 尾幀可能無 \n\n 結尾：仍要認 DONE，否則完整流被誤判截斷
    buffer += decoder.decode()
    if (buffer.trim()) handle(buffer)
  } finally {
    signal?.removeEventListener('abort', onAbort)
    void reader.cancel().catch(() => undefined)
  }
  signal?.throwIfAborted()
  if (!sawDone) throw new ProbeStreamIncompleteError()
  return text
}
