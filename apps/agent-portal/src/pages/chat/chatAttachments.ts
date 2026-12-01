import type { AgentAiDocument } from '@/types/api'

import type { ChatImage } from './chatModel'

export const MAX_IMAGES = 3
export const MAX_IMAGE_EDGE = 1600
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024
export const MAX_DOCUMENTS = 3
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
// 与后端 AgentAiServiceImpl.DOCUMENT_MEDIA_TYPES 及知识库支持集合一致（共享转换器可路由的非图片格式）
export const DOCUMENT_EXTENSIONS = [
  'pdf', 'docx', 'docm', 'doc', 'xlsx', 'xlsm', 'xls', 'pptx', 'pptm', 'ppt',
  'html', 'htm', 'epub', 'odt', 'ods', 'odp', 'rtf', 'csv', 'tsv',
  'txt', 'md', 'markdown', 'text', 'rst', 'adoc', 'asciidoc', 'org', 'tex',
  'json', 'jsonl', 'ndjson', 'xml', 'yaml', 'yml', 'toml', 'ini', 'log',
  'properties', 'conf', 'cfg', 'env', 'diff', 'patch',
  'py', 'java', 'js', 'ts', 'tsx', 'jsx', 'css', 'scss', 'sql', 'sh',
  'bash', 'zsh', 'ps1', 'mjs', 'cjs',
  'go', 'rs', 'c', 'h', 'cpp', 'hpp', 'cs', 'rb', 'php', 'swift', 'kt', 'kts',
  'scala', 'pl', 'r', 'lua', 'vue', 'svelte', 'dart', 'groovy', 'gradle',
  'hs', 'ex', 'exs', 'tf', 'proto',
]
export const DOCUMENT_ACCEPT = DOCUMENT_EXTENSIONS.map((ext) => `.${ext}`).join(',')

export interface PendingImage extends ChatImage {
  id: string
}

export interface PendingDocument extends AgentAiDocument {
  id: string
  sizeBytes: number
}

export async function compressImageFile(file: File): Promise<ChatImage | null> {
  const bitmap = await createImageBitmap(file)
  try {
    const longest = Math.max(bitmap.width, bitmap.height)
    const scale = longest > MAX_IMAGE_EDGE ? MAX_IMAGE_EDGE / longest : 1
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('canvas')
    context.drawImage(bitmap, 0, 0, width, height)
    const keepPng = file.type === 'image/png' && hasTransparency(context, width, height)
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), keepPng ? 'image/png' : 'image/jpeg', keepPng ? undefined : 0.85)
    })
    if (!blob) throw new Error('blob')
    if (blob.size > MAX_IMAGE_BYTES) return null
    const data = await blobToBase64(blob)
    return { mediaType: blob.type || (keepPng ? 'image/png' : 'image/jpeg'), data }
  } finally {
    bitmap.close()
  }
}

export function hasTransparency(context: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const pixels = context.getImageData(0, 0, width, height).data
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] < 255) return true
    }
    return false
  } catch {
    return false
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result ?? '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error ?? new Error('read'))
    reader.readAsDataURL(blob)
  })
}

export function imageSrc(image: ChatImage): string {
  return `data:${image.mediaType};base64,${image.data}`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** 校验并读取可附加文件；返回成功项与首个错误文案（行为与页面原逻辑一致）。 */
export async function readDocumentFiles(
  files: File[],
  currentCount: number,
): Promise<{ added: PendingDocument[]; error: string | null }> {
  if (currentCount >= MAX_DOCUMENTS) {
    return { added: [], error: '最多附加 3 份文件' }
  }
  const room = MAX_DOCUMENTS - currentCount
  const added: PendingDocument[] = []
  let error: string | null = null
  for (const file of files) {
    if (added.length >= room) {
      error = '最多附加 3 份文件'
      break
    }
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!DOCUMENT_EXTENSIONS.includes(extension)) {
      if (!error) error = '只支援 PDF、Word、Excel、PPT、txt、md 文件'
      continue
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      if (!error) error = '文件超過 10MB，無法附加'
      continue
    }
    try {
      const data = await blobToBase64(file)
      added.push({
        id: crypto.randomUUID(),
        fileName: file.name,
        mediaType: file.type || 'application/octet-stream',
        data,
        sizeBytes: file.size,
      })
    } catch {
      if (!error) error = '無法讀取這份文件'
    }
  }
  return { added, error }
}

/** 压缩并组装待发图片；返回成功项与首个错误文案（行为与页面原逻辑一致）。 */
export async function readImageFiles(
  files: File[],
  currentCount: number,
): Promise<{ added: PendingImage[]; error: string | null }> {
  if (currentCount >= MAX_IMAGES) {
    return { added: [], error: '最多附加 3 張圖片' }
  }
  const room = MAX_IMAGES - currentCount
  const added: PendingImage[] = []
  let error: string | null = null
  for (const file of files) {
    if (added.length >= room) {
      error = '最多附加 3 張圖片'
      break
    }
    try {
      const image = await compressImageFile(file)
      if (!image) {
        if (!error) error = '這張圖片壓縮後仍超過 2MB，無法附加'
        continue
      }
      added.push({ ...image, id: crypto.randomUUID() })
    } catch {
      if (!error) error = '無法處理這張圖片'
    }
  }
  return { added, error }
}
