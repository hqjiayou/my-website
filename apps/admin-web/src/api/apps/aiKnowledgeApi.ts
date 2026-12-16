/**
 * AI 知识库 API：文档 CRUD/上传、知识空间、跨 agent 关联、嵌入类登记、全站 reembed/reindex。
 */
import type { PageResult } from '@/types/site'
import type { HttpMessageBody } from '@/types/rbac'
import type {
  AiEmbeddingClass,
  AiEmbeddingClassSaveItem,
  AiKnowledgeArchiveResult,
  AiKnowledgeBase,
  AiKnowledgeDetail,
  AiKnowledgeListItem,
  AiKnowledgeListQuery,
  AiKnowledgeOverview,
  AiKnowledgeReembedResult,
  CreateAiKnowledgeInput,
  UpdateAiKnowledgeInput,
} from '@/types/ai'
import { httpClient } from '@/utils/http/axios'
import { unwrapData } from '@/utils/http/unwrap'

import { REEMBED_TIMEOUT_MS, UPLOAD_TIMEOUT_MS, aiBase, toQueryString, unwrapVoid } from './aiApiShared'

export const aiKnowledgeApi = {
  /** 嵌入类登记（Issue #126；scope 于 Issue #209 UoW-3 改知识空间）：baseId 省略＝全站 scope；行内 spec/类键由服务端从入口解析。 */
  listEmbeddingClasses(baseId?: number): Promise<AiEmbeddingClass[]> {
    const qs = toQueryString({ baseId })
    return httpClient
      .get<HttpMessageBody<AiEmbeddingClass[]>>(`/admin/ai/embedding-classes${qs}`)
      .then(unwrapData)
  },

  /** 整表保存：有序 items 整体替换该 scope 的登记，空列表＝清空。 */
  replaceEmbeddingClasses(
    baseId: number | undefined,
    items: AiEmbeddingClassSaveItem[],
  ): Promise<AiEmbeddingClass[]> {
    const qs = toQueryString({ baseId })
    return httpClient
      .put<HttpMessageBody<AiEmbeddingClass[]>, { items: AiEmbeddingClassSaveItem[] }>(
        `/admin/ai/embedding-classes${qs}`,
        { items },
      )
      .then(unwrapData)
  },

  listKnowledgeDocuments(
    agentId: number,
    query: AiKnowledgeListQuery = {},
  ): Promise<PageResult<AiKnowledgeListItem>> {
    const qs = toQueryString({
      pageNum: query.pageNum ?? 1,
      pageSize: query.pageSize ?? 20,
      status: query.status,
      baseId: query.baseId,
    })
    return httpClient
      .get<HttpMessageBody<PageResult<AiKnowledgeListItem>>>(
        `${aiBase(agentId)}/knowledge-documents${qs}`,
      )
      .then(unwrapData)
  },

  getKnowledgeDocument(agentId: number, id: number): Promise<AiKnowledgeDetail> {
    return httpClient
      .get<HttpMessageBody<AiKnowledgeDetail>>(`${aiBase(agentId)}/knowledge-documents/${id}`)
      .then(unwrapData)
  },

  createKnowledgeDocument(agentId: number, input: CreateAiKnowledgeInput): Promise<AiKnowledgeDetail> {
    return httpClient
      .post<HttpMessageBody<AiKnowledgeDetail>, CreateAiKnowledgeInput>(
        `${aiBase(agentId)}/knowledge-documents`,
        input,
      )
      .then(unwrapData)
  },

  uploadKnowledgeDocument(
    agentId: number,
    file: File,
    mode: 'CLI' | 'KEY',
    title?: string,
    baseId?: number | null,
  ): Promise<AiKnowledgeDetail> {
    const form = new FormData()
    form.append('file', file)
    // mode 必填（Issue #208）：图片/扫描 PDF 的转写只走所选模式的链
    form.append('mode', mode)
    const trimmed = title?.trim()
    if (trimmed) {
      form.append('title', trimmed)
    }
    if (baseId != null) {
      form.append('baseId', String(baseId))
    }
    return httpClient
      .post<HttpMessageBody<AiKnowledgeDetail>, FormData>(
        `${aiBase(agentId)}/knowledge-documents/upload`,
        form,
        { timeout: UPLOAD_TIMEOUT_MS },
      )
      .then(unwrapData)
  },

  uploadKnowledgeArchive(
    agentId: number,
    file: File,
    mode: 'CLI' | 'KEY',
    baseId?: number | null,
  ): Promise<AiKnowledgeArchiveResult> {
    const form = new FormData()
    form.append('file', file)
    form.append('mode', mode)
    if (baseId != null) {
      form.append('baseId', String(baseId))
    }
    return httpClient
      .post<HttpMessageBody<AiKnowledgeArchiveResult>, FormData>(
        `${aiBase(agentId)}/knowledge-documents/upload-archive`,
        form,
        { timeout: UPLOAD_TIMEOUT_MS },
      )
      .then(unwrapData)
  },

  getKnowledgeDocumentFile(
    agentId: number,
    id: number,
  ): Promise<{ url: string; filename: string | null; sourceFormat: string | null }> {
    return httpClient
      .get<HttpMessageBody<{ url: string; filename: string | null; sourceFormat: string | null }>>(
        `${aiBase(agentId)}/knowledge-documents/${id}/file`,
      )
      .then(unwrapData)
  },

  reindexKnowledgeDocument(agentId: number, id: number): Promise<AiKnowledgeDetail> {
    return httpClient
      .post<HttpMessageBody<AiKnowledgeDetail>, Record<string, never>>(
        `${aiBase(agentId)}/knowledge-documents/${id}/reindex`,
        {},
      )
      .then(unwrapData)
  },

  updateKnowledgeDocument(
    agentId: number,
    id: number,
    input: UpdateAiKnowledgeInput,
  ): Promise<AiKnowledgeDetail> {
    return httpClient
      .put<HttpMessageBody<AiKnowledgeDetail>, UpdateAiKnowledgeInput>(
        `${aiBase(agentId)}/knowledge-documents/${id}`,
        input,
      )
      .then(unwrapData)
  },

  listKnowledgeBases(agentId: number): Promise<AiKnowledgeBase[]> {
    return httpClient
      .get<HttpMessageBody<AiKnowledgeBase[]>>(`${aiBase(agentId)}/knowledge-bases`)
      .then(unwrapData)
  },

  createKnowledgeBase(agentId: number, name: string): Promise<AiKnowledgeBase> {
    return httpClient
      .post<HttpMessageBody<AiKnowledgeBase>, { name: string }>(`${aiBase(agentId)}/knowledge-bases`, {
        name,
      })
      .then(unwrapData)
  },

  deleteKnowledgeBase(agentId: number, baseId: number): Promise<void> {
    return httpClient
      .delete<HttpMessageBody<null>>(`${aiBase(agentId)}/knowledge-bases/${baseId}`)
      .then(() => undefined)
  },

  listAllKnowledgeBases(): Promise<AiKnowledgeBase[]> {
    return httpClient
      .get<HttpMessageBody<AiKnowledgeBase[]>>(`/admin/ai/knowledge-bases`)
      .then(unwrapData)
      // 防御：接口返回 null 或缺字段时不让页面崩（P0-1）
      .then((list) => (Array.isArray(list) ? list : []).map((base) => ({ ...base, linkedAgentIds: base.linkedAgentIds ?? [] })))
  },

  linkKnowledgeBase(baseId: number, targetAgentId: number): Promise<void> {
    return httpClient
      .post<HttpMessageBody<null>>(`/admin/ai/knowledge-bases/${baseId}/links/${targetAgentId}`, {})
      .then(() => undefined)
  },

  unlinkKnowledgeBase(baseId: number, targetAgentId: number): Promise<void> {
    return httpClient
      .delete<HttpMessageBody<null>>(`/admin/ai/knowledge-bases/${baseId}/links/${targetAgentId}`)
      .then(() => undefined)
  },

  getKnowledgeOverview(): Promise<AiKnowledgeOverview> {
    return httpClient
      .get<HttpMessageBody<AiKnowledgeOverview>>(`/admin/ai/knowledge-overview`)
      .then(unwrapData)
      // 防御：缺数组字段时补空，避免 overview.recentFailures.length 崩溃（P0-1）
      .then((o) => ({ ...o, sites: o?.sites ?? [], recentFailures: o?.recentFailures ?? [] }))
  },

  reindexFailedKnowledge(): Promise<{ attempted: number; succeeded: number }> {
    return httpClient
      .post<HttpMessageBody<{ attempted: number; succeeded: number }>>(
        `/admin/ai/knowledge/reindex-failed`,
        {},
      )
      .then(unwrapData)
  },

  reembedKnowledge(): Promise<AiKnowledgeReembedResult> {
    return httpClient
      .post<HttpMessageBody<AiKnowledgeReembedResult>>('/admin/ai/knowledge/reembed', undefined, {
        timeout: REEMBED_TIMEOUT_MS,
      })
      .then(unwrapData)
  },

  deleteKnowledgeDocument(agentId: number, id: number): Promise<void> {
    return httpClient
      .delete<HttpMessageBody<null | void>>(`${aiBase(agentId)}/knowledge-documents/${id}`)
      .then(unwrapVoid)
  },
}
