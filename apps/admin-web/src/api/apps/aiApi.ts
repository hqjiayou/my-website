/**
 * 站点 AI 管理 API 聚合导出（渐进兼容）。
 * 按域实现见 aiPlatformApi / aiKnowledgeApi / aiAgentRuntimeApi；URL 与方法签名不变。
 */
export { aiPlatformApi } from './aiPlatformApi'
export { aiKnowledgeApi } from './aiKnowledgeApi'
export {
  aiAgentRuntimeApi,
  previewChatStreamUrl,
  streamPreviewChat,
} from './aiAgentRuntimeApi'
export type { AiPreviewHistoryMessage } from './aiAgentRuntimeApi'

import { aiAgentRuntimeApi } from './aiAgentRuntimeApi'
import { aiKnowledgeApi } from './aiKnowledgeApi'
import { aiPlatformApi } from './aiPlatformApi'

/** 兼容既有 `aiApi.xxx` 调用面：三域方法的浅合并。 */
export const aiApi = {
  ...aiPlatformApi,
  ...aiKnowledgeApi,
  ...aiAgentRuntimeApi,
}
