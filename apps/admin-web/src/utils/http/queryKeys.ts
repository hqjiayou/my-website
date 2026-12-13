/**
 * React Query key 约定（FE-10，与 FE-02 配合）：
 *
 * - 用户隔离：同标签页换账号时由 SessionBridge 在身份终止边界全量
 *   `cancelQueries` + `clear`（见 querySessionIsolation），不在各 key 嵌 adminUserId。
 * - Agent 隔离：Agent 作用域数据必须带 agentId，前缀 `['sites', agentId, ...]`；
 *   外观沿用既有 `['appearances', agentId]`。
 * - 平台目录：前缀 `['ai', ...]`（模型入口、知识空间目录、Prompt 模板等）。
 *
 * 勿为换账号再造第二套按 key 清缓存；缺 scope 时补 key，而不是重复 clear。
 */
export const queryKeys = {
  sites: {
    root: ['sites'] as const,
    list: (filters: unknown) => ['sites', filters] as const,
    detail: (agentId: number) => ['sites', agentId] as const,
    appearance: (agentId: number) => ['appearances', agentId] as const,
    media: (agentId: number, filters?: unknown) =>
      filters === undefined
        ? (['sites', agentId, 'media'] as const)
        : (['sites', agentId, 'media', filters] as const),
    contents: (agentId: number, filters?: unknown) =>
      filters === undefined
        ? (['sites', agentId, 'contents'] as const)
        : (['sites', agentId, 'contents', filters] as const),
    ai: {
      root: (agentId: number) => ['sites', agentId, 'ai'] as const,
      chain: (agentId: number) => ['sites', agentId, 'ai', 'chain'] as const,
      prompt: (agentId: number) => ['sites', agentId, 'ai', 'prompt'] as const,
      knowledge: (agentId: number, ...rest: unknown[]) =>
        ['sites', agentId, 'ai', 'knowledge', ...rest] as const,
      knowledgeBases: (agentId: number) => ['sites', agentId, 'ai', 'knowledge-bases'] as const,
      conversations: (agentId: number, ...rest: unknown[]) =>
        ['sites', agentId, 'ai', 'conversations', ...rest] as const,
      runtime: (agentId: number) => ['sites', agentId, 'ai', 'runtime'] as const,
      mcpSelection: (agentId: number) => ['sites', agentId, 'ai', 'mcp-selection'] as const,
      mcpReady: (agentId: number) => ['sites', agentId, 'ai', 'mcp-ready'] as const,
      publishedRevisions: (agentId: number) =>
        ['sites', agentId, 'ai', 'published-revisions'] as const,
      publishedRevision: (agentId: number, revisionNo: number) =>
        ['sites', agentId, 'ai', 'published-revisions', revisionNo] as const,
      workingCopySnapshot: (agentId: number) =>
        ['sites', agentId, 'ai', 'working-copy-snapshot'] as const,
      previewModel: (agentId: number, mode: string) =>
        ['sites', agentId, 'ai', 'preview', 'model', mode] as const,
      previewSkills: (agentId: number) => ['sites', agentId, 'ai', 'preview', 'skills'] as const,
    },
  },
  ai: {
    knowledgeBases: ['ai', 'knowledge-bases'] as const,
    knowledgeOverview: ['ai', 'knowledge-overview'] as const,
    knowledgeDocuments: (baseId: number | string) =>
      ['ai', 'knowledge-bases', baseId, 'documents'] as const,
    modelEntries: ['ai', 'model-entries'] as const,
    modelChannels: ['ai', 'model-channels'] as const,
    promptTemplates: ['ai', 'prompt-templates'] as const,
    skillCatalog: ['ai', 'skill-catalog'] as const,
    harnessLabReports: ['ai', 'harness-lab', 'reports'] as const,
    harnessLabReport: (name: string) => ['ai', 'harness-lab', 'reports', name] as const,
    mcpConfig: ['ai', 'mcp-config'] as const,
    runtimeConfig: ['ai', 'runtime-config'] as const,
    usage: (source: string, days: number) => ['ai', 'usage', source, days] as const,
  },
} as const
