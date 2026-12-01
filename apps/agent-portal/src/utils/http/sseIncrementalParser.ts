/**
 * SSE 增量解析：字节 → UTF-8 文本 → 按空行切帧。
 *
 * 换行契约：
 * - `\r\n` / `\n` / 单独 `\r` 都视为一行结束；跨 chunk 的 `\r`+`\n` 合为单个换行，
 *   不会把半截 CRLF 提前归一成 `\n` 后再与下一 chunk 的 `\n` 拼出伪空行。
 * - 帧边界是归一化后的 `\n\n`（空行）。
 *
 * EOF 契约：
 * - 已以空行结束的帧在 `push` / `finish` 时发出。
 * - `finish` 时若仍有未以空行结束的残余缓冲，视为未结束帧并丢弃（不派发）。
 * - 解码器在 `finish` 时 flush；末尾悬挂的 `\r` 视为一个换行后再按上述规则处理。
 */

export const SSE_BUFFER_CHAR_LIMIT = 1_048_576

export class SseBufferLimitError extends Error {
  constructor(message = 'SSE 緩衝超過上限') {
    super(message)
    this.name = 'SseBufferLimitError'
  }
}

export class SseIncrementalParser {
  private readonly decoder = new TextDecoder('utf-8', { fatal: false })
  private buffer = ''
  /** 上一 chunk 末尾留下的 `\r`，等待判断是否与下一字节组成 `\r\n`。 */
  private pendingCr = false
  private readonly limit: number

  constructor(limit: number = SSE_BUFFER_CHAR_LIMIT) {
    this.limit = limit
  }

  /** 喂入原始字节；返回本轮新完成的帧（不含尾部空行）。 */
  push(chunk: Uint8Array): string[] {
    return this.pushText(this.decoder.decode(chunk, { stream: true }))
  }

  /**
   * 流结束：flush 解码器与悬挂 CR，返回本轮新完成的帧。
   * 仍残留的未结束帧不会返回（见文件头 EOF 契约）。
   */
  finish(): string[] {
    const frames = this.pushText(this.decoder.decode())
    if (this.pendingCr) {
      this.pendingCr = false
      this.buffer += '\n'
      this.ensureLimit()
      frames.push(...this.extractFrames())
    }
    // 未结束帧丢弃
    this.buffer = ''
    return frames
  }

  /** 测试/诊断：当前未成帧缓冲（不含 pendingCr）。 */
  get pendingBuffer(): string {
    return this.buffer
  }

  get hasPendingCr(): boolean {
    return this.pendingCr
  }

  private pushText(text: string): string[] {
    if (!text && !this.pendingCr) return this.extractFrames()

    let input = text
    if (this.pendingCr) {
      this.pendingCr = false
      if (input.startsWith('\n')) {
        // `\r` + `\n` → 单个换行
        this.buffer += '\n'
        input = input.slice(1)
      } else {
        // 悬挂 `\r` 后不是 `\n` → 单独 CR 当作换行
        this.buffer += '\n'
      }
    }

    if (input.endsWith('\r')) {
      this.pendingCr = true
      input = input.slice(0, -1)
    }

    // 此时 input 内的 `\r`/`\r\n` 都完整落在本段，可安全归一
    if (input.length > 0) {
      this.buffer += input.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    }

    this.ensureLimit()
    return this.extractFrames()
  }

  private extractFrames(): string[] {
    const frames: string[] = []
    let splitAt = this.buffer.indexOf('\n\n')
    while (splitAt !== -1) {
      frames.push(this.buffer.slice(0, splitAt))
      this.buffer = this.buffer.slice(splitAt + 2)
      splitAt = this.buffer.indexOf('\n\n')
    }
    return frames
  }

  private ensureLimit(): void {
    const pending = this.pendingCr ? 1 : 0
    if (this.buffer.length + pending > this.limit) {
      throw new SseBufferLimitError()
    }
  }
}

/**
 * 旧版 consumeSse 的换行归一（每 chunk 全量 replace）。
 * 仅供单测对照：证明 `\r` 与 `\n` 跨 chunk 时会造出伪空行 / 不完整帧。
 */
export function legacyNormalizeNewlines(chunkText: string): string {
  return chunkText.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

/** 用旧归一方式按 chunk 切帧（复现 bug 用）。 */
export function legacyExtractFrames(chunks: string[]): { frames: string[]; rest: string } {
  let buffer = ''
  const frames: string[] = []
  for (const chunk of chunks) {
    buffer += chunk
    buffer = legacyNormalizeNewlines(buffer)
    let splitAt = buffer.indexOf('\n\n')
    while (splitAt !== -1) {
      frames.push(buffer.slice(0, splitAt))
      buffer = buffer.slice(splitAt + 2)
      splitAt = buffer.indexOf('\n\n')
    }
  }
  return { frames, rest: buffer }
}
