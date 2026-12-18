/**
 * #299 批三 C：Inbox 權限口徑（既有碼，不新造）。
 * 進頁/側欄/頂欄：admin:agent:list；失敗運行：admin:ai-conversation:list；
 * 經驗/評測：admin:ai-model:read；批准/駁回：admin:ai-model:update；
 * 處置/審計寫入：admin:agent:update（後端同口徑，前端顯隱只是體驗）。
 */
import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

import { fetchInboxData, inboxQueryKey, type InboxAccess } from './inboxSources'

export function useInboxAccess() {
  const canEnter = useHasPermission(PERMISSION_CODES.agentList)
  const conversations = useHasPermission(PERMISSION_CODES.aiConversationList)
  const lessons = useHasPermission(PERMISSION_CODES.aiModelRead)
  const canReview = useHasPermission(PERMISSION_CODES.aiModelUpdate)
  const canDispose = useHasPermission(PERMISSION_CODES.agentUpdate)
  const access: InboxAccess = { agents: canEnter, conversations, lessons }
  return {
    canEnter,
    canReview,
    canDispose,
    access,
    queryKey: inboxQueryKey(access),
    queryFn: () => fetchInboxData(access),
  }
}
