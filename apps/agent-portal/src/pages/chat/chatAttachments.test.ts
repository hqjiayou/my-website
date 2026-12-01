import { describe, expect, it } from 'vitest'

import {
  DOCUMENT_ACCEPT,
  DOCUMENT_EXTENSIONS,
  formatFileSize,
  imageSrc,
  MAX_DOCUMENT_BYTES,
  MAX_DOCUMENTS,
  MAX_IMAGES,
  readDocumentFiles,
} from './chatAttachments'

describe('attachment constants', () => {
  it('文档扩展与 accept 列表一致', () => {
    expect(DOCUMENT_EXTENSIONS).toContain('pdf')
    expect(DOCUMENT_EXTENSIONS).toContain('docx')
    expect(DOCUMENT_ACCEPT.split(',')).toHaveLength(DOCUMENT_EXTENSIONS.length)
    expect(MAX_IMAGES).toBe(3)
    expect(MAX_DOCUMENTS).toBe(3)
    expect(MAX_DOCUMENT_BYTES).toBe(10 * 1024 * 1024)
  })
})

describe('imageSrc / formatFileSize', () => {
  it('拼 data URL 与体积文案', () => {
    expect(imageSrc({ mediaType: 'image/png', data: 'abc' })).toBe('data:image/png;base64,abc')
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(2048)).toBe('2 KB')
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 MB')
  })
})

describe('readDocumentFiles', () => {
  it('满额时直接报错；扩展名不支持时跳过并记错', async () => {
    expect(await readDocumentFiles([new File(['x'], 'a.pdf')], MAX_DOCUMENTS)).toEqual({
      added: [],
      error: '最多附加 3 份文件',
    })

    const result = await readDocumentFiles([new File(['x'], 'a.exe')], 0)
    expect(result.added).toEqual([])
    expect(result.error).toBe('只支援 PDF、Word、Excel、PPT、txt、md 文件')
  })

  it('超过 10MB 记错并跳过', async () => {
    const oversized = new File(['x'], 'big.txt', { type: 'text/plain' })
    Object.defineProperty(oversized, 'size', { value: MAX_DOCUMENT_BYTES + 1 })
    const result = await readDocumentFiles([oversized], 0)
    expect(result.added).toEqual([])
    expect(result.error).toBe('文件超過 10MB，無法附加')
  })
})
