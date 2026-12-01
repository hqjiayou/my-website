import { describe, expect, it } from 'vitest'

import {
  SseBufferLimitError,
  SseIncrementalParser,
  legacyExtractFrames,
} from './sseIncrementalParser'

const encoder = new TextEncoder()

function pushAll(parser: SseIncrementalParser, chunks: Uint8Array[]): string[] {
  const frames: string[] = []
  for (const chunk of chunks) {
    frames.push(...parser.push(chunk))
  }
  frames.push(...parser.finish())
  return frames
}

function splitBytes(bytes: Uint8Array, sizes: number[]): Uint8Array[] {
  const chunks: Uint8Array[] = []
  let offset = 0
  let i = 0
  while (offset < bytes.length) {
    const size = sizes[i++ % sizes.length] ?? 1
    chunks.push(bytes.slice(offset, offset + size))
    offset += size
  }
  return chunks
}

function frame(event: string, data: string): string {
  return `event: ${event}\ndata: ${data}\n\n`
}

describe('legacy CRLF 跨 chunk 伪空行（旧 bug 复现）', () => {
  it('跨 chunk 的 \\r|\\n 被旧逻辑拆成伪空行，提前切出不完整帧', () => {
    // 多行 data：CRLF 的 CR 在 chunk1 末尾、LF 在 chunk2 开头
    const chunk1 = 'event: TEXT_DELTA\ndata: {"a":1,\r'
    const chunk2 = '\n "b":2}\r\n\r\n'
    const { frames } = legacyExtractFrames([chunk1, chunk2])

    // 旧逻辑：chunk1 末尾 `\r` 先被 replace 成 `\n`，再与 chunk2 开头 `\n` 拼出 `\n\n`
    expect(frames).toHaveLength(2)
    expect(frames[0]).toBe('event: TEXT_DELTA\ndata: {"a":1,')
    expect(frames[1]).toBe(' "b":2}')
    expect(() => JSON.parse(frames[0]!.slice(frames[0]!.indexOf('{')))).toThrow()
  })

  it('新解析器在相同切分下保持完整单帧', () => {
    const chunk1 = encoder.encode('event: TEXT_DELTA\ndata: {"a":1,\r')
    const chunk2 = encoder.encode('\n "b":2}\r\n\r\n')
    const frames = pushAll(new SseIncrementalParser(), [chunk1, chunk2])
    expect(frames).toEqual(['event: TEXT_DELTA\ndata: {"a":1,\n "b":2}'])
    expect(JSON.parse('{"a":1,\n "b":2}')).toEqual({ a: 1, b: 2 })
  })
})

describe('SseIncrementalParser', () => {
  it('UTF-8 多字节跨包不乱码', () => {
    const text = '你好🙂世界'
    const body = encoder.encode(frame('TEXT_DELTA', JSON.stringify({ delta: text })))
    const frames = pushAll(new SseIncrementalParser(), splitBytes(body, [1]))
    expect(frames).toHaveLength(1)
    expect(frames[0]).toContain(text)
    expect(frames[0]).not.toContain('\uFFFD')
  })

  it('CRLF 跨包：\\r 与 \\n 分属不同 chunk 仍是单换行', () => {
    const frames = pushAll(new SseIncrementalParser(), [
      encoder.encode('event: START\ndata: {}\r'),
      encoder.encode('\n\nevent: DONE\rdata: {"reply":"x"}\r\n\r\n'),
    ])
    expect(frames).toEqual(['event: START\ndata: {}', 'event: DONE\ndata: {"reply":"x"}'])
  })

  it('任意位置切 chunk 与整包结果一致', () => {
    const body =
      frame('START', '{}') +
      frame('TEXT_DELTA', '{"delta":"Hello "}') +
      frame('TEXT_DELTA', '{"delta":"world"}') +
      frame('DONE', '{"reply":"Hello world","providerStatus":"LIVE"}')
    const bytes = encoder.encode(body)
    const whole = pushAll(new SseIncrementalParser(), [bytes])
    for (const sizes of [[1], [2], [3, 1, 7], [5, 11], [bytes.length - 1, 1]]) {
      expect(pushAll(new SseIncrementalParser(), splitBytes(bytes, sizes))).toEqual(whole)
    }
  })

  it('多行 data: 合并保留换行', () => {
    const raw = 'event: TEXT_DELTA\ndata: {"delta":"a"\ndata: ,"more":true}\n\n'
    const frames = pushAll(new SseIncrementalParser(), [encoder.encode(raw)])
    expect(frames).toEqual(['event: TEXT_DELTA\ndata: {"delta":"a"\ndata: ,"more":true}'])
  })

  it('注释行与未知字段不产生额外帧边界', () => {
    const raw = ': keep-alive\n\nevent: START\ndata: {}\n\n'
    const frames = pushAll(new SseIncrementalParser(), [encoder.encode(raw)])
    expect(frames).toEqual([': keep-alive', 'event: START\ndata: {}'])
  })

  it('同包多事件一次 push 全部切出', () => {
    const raw = frame('START', '{}') + frame('DONE', '{"reply":"ok","providerStatus":"LIVE"}')
    const frames = pushAll(new SseIncrementalParser(), [encoder.encode(raw)])
    expect(frames).toHaveLength(2)
  })

  it('EOF：最后事件无双换行 → 未结束帧丢弃', () => {
    const parser = new SseIncrementalParser()
    expect(parser.push(encoder.encode('event: DONE\ndata: {"reply":"x"}'))).toEqual([])
    expect(parser.finish()).toEqual([])
    expect(parser.pendingBuffer).toBe('')
  })

  it('EOF：以空行结束的帧仍发出；悬挂 CR 可补成边界', () => {
    const parser = new SseIncrementalParser()
    parser.push(encoder.encode('event: START\ndata: {}\n\r'))
    expect(parser.hasPendingCr).toBe(true)
    expect(parser.finish()).toEqual(['event: START\ndata: {}'])
  })

  it('超长未完成缓冲抛 SseBufferLimitError', () => {
    const parser = new SseIncrementalParser(32)
    expect(() => parser.push(encoder.encode('x'.repeat(40)))).toThrow(SseBufferLimitError)
  })

  it('单独 CR 视为换行', () => {
    const frames = pushAll(new SseIncrementalParser(), [
      encoder.encode('event: START\rdata: {}\r\r'),
    ])
    expect(frames).toEqual(['event: START\ndata: {}'])
  })
})
