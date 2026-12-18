/**
 * Agent AI Runtime API：`/admin/agents/{id}/ai/*` 的 Prompt/链/MCP 选择、会话、预览 SSE、运行探测。
 */
import type { PageResult } from '@/types/site'
import type { HttpMessageBody } from '@/types/rbac'
import type {
  AiAgentChain,
  AiAgentMemoryPolicy,
  AiAgentMemorySummary,
  AiAgentPromptConfig,
  AiAgentPromptConfigUpdateInput,
  AiAgentPublishInput,
  AiAgentPublishedRevisionDetail,
  AiAgentPublishedRevisionListItem,
  AiAgentRestoreInput,
  AiAgentRestoreResult,
  AiAgentSetLiveInput,
  AiAgentSetLiveResult,
  AiAgentWorkingCopySnapshot,
  AiChainMode,
  AiChainPreset,
  AiConversationListItem,
  AiConversationListQuery,
  AiMcpReady,
  AiMcpSelection,
  AiMessage,
  AiTurnTrace,
  AiPreviewChatInput,
  AiPreviewHistoryMessage,
  AiPreviewModelBackfill,
  AiPreviewSkill,
  AiPromptTemplate,
  AiRuntime,
} from '@/types/ai'
import { httpClient } from '@/utils/http/axios'
import { unwrapData } from '@/utils/http/unwrap'
import { getAccessToken } from '@/utils/token'

import { aiBase, toQueryString } from './aiApiShared'

