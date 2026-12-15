export interface HttpMessageBody<T> {
  code?: number | null
  message?: string
  data: T
}

export interface AgentTokenResponse {
  accessToken: string
  accessTokenExpiresIn: number
}

export interface AgentAuthUser {
  userCode: string
  username: string
  displayName: string
  avatarUrl: string | null
  status: string
}

export interface AgentAuthMe {
  user: AgentAuthUser
  roles: string[]
  permissions: string[]
  menus: AgentMenuNode[]
  site?: {
    agentId: number
    agentCode: string
    agentName: string
  } | null
}

export interface AgentMenuNode {
  menuCode: string
  menuName: string
  path: string
  icon: string
  sort: number
  children: AgentMenuNode[]
}

export interface AgentLoginInput {
  agentCode: string
  username: string
  password: string
}

export interface AgentAiConversation {
  id: number
  title: string | null
  lastMessageAt: string | null
  createdAt: string | null
}

export interface AgentAiShare {
  token: string
}

/** 跨对话全文搜索的一条命中。 */
export interface AgentAiSearchHit {
  conversationId: number
  conversationTitle: string
  messageId: number
  role: string
  snippet: string
  createdAt: string | null
}

export interface SharedConversationMessage {
  role: 'USER' | 'ASSISTANT' | string
  content: string | null
  createdAt: string | null
  imageCount: number
  documentNames: string[]
}

/** 公开分享快照（分享时刻的内容，不随原对话后续编辑变动）。 */
export interface SharedConversation {
  title: string | null
  sharedAt: string | null
  messages: SharedConversationMessage[]
}

export interface AgentAiAttachment {
  mediaType: string
  /** 文件项（kind=DOCUMENT）只有描述、无原文，data 为 null。 */
  data: string | null
  fileName?: string | null
  kind?: string | null
}

/** 本轮上传文件（原文 base64）。站点层抽取文本后才给模型，原文不落库。 */
export interface AgentAiDocument {
  fileName: string
  mediaType: string
  data: string
}

/** 历史消息的过程摘要（服务端自 agent_meta 回放）：工具名与成败、搜索查询词与命中数。 */
export interface AgentAiMessageProcess {
  tools: { name: string; ok: boolean }[]
  searches: { query: string; hitCount: number }[]
}

export interface AgentAiMessage {
  id: number
  role: string
  content: string
  createdAt: string | null
  attachments?: AgentAiAttachment[] | null
  /** 仅 ASSISTANT。无引用时为 null。 */
  citations?: AgentAiCitation[] | null
  /** 仅 ASSISTANT。无过程记录时为 null。 */
  process?: AgentAiMessageProcess | null
  /** 仅 ASSISTANT。这一轮请求的入口 spec；旧消息为 null。 */
  requestedModel?: string | null
}

export interface AgentAiChatRequest {
  message: string
  conversationId?: string
  attachments?: AgentAiAttachment[]
  documents?: AgentAiDocument[]
  /** 双模式：KEY 直连 / CLI 代理池。必填。 */
  mode?: string
  /** 下一轮点名的入口。不传则用该模式的默认入口。 */
  modelEntryId?: number
  /** IANA 时区名。只传名称，不传客户端时间戳。只用于钟点。 */
  timezone?: string
  /** 浏览器或手机定位权限授予后的纬度。须与经度一起传。 */
  latitude?: number
  /** 浏览器或手机定位权限授予后的经度。 */
  longitude?: number
  /** 定位精度，单位米。 */
  accuracyMeters?: number
}

/** Portal 双模式可用性（GET /ai/model-modes）：available=false 表示该模式尚未配置入口。 */
export interface AgentAiModelEntryOption {
  id: number
  displayName: string
  modelSpec: string
}

export interface AgentAiModelModeOption {
  mode: string
  available: boolean
  label: string | null
  entries?: AgentAiModelEntryOption[]
}

export interface AgentAiModelModes {
  modes: AgentAiModelModeOption[]
}

/** 片段在原件中的位置。页码与表名用于跳到对应标题，不滚表内行。 */
export interface AgentAiCitationLocation {
  page?: number | null
  sheet?: string | null
  rowStart?: number | null
  rowEnd?: number | null
}

/** 本轮实际采用的知识库引用。历史消息的 ASSISTANT 项也带回这个字段。 */
export interface AgentAiCitation {
  sourceId: string
  chunkIndex: number
  score: number
  title?: string | null
  location?: AgentAiCitationLocation | null
  cite?: number | null
}

/** 知识搜索工具的安全摘要（TOOL_RESULT 事件携带）：只有查询词、命中数与来源标识，不含片段正文。 */
export interface AgentSearchSummary {
  query: string
  hitCount: number
  sources: AgentAiCitation[]
}

export interface AgentKnowledgeHit {
  sourceId: string
  chunkIndex: number
  score: number
  content: string
}

export interface AgentKnowledgeSearchResult {
  hits: AgentKnowledgeHit[]
  degraded: boolean
  rerankApplied?: boolean
}

export interface AgentKnowledgeDocumentListItem {
  id: number
  title: string
  updatedAt: string | null
}

export interface AgentKnowledgeDocumentDetail {
  id: number
  title: string
  content: string
  updatedAt: string | null
}

export interface AgentUserMemory {
  id: number
  content: string
  createdAt: string | null
}
