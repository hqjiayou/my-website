/**
 * 功能注解：统一导出分组后的 API 模块，供页面层集中引入。
 */
export {
  aiApi,
  aiPlatformApi,
  aiKnowledgeApi,
  aiAgentRuntimeApi,
  previewChatStreamUrl,
  streamPreviewChat,
} from './apps/aiApi'
export { authApi } from './authApi'
export { inboxApi } from './apps/inboxApi'
export { rbacApi } from './rbacApi'
export {
  agentApi,
  AGENT_KIND_VALUES,
  AGENT_PURPOSE_LEGACY_ALIASES,
  AGENT_PURPOSE_PRESETS,
  normalizeAgentPurpose,
  SITE_CODE_PATTERN,
  SITE_INDUSTRY_VALUES,
  SITE_STATUS,
  SITE_STATUS_VALUES,
  SITE_TYPE_VALUES,
  SITE_TYPE_PRESETS,
  SITE_TAG_PATTERN,
} from './apps/agentApi'
export {
  mediaApi,
  MEDIA_ACCEPT,
  MEDIA_ALLOWED_CONTENT_TYPES,
  MEDIA_SCOPE,
  MEDIA_STATUS,
  MEDIA_STATUS_VALUES,
} from './apps/mediaApi'
export { fileApi, OPERATION_FILES_CONNECTED } from './operation/fileApi'

export type {
  MediaDetail,
  MediaListItem,
  MediaListQuery,
  MediaListView,
  MediaPreview,
  MediaScope,
  MediaStatus,
} from './apps/mediaApi'
export type {
  AgentKind,
  CreateAgentInput,
  PageResult,
  Site,
  AgentDetail,
  AgentListItem,
  AgentListQuery,
  AgentRuntimeStatus,
  AgentStatus,
  AgentType,
  UpdateAgentInput,
  UpdateAgentKindInput,
  UpdateAgentStatusInput,
} from './apps/agentApi'
