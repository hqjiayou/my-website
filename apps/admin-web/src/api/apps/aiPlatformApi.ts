/**
 * 平台级 AI 配置 API：`/admin/ai/*`（模型入口、链模板、Prompt 模板、Skills、
 * Proxy、运行配置、MCP 注册表、用量、网关密钥、经验沉淀）。不含知识库与 agent 运行时。
 */
import type { HttpMessageBody } from '@/types/rbac'
import type {
  AiCliEntrySyncReport,
  AiChainPreset,
  AiChainPresetWriteInput,
  AiExperienceExtractionResult,
  AiExperienceLesson,
  AiExperienceLessonApproveInput,
  AiExperienceLessonCreateInput,
  AiExperienceLessonListItem,
  AiExperienceLessonStatus,
  AiMcpConfig,
  AiMcpServerEntryInput,
  AiModelChannel,
  AiModelChannelCatalog,
  AiModelChannelWriteInput,
  AiModelEntry,
  AiModelEntryWriteInput,
  AiPromptTemplate,
  AiPromptTemplateCreateInput,
  AiPromptTemplateUpdateInput,
  AiRuntimeConfig,
  AiRuntimeConfigUpdateInput,
  AiHarnessLabReportDetail,
  AiHarnessLabReportList,
  AiSkillCatalog,
  AiUsageReport,
  AiUsageSource,
  GatewayAccessKey,
  GatewayAccessKeyIssueInput,
  GatewayAccessKeyIssueResponse,
  ProxyLoginProvider,
  ProxyServicesApiKeyCreated,
  ProxyServicesApiKeys,
  ProxyServicesLogin,
  ProxyServicesLoginStatus,
  ProxyServicesStatus,
  ProxyServicesUsage,
} from '@/types/ai'
import { httpClient } from '@/utils/http/axios'
import { unwrapData } from '@/utils/http/unwrap'

import { toQueryString, unwrapVoid } from './aiApiShared'

