import { ROUTES } from '@/router/config/routePaths'
import type { AgentAiCitation, AgentAiDocument, AgentAiMessage } from '@/types/api'
import { formatSimilarityPercent } from '@/utils/formatSimilarity'

import type { ProcessStep } from './processTimeline'

export const MAX_MESSAGE_CHARS = 16_000

/** 每次请求现取浏览器时区，不缓存。取不到就不带，由服务端回退 UTC。只用于钟点。 */
export function sessionTimeZoneField(): { timezone: string } | Record<string, never> {
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone?.trim()
    return timezone ? { timezone } : {}
  } catch {
    return {}
  }
}

/** PDF 滚到 `## 第 N 页`，表格滚到 `## {sheet}`。表内行号不参与滚动。 */
export function citationHeading(citation: AgentAiCitation): string | null {
  const page = citation.location?.page
  if (typeof page === 'number' && page > 0) return `第 ${page} 页`
  const sheet = citation.location?.sheet
  return sheet ? sheet : null
}

export function citationDocumentHref(citation: AgentAiCitation): string | null {
  const match = /^kb:(\d+)$/.exec(citation.sourceId)
  if (!match) return null
  const params = new URLSearchParams({ doc: match[1] })
  const heading = citationHeading(citation)
  if (heading) params.set('heading', heading)
  return `${ROUTES.knowledge}?${params.toString()}`
}

export function citationLabel(citation: AgentAiCitation, index: number): string {
  const parts = [`来源 ${citation.cite ?? index + 1}`]
  if (citation.title) parts.push(citation.title)
  const heading = citationHeading(citation)
  if (heading) parts.push(heading)
  parts.push(formatSimilarityPercent(citation.score))
  return parts.join(' · ')
}

export interface ChatImage {
  mediaType: string
  data: string
}

/** 消息里的文件引用（只有文件名，用于芯片显示；原文不返回）。 */
export interface ChatDocumentRef {
  fileName: string
}

export const SUGGESTIONS = ['这个站点提供哪些服务？', '帮我整理预约需要的信息', '知识库里有什么相关内容？']

/** provider 状态的人话文案：原始枚举只作未知值兜底，不直接糊给用户。 */
export const PROVIDER_STATUS_TEXT: Record<string, string> = {
  EXTERNAL_DEPENDENCY_BLOCKED: 'AI 服务暂时不可用（外部服务受阻，请稍后再试）',
  BLOCKED: 'AI 服务尚未就绪，请稍后再试',
}

export interface ChatTurn {
  id: string
  role: string
  content: string
  createdAt?: string | null
  images?: ChatImage[]
  documents?: ChatDocumentRef[]
  pending?: boolean
  providerStatus?: string
  citations?: AgentAiCitation[]
  /** 本轮的过程步骤（思考/工具）。只在当次会话内保留，刷新后服务端不返回。 */
  process?: ProcessStep[]
  /** 这一轮请求的入口 spec。只标在助手消息上。 */
  requestedModel?: string | null
}

export interface StoredLoadOptions {
  silent?: boolean
  citations?: AgentAiCitation[]
  providerStatus?: string
  process?: ProcessStep[]
}

export function conversationPath(id: string) {
  return `${ROUTES.chat}/${id}`
}

/** 路径上的会话 ID 必须是服务器的正整数主键。 */
export function readRouteConversationId(value: string | undefined): string | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null
  return value
}

/** 历史过程摘要 → 时间线步骤：只有工具步（无思考文本）；搜索摘要按序挂到搜索工具步。 */
export function storedProcessSteps(messageId: string, process: AgentAiMessage['process']): ProcessStep[] {
  if (!process) return []
  const steps: ProcessStep[] = []
  let searchIndex = 0
  for (const [index, tool] of (process.tools ?? []).entries()) {
    const isSearch = tool.name === 'search_site_knowledge'
    const search = isSearch ? process.searches?.[searchIndex] : undefined
    if (isSearch) searchIndex += 1
    steps.push({
      kind: 'tool',
      id: `hist-${messageId}-${index}`,
      callId: `hist-${messageId}-${index}`,
      name: tool.name,
      status: tool.ok ? 'ok' : 'failed',
      summary: search ? { query: search.query, hitCount: search.hitCount, sources: [] } : undefined,
    })
  }
  return steps
}

export function toStoredTurns(
  items: AgentAiMessage[],
  extra?: Pick<StoredLoadOptions, 'citations' | 'providerStatus' | 'process'>,
): ChatTurn[] {
  let lastAssistant = -1
  const turns: ChatTurn[] = items.map((item, index) => {
    if (item.role === 'ASSISTANT') lastAssistant = index
    const storedSteps = item.role === 'ASSISTANT' ? storedProcessSteps(String(item.id), item.process) : []
    const imageAttachments = item.attachments?.filter(
      (attachment) => attachment.kind !== 'DOCUMENT' && attachment.data,
    )
    const documentAttachments = item.attachments?.filter((attachment) => attachment.kind === 'DOCUMENT')
    return {
      id: String(item.id),
      role: item.role,
      content: item.content,
      createdAt: item.createdAt ?? null,
      images: imageAttachments?.length
        ? imageAttachments.map((attachment) => ({ mediaType: attachment.mediaType, data: attachment.data ?? '' }))
        : undefined,
      documents: documentAttachments?.length
        ? documentAttachments.map((attachment) => ({ fileName: attachment.fileName ?? '文件' }))
        : undefined,
      citations: item.role === 'ASSISTANT' && item.citations?.length ? item.citations : undefined,
      process: storedSteps.length ? storedSteps : undefined,
      requestedModel: item.role === 'ASSISTANT' ? item.requestedModel ?? null : undefined,
    }
  })
  // 即时轮的 extra 只覆盖最后一条 ASSISTANT；没有 extra citations 时保留该条已存的引用。
  // process 只存在即时轮：静默重载回存档消息时把它接回去，免得时间线在 DONE 后消失。
  if (
    lastAssistant >= 0 &&
    extra &&
    (extra.citations?.length || extra.providerStatus !== undefined || extra.process?.length)
  ) {
    turns[lastAssistant] = {
      ...turns[lastAssistant],
      citations: extra.citations?.length ? extra.citations : turns[lastAssistant].citations,
      providerStatus: extra.providerStatus,
      process: extra.process?.length ? extra.process : turns[lastAssistant].process,
    }
  }
  return turns
}

export interface SendFailure {
  message: string
  retryText: string
  retryImages: ChatImage[]
  retryDocuments: AgentAiDocument[]
  userId: string
  assistantId: string
}

export function speechText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, '（代码片段）')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_>~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function speechLang(text: string): string {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja-JP'
  if (/[\uac00-\ud7af]/.test(text)) return 'ko-KR'
  return 'zh-CN'
}

/** 气泡上的模型标签：剥协议与通道路由前缀，只留裸模型 id。 */
export function modelLabel(spec: string | null | undefined): string {
  if (!spec) return ''
  const afterProtocol = (() => {
    const idx = spec.indexOf(':')
    return idx >= 0 ? spec.slice(idx + 1) : spec
  })()
  const slash = afterProtocol.lastIndexOf('/')
  return slash >= 0 ? afterProtocol.slice(slash + 1) : afterProtocol
}

export function formatTurnTime(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(date)
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  return sameDay ? time : `${date.getMonth() + 1}/${date.getDate()} ${time}`
}
