import type { AiMessage } from '@/types/ai'

const FAILURE_TRACE_STATUSES = new Set(['error', 'cancelled', 'interrupted'])

/**
 * BE-1a：试聊 ERROR 无 DONE 的轮次也会落库——助手消息 content 为空串，agentMeta.trace 为失败终态。
 * 展示时用"本轮失败"提示替代空气泡；续聊 history 中整轮（含其 USER 问句）剔除，避免模型看到悬空提问。
 */
export function isFailedAssistantTurn(item: Pick<AiMessage, 'role' | 'content' | 'agentMeta'>): boolean {
  if (item.role !== 'ASSISTANT' || item.content.trim()) return false
  const status = item.agentMeta?.trace?.status
  return typeof status === 'string' && FAILURE_TRACE_STATUSES.has(status)
}

/** 剔除失败轮：失败的助手消息及紧邻其前的 USER 消息。 */
export function withoutFailedTurns<T extends Pick<AiMessage, 'role' | 'content' | 'agentMeta'>>(messages: T[]): T[] {
  const drop = new Set<number>()
  messages.forEach((item, index) => {
    if (!isFailedAssistantTurn(item)) return
    drop.add(index)
    if (index > 0 && messages[index - 1].role === 'USER') drop.add(index - 1)
  })
  return messages.filter((_, index) => !drop.has(index))
}