export const aiPlatformApi = {
  getProxyServicesUsage(): Promise<ProxyServicesUsage> {
    return httpClient
      .get<HttpMessageBody<ProxyServicesUsage>>('/admin/ai/proxy-services/usage')
      .then(unwrapData)
  },

  getProxyServices(): Promise<ProxyServicesStatus> {
    return httpClient
      .get<HttpMessageBody<ProxyServicesStatus>>('/admin/ai/proxy-services')
      .then(unwrapData)
  },

  listProxyApiKeys(): Promise<ProxyServicesApiKeys> {
    return httpClient
      .get<HttpMessageBody<ProxyServicesApiKeys>>('/admin/ai/proxy-services/api-keys')
      .then(unwrapData)
  },

  createProxyApiKey(apiKey: string): Promise<ProxyServicesApiKeyCreated> {
    return httpClient
      .post<HttpMessageBody<ProxyServicesApiKeyCreated>, { apiKey: string }>('/admin/ai/proxy-services/api-keys', {
        apiKey,
      })
      .then(unwrapData)
  },

  deleteProxyApiKey(apiKey: string): Promise<void> {
    return httpClient
      .delete<HttpMessageBody<null | void>>('/admin/ai/proxy-services/api-keys', { data: { apiKey } })
      .then(unwrapVoid)
  },

  startProxyLogin(provider: ProxyLoginProvider): Promise<ProxyServicesLogin> {
    return httpClient
      .post<HttpMessageBody<ProxyServicesLogin>, { provider: ProxyLoginProvider }>('/admin/ai/proxy-services/logins', {
        provider,
      })
      .then(unwrapData)
  },

  proxyLoginStatus(state: string): Promise<ProxyServicesLoginStatus> {
    return httpClient
      .get<HttpMessageBody<ProxyServicesLoginStatus>>('/admin/ai/proxy-services/logins/status', {
        params: { state },
      })
      .then(unwrapData)
  },

  /** 模型通道目录：已接入的类型＋现有通道＋未归属通道的存量条目数。 */
  listModelChannels(): Promise<AiModelChannelCatalog> {
    return httpClient.get<HttpMessageBody<AiModelChannelCatalog>>('/admin/ai/model-channels').then(unwrapData)
  },

  /** 只建 API_KEY 类通道；OAUTH 通道由 CLI 同步建立。 */
  createModelChannel(input: AiModelChannelWriteInput): Promise<AiModelChannel> {
    return httpClient
      .post<HttpMessageBody<AiModelChannel>, AiModelChannelWriteInput>('/admin/ai/model-channels', input)
      .then(unwrapData)
  },

  /** 改 key / 地址会同步到该通道全部条目。 */
  updateModelChannel(id: number, input: AiModelChannelWriteInput): Promise<AiModelChannel> {
    return httpClient
      .put<HttpMessageBody<AiModelChannel>, AiModelChannelWriteInput>(`/admin/ai/model-channels/${id}`, input)
      .then(unwrapData)
  },

  /** 通道下还有条目时服务端 409 拒绝。 */
  deleteModelChannel(id: number): Promise<void> {
    return httpClient
      .delete<HttpMessageBody<null | void>>(`/admin/ai/model-channels/${id}`)
      .then(unwrapVoid)
  },

  listModelEntries(): Promise<AiModelEntry[]> {
    return httpClient.get<HttpMessageBody<AiModelEntry[]>>('/admin/ai/model-entries').then(unwrapData)
  },

  /** CLI 派生条目同步（Issue #214 UoW-2）：按代理当前账号/模型清单物化派生行，返回计数报告。 */
  syncCliModelEntries(): Promise<AiCliEntrySyncReport> {
    return httpClient
      .post<HttpMessageBody<AiCliEntrySyncReport>, Record<string, never>>('/admin/ai/model-entries/sync-cli', {})
      .then(unwrapData)
  },

  createModelEntry(input: AiModelEntryWriteInput): Promise<AiModelEntry> {
    return httpClient
      .post<HttpMessageBody<AiModelEntry>, AiModelEntryWriteInput>('/admin/ai/model-entries', input)
      .then(unwrapData)
  },

  updateModelEntry(id: number, input: AiModelEntryWriteInput): Promise<AiModelEntry> {
    return httpClient
      .put<HttpMessageBody<AiModelEntry>, AiModelEntryWriteInput>(`/admin/ai/model-entries/${id}`, input)
      .then(unwrapData)
  },

  deleteModelEntry(id: number): Promise<void> {
    return httpClient
      .delete<HttpMessageBody<null | void>>(`/admin/ai/model-entries/${id}`)
      .then(unwrapVoid)
  },

  /** 对话链模板库（Issue #210 UoW-7 引入，#214 UoW-3 降级为模板）：平台区 CRUD；模板不被引用，删除无拦截。 */
  listChainPresets(): Promise<AiChainPreset[]> {
    return httpClient.get<HttpMessageBody<AiChainPreset[]>>('/admin/ai/chain-presets').then(unwrapData)
  },

  createChainPreset(input: AiChainPresetWriteInput): Promise<AiChainPreset> {
    return httpClient
      .post<HttpMessageBody<AiChainPreset>, AiChainPresetWriteInput>('/admin/ai/chain-presets', input)
      .then(unwrapData)
  },

  updateChainPreset(id: number, input: AiChainPresetWriteInput): Promise<AiChainPreset> {
    return httpClient
      .put<HttpMessageBody<AiChainPreset>, AiChainPresetWriteInput>(`/admin/ai/chain-presets/${id}`, input)
      .then(unwrapData)
  },

  deleteChainPreset(id: number): Promise<void> {
    return httpClient
      .delete<HttpMessageBody<null | void>>(`/admin/ai/chain-presets/${id}`)
      .then(unwrapVoid)
  },

  /** Skills 货架（Issue #214 UoW-6）：平台级只读目录＋自选开关状态，不挂具体 agent。 */
  getSkillCatalog(): Promise<AiSkillCatalog> {
    return httpClient.get<HttpMessageBody<AiSkillCatalog>>('/admin/ai/skills').then(unwrapData)
  },

  /** 实验与评测（Issue #276）：agent-services 本地报告只读清单（摘要＋kind 分类）。 */
  getHarnessLabReports(): Promise<AiHarnessLabReportList> {
    return httpClient
      .get<HttpMessageBody<AiHarnessLabReportList>>('/admin/ai/harness-lab/reports')
      .then(unwrapData)
  },

  /** 实验与评测（Issue #276）：单份报告全量 JSON 透传（设计稿 R3），页面按 kind 分派渲染。 */
  getHarnessLabReport(name: string): Promise<AiHarnessLabReportDetail> {
    return httpClient
      .get<HttpMessageBody<AiHarnessLabReportDetail>>(
        `/admin/ai/harness-lab/reports/${encodeURIComponent(name)}`,
      )
      .then(unwrapData)
  },

  /** Prompt 模板（Issue #214 UoW-4）：工具组平台资产 CRUD；删除为软删，已套用 agent 的本地副本不受影响。 */
  listPromptTemplates(): Promise<AiPromptTemplate[]> {
    return httpClient.get<HttpMessageBody<AiPromptTemplate[]>>('/admin/ai/prompt-templates').then(unwrapData)
  },

  getPromptTemplate(id: number): Promise<AiPromptTemplate> {
    return httpClient
      .get<HttpMessageBody<AiPromptTemplate>>(`/admin/ai/prompt-templates/${id}`)
      .then(unwrapData)
  },

  createPromptTemplate(input: AiPromptTemplateCreateInput): Promise<AiPromptTemplate> {
    return httpClient
      .post<HttpMessageBody<AiPromptTemplate>, AiPromptTemplateCreateInput>('/admin/ai/prompt-templates', input)
      .then(unwrapData)
  },

  updatePromptTemplate(id: number, input: AiPromptTemplateUpdateInput): Promise<AiPromptTemplate> {
    return httpClient
      .put<HttpMessageBody<AiPromptTemplate>, AiPromptTemplateUpdateInput>(
        `/admin/ai/prompt-templates/${id}`,
        input,
      )
      .then(unwrapData)
  },

  deletePromptTemplate(id: number): Promise<void> {
    return httpClient
      .delete<HttpMessageBody<null | void>>(`/admin/ai/prompt-templates/${id}`)
      .then(unwrapVoid)
  },

  /** 经验沉淀人审（Issue #184 UoW-3）：按状态列条目，默认查 PENDING 待审队列。 */
  listExperienceLessons(status: AiExperienceLessonStatus): Promise<AiExperienceLessonListItem[]> {
    return httpClient
      .get<HttpMessageBody<AiExperienceLessonListItem[]>>(
        `/admin/ai/experience-lessons${toQueryString({ status })}`,
      )
      .then(unwrapData)
  },

  getExperienceLesson(id: number): Promise<AiExperienceLesson> {
    return httpClient
      .get<HttpMessageBody<AiExperienceLesson>>(`/admin/ai/experience-lessons/${id}`)
      .then(unwrapData)
  },

  createExperienceLesson(input: AiExperienceLessonCreateInput): Promise<AiExperienceLesson> {
    return httpClient
      .post<HttpMessageBody<AiExperienceLesson>, AiExperienceLessonCreateInput>(
        '/admin/ai/experience-lessons',
        input,
      )
      .then(unwrapData)
  },

  approveExperienceLesson(id: number, input: AiExperienceLessonApproveInput): Promise<AiExperienceLesson> {
    return httpClient
      .post<HttpMessageBody<AiExperienceLesson>, AiExperienceLessonApproveInput>(
        `/admin/ai/experience-lessons/${id}/approve`,
        input,
      )
      .then(unwrapData)
  },

  rejectExperienceLesson(id: number): Promise<AiExperienceLesson> {
    return httpClient
      .post<HttpMessageBody<AiExperienceLesson>, Record<string, never>>(
        `/admin/ai/experience-lessons/${id}/reject`,
        {},
      )
      .then(unwrapData)
  },

  disableExperienceLesson(id: number): Promise<AiExperienceLesson> {
    return httpClient
      .post<HttpMessageBody<AiExperienceLesson>, Record<string, never>>(
        `/admin/ai/experience-lessons/${id}/disable`,
        {},
      )
      .then(unwrapData)
  },

  /** 手动批量提炼：两项可缺省（服务端默认 14 天 / 40 轮），回汇总五数。 */
  extractExperienceLessons(input: {
    windowDays?: number | null
    maxTurns?: number | null
  }): Promise<AiExperienceExtractionResult> {
    return httpClient
      .post<HttpMessageBody<AiExperienceExtractionResult>, typeof input>(
        '/admin/ai/experience-lessons/extract',
        input,
      )
      .then(unwrapData)
  },

  getRuntimeConfig(): Promise<AiRuntimeConfig> {
    return httpClient.get<HttpMessageBody<AiRuntimeConfig>>('/admin/ai/runtime-config').then(unwrapData)
  },

  updateRuntimeConfig(input: AiRuntimeConfigUpdateInput): Promise<AiRuntimeConfig> {
    return httpClient
      .put<HttpMessageBody<AiRuntimeConfig>, AiRuntimeConfigUpdateInput>('/admin/ai/runtime-config', input)
      .then(unwrapData)
  },

  retryRuntimeConfigPush(): Promise<AiRuntimeConfig> {
    return httpClient
      .post<HttpMessageBody<AiRuntimeConfig>, Record<string, never>>('/admin/ai/runtime-config/retry-push', {})
      .then(unwrapData)
  },

  /** MCP 全局注册表（Issue #192）：与运行配置共用同一行与推送管线，密钥只回 hint。 */
  getMcpConfig(): Promise<AiMcpConfig> {
    return httpClient.get<HttpMessageBody<AiMcpConfig>>('/admin/ai/mcp-config').then(unwrapData)
  },

  /** 整表保存注册表：条目顺序即注册顺序，空列表＝清空全部；推送重试复用 runtime-config/retry-push。 */
  updateMcpConfig(servers: AiMcpServerEntryInput[]): Promise<AiMcpConfig> {
    return httpClient
      .put<HttpMessageBody<AiMcpConfig>, { servers: AiMcpServerEntryInput[] }>('/admin/ai/mcp-config', {
        servers,
      })
      .then(unwrapData)
  },

  /** 用量聚合（Issue #140 UoW-2）：窗口内一次返回 daily/byAgent/byModel/recent；source 省略＝全部。 */
  getAiUsage(query: { source?: AiUsageSource; days?: number; limit?: number }): Promise<AiUsageReport> {
    return httpClient
      .get<HttpMessageBody<AiUsageReport>>(`/admin/ai/usage${toQueryString({ ...query })}`)
      .then(unwrapData)
  },

  listGatewayAccessKeys(): Promise<GatewayAccessKey[]> {
    return httpClient
      .get<HttpMessageBody<GatewayAccessKey[]>>('/admin/ai/gateway-access-keys')
      .then(unwrapData)
  },

  issueGatewayAccessKey(input: GatewayAccessKeyIssueInput): Promise<GatewayAccessKeyIssueResponse> {
    return httpClient
      .post<HttpMessageBody<GatewayAccessKeyIssueResponse>, GatewayAccessKeyIssueInput>(
        '/admin/ai/gateway-access-keys',
        input,
      )
      .then(unwrapData)
  },

  revokeGatewayAccessKey(id: number): Promise<GatewayAccessKey> {
    return httpClient
      .post<HttpMessageBody<GatewayAccessKey>, Record<string, never>>(
        `/admin/ai/gateway-access-keys/${id}/revoke`,
        {},
      )
      .then(unwrapData)
  },
}