export const aiAgentRuntimeApi = {
  /** agent 的 Prompt 配置（Issue #214 UoW-4）：本地副本＋来源留痕＋自有默认 skill 集。 */
  getAgentPromptConfig(agentId: number): Promise<AiAgentPromptConfig> {
    return httpClient.get<HttpMessageBody<AiAgentPromptConfig>>(`${aiBase(agentId)}/prompt`).then(unwrapData)
  },

  /** 整表保存本地副本与自有技能集：空白 prompt/空集为清空；不改来源留痕。 */
  updateAgentPromptConfig(
    agentId: number,
    input: AiAgentPromptConfigUpdateInput,
  ): Promise<AiAgentPromptConfig> {
    return httpClient
      .put<HttpMessageBody<AiAgentPromptConfig>, AiAgentPromptConfigUpdateInput>(
        `${aiBase(agentId)}/prompt`,
        input,
      )
      .then(unwrapData)
  },

  /** 从模板套用：模板的 prompt 部分拷入本地副本（覆盖），自有技能集不动。 */
  loadAgentPromptTemplate(agentId: number, templateId: number): Promise<AiAgentPromptConfig> {
    return httpClient
      .post<HttpMessageBody<AiAgentPromptConfig>, { templateId: number }>(
        `${aiBase(agentId)}/prompt/load-template`,
        { templateId },
      )
      .then(unwrapData)
  },

  /** 把本地副本另存为模板（返回新建模板，留痕指向它）。 */
  saveAgentPromptAsTemplate(agentId: number, name: string): Promise<AiPromptTemplate> {
    return httpClient
      .post<HttpMessageBody<AiPromptTemplate>, { name: string }>(`${aiBase(agentId)}/prompt/save-as-template`, {
        name,
      })
      .then(unwrapData)
  },

  /** agent 自有对话链（Issue #214 UoW-3）：按模式各一份有序 entry id 名单。 */
  getAgentChain(agentId: number): Promise<AiAgentChain> {
    return httpClient.get<HttpMessageBody<AiAgentChain>>(`${aiBase(agentId)}/chain`).then(unwrapData)
  },

  /** 整表保存某模式的自有链：保存即换链；空数组＝清空该模式链。 */
  updateAgentChain(agentId: number, mode: AiChainMode, entryIds: number[]): Promise<AiAgentChain> {
    return httpClient
      .put<HttpMessageBody<AiAgentChain>, { entryIds: number[] }>(`${aiBase(agentId)}/chain/${mode}`, {
        entryIds,
      })
      .then(unwrapData)
  },

  /** 从模板载入某模式的自有链：模板中属于该模式的成员按模板序拷入（覆盖该模式链）。 */
  loadAgentChainTemplate(agentId: number, mode: AiChainMode, templateId: number): Promise<AiAgentChain> {
    return httpClient
      .post<HttpMessageBody<AiAgentChain>, { mode: AiChainMode; templateId: number }>(
        `${aiBase(agentId)}/chain/load-template`,
        { mode, templateId },
      )
      .then(unwrapData)
  },

  /** 把某模式自有链另存为模板（返回新建模板）。 */
  saveAgentChainAsTemplate(agentId: number, mode: AiChainMode, name: string): Promise<AiChainPreset> {
    return httpClient
      .post<HttpMessageBody<AiChainPreset>, { mode: AiChainMode; name: string }>(
        `${aiBase(agentId)}/chain/save-as-template`,
        { mode, name },
      )
      .then(unwrapData)
  },

  /** V4 BE-2a：记忆策略（工作副本字段，发布后对 Portal 生效）。 */
  getMemoryPolicy(agentId: number): Promise<AiAgentMemoryPolicy> {
    return httpClient
      .get<HttpMessageBody<AiAgentMemoryPolicy>>(`${aiBase(agentId)}/memory-policy`)
      .then(unwrapData)
  },

  updateMemoryPolicy(agentId: number, input: AiAgentMemoryPolicy): Promise<AiAgentMemoryPolicy> {
    return httpClient
      .put<HttpMessageBody<AiAgentMemoryPolicy>, AiAgentMemoryPolicy>(`${aiBase(agentId)}/memory-policy`, input)
      .then(unwrapData)
  },

  /** V4 BE-2b：记忆计数摘要（不含正文）。 */
  getMemorySummary(agentId: number): Promise<AiAgentMemorySummary> {
    return httpClient
      .get<HttpMessageBody<AiAgentMemorySummary>>(`${aiBase(agentId)}/memories/summary`)
      .then(unwrapData)
  },

  /** MCP per-agent 选择（Issue #192）：三态＋CUSTOM 名字子集；无记录时服务端回 INHERIT。 */
  getMcpSelection(agentId: number): Promise<AiMcpSelection> {
    return httpClient
      .get<HttpMessageBody<AiMcpSelection>>(`${aiBase(agentId)}/mcp-selection`)
      .then(unwrapData)
  },

  updateMcpSelection(agentId: number, input: AiMcpSelection): Promise<AiMcpSelection> {
    return httpClient
      .put<HttpMessageBody<AiMcpSelection>, AiMcpSelection>(`${aiBase(agentId)}/mcp-selection`, input)
      .then(unwrapData)
  },

  /**
   * Publish：冻结当前已持久化工作副本为不可变修订并切 live。
   * 同 live content_hash 空转 → 409（CONFLICT）。
   */
  publishAgentRevision(
    agentId: number,
    input: AiAgentPublishInput = {},
  ): Promise<AiAgentPublishedRevisionDetail> {
    return httpClient
      .post<HttpMessageBody<AiAgentPublishedRevisionDetail>, AiAgentPublishInput>(
        `${aiBase(agentId)}/published-revisions`,
        input,
      )
      .then(unwrapData)
  },

  /** 已发布修订列表（不含大正文）；按 revisionNo 降序。 */
  listPublishedRevisions(agentId: number): Promise<AiAgentPublishedRevisionListItem[]> {
    return httpClient
      .get<HttpMessageBody<AiAgentPublishedRevisionListItem[]>>(`${aiBase(agentId)}/published-revisions`)
      .then(unwrapData)
  },

  /** 已发布修订详情（只读完整 snapshot）。 */
  getPublishedRevision(agentId: number, revisionNo: number): Promise<AiAgentPublishedRevisionDetail> {
    return httpClient
      .get<HttpMessageBody<AiAgentPublishedRevisionDetail>>(
        `${aiBase(agentId)}/published-revisions/${revisionNo}`,
      )
      .then(unwrapData)
  },

  /** 工作副本当前的运行时快照与相对 live 的未发布改动判定（只读）。 */
  getWorkingCopySnapshot(agentId: number): Promise<AiAgentWorkingCopySnapshot> {
    return httpClient
      .get<HttpMessageBody<AiAgentWorkingCopySnapshot>>(`${aiBase(agentId)}/working-copy-snapshot`)
      .then(unwrapData)
  },

  /** Restore：把已发布修订快照写回工作副本；不改 live、不删修订。 */
  restorePublishedRevision(
    agentId: number,
    revisionNo: number,
    input: AiAgentRestoreInput = {},
  ): Promise<AiAgentRestoreResult> {
    return httpClient
      .post<HttpMessageBody<AiAgentRestoreResult>, AiAgentRestoreInput>(
        `${aiBase(agentId)}/published-revisions/${revisionNo}/restore`,
        input,
      )
      .then(unwrapData)
  },

  /**
   * 设为线上：只把 live 指针切到已有修订；不新增修订、不改工作副本。
   * 目标已是 live → 409；修订不存在 → 404。返回目标修订详情（`live` 为 true）。
   */
  setLiveRevision(
    agentId: number,
    revisionNo: number,
    input: AiAgentSetLiveInput = {},
  ): Promise<AiAgentSetLiveResult> {
    return httpClient
      .post<HttpMessageBody<AiAgentSetLiveResult>, AiAgentSetLiveInput>(
        `${aiBase(agentId)}/published-revisions/${revisionNo}/set-live`,
        input,
      )
      .then(unwrapData)
  },

  listConversations(
    agentId: number,
    query: AiConversationListQuery = {},
  ): Promise<PageResult<AiConversationListItem>> {
    const qs = toQueryString({
      pageNum: query.pageNum ?? 1,
      pageSize: query.pageSize ?? 20,
      source: query.source,
      userId: query.userId,
      startTime: query.startTime,
      endTime: query.endTime,
    })
    return httpClient
      .get<HttpMessageBody<PageResult<AiConversationListItem>>>(`${aiBase(agentId)}/conversations${qs}`)
      .then(unwrapData)
  },

  listConversationMessages(agentId: number, conversationId: number): Promise<AiMessage[]> {
    return httpClient
      .get<HttpMessageBody<AiMessage[]>>(`${aiBase(agentId)}/conversations/${conversationId}/messages`)
      .then(unwrapData)
  },
  listConversationTraces(agentId: number, conversationId: number): Promise<AiTurnTrace[]> {
    return httpClient
      .get<HttpMessageBody<AiTurnTrace[]>>(`${aiBase(agentId)}/conversations/${conversationId}/traces`)
      .then(unwrapData)
  },

  listPreviewSkills(agentId: number): Promise<AiPreviewSkill[]> {
    return httpClient
      .get<HttpMessageBody<AiPreviewSkill[]>>(`${aiBase(agentId)}/preview/skills`)
      .then(unwrapData)
  },

  /** mode 缺省时拿服务端默认判定与其模型；给了就按该模式回填。 */
  getPreviewModel(agentId: number, mode?: 'CLI' | 'KEY'): Promise<AiPreviewModelBackfill> {
    const qs = toQueryString({ mode })
    return httpClient
      .get<HttpMessageBody<AiPreviewModelBackfill>>(`${aiBase(agentId)}/preview/model${qs}`)
      .then(unwrapData)
  },

  getRuntime(agentId: number): Promise<AiRuntime> {
    return httpClient.get<HttpMessageBody<AiRuntime>>(`${aiBase(agentId)}/runtime`).then(unwrapData)
  },

  probeMcp(agentId: number): Promise<AiMcpReady> {
    return httpClient.get<HttpMessageBody<AiMcpReady>>(`${aiBase(agentId)}/mcp-ready`).then(unwrapData)
  },
}

export function previewChatStreamUrl(agentId: number) {
  const base = import.meta.env.VITE_API_BASE_URL ?? '/api'
  return `${base}${aiBase(agentId)}/preview/chat/stream`
}

/** SSE 预览走 fetch：axios 默认超时不适合流式响应。 */
export function streamPreviewChat(
  agentId: number,
  body: AiPreviewChatInput,
  abortSignal?: AbortSignal,
): Promise<Response> {
  const token = getAccessToken()
  return fetch(previewChatStreamUrl(agentId), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal: abortSignal,
    credentials: 'include',
  })
}

export type { AiPreviewHistoryMessage }
