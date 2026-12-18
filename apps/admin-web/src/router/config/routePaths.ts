/** 路由路径常量（零依赖，可供 layout / pages / router/navigation 安全导入）。 */
export const ROUTES = {
  root: '/',
  login: '/login',
  forbidden: '/403',
  dashboard: '/dashboard',
  inbox: '/inbox',
  system: {
    users: '/system/users',
    userCreate: '/system/users/new',
    userEdit: (userId: number | string) => `/system/users/${userId}/edit`,
    userRoles: (userId: number | string) => `/system/users/${userId}/roles`,
    roles: '/system/roles',
    roleCreate: '/system/roles/new',
    roleEdit: (roleId: number | string) => `/system/roles/${roleId}/edit`,
    rolePermissions: (roleId: number | string) => `/system/roles/${roleId}/permissions`,
    permissions: '/system/permissions',
    menus: '/system/menus',
  },
  apps: {
    sites: '/agent',
    agentCreate: '/agent/create',
    agentDetailPattern: '/agent/:agentId',
    agentDetail: (agentId: number | string) => `/agent/${agentId}`,
    agent: (agentId: number | string) => `/agent/${agentId}/agent`,
    agentConfig: (agentId: number | string) => `/agent/${agentId}/agent/config`,
    agentConfigModels: (agentId: number | string) => `/agent/${agentId}/agent/config/models`,
    agentConfigPrompt: (agentId: number | string) => `/agent/${agentId}/agent/config/prompt`,
    agentConfigKnowledge: (agentId: number | string) => `/agent/${agentId}/agent/config/knowledge`,
    agentConfigTools: (agentId: number | string) => `/agent/${agentId}/agent/config/tools`,
    /** 旧路径：Studio 起 redirect → agent（Build + Playground），保留供兼容链接。 */
    agentDebug: (agentId: number | string) => `/agent/${agentId}/agent/debug`,
    agentVersions: (agentId: number | string) => `/agent/${agentId}/agent/versions`,
    agentRuns: (agentId: number | string) => `/agent/${agentId}/agent/runs`,
    agentSettings: (agentId: number | string) => `/agent/${agentId}/agent/settings`,
    /** 旧路径：redirect → config/prompt 等（保留函数供兼容链接）。 */
    agentPrompt: (agentId: number | string) => `/agent/${agentId}/agent/prompt`,
    agentKnowledge: (agentId: number | string) => `/agent/${agentId}/agent/knowledge`,
    agentConversations: (agentId: number | string) => `/agent/${agentId}/agent/conversations`,
    agentPreview: (agentId: number | string) => `/agent/${agentId}/agent/preview`,
    agentRuntime: (agentId: number | string) => `/agent/${agentId}/agent/runtime`,
    agentBasic: (agentId: number | string) => `/agent/${agentId}/basic`,
    agentAccess: (agentId: number | string) => `/agent/${agentId}/access`,
    agentDomain: (agentId: number | string) => `/agent/${agentId}/domain`,
    /** 旧 AI 页路径（仅供重定向匹配，不再作为导航目标）。 */
    agentAiLegacy: (agentId: number | string) => `/agent/${agentId}/ai`,
    agentFiles: (agentId: number | string) => `/agent/${agentId}/files`,
  },
  operation: {
    files: '/operation/files',
  },
  ai: {
    settings: '/ai/settings',
    usage: '/ai/usage',
    knowledgeBases: '/ai/knowledge-bases',
    conversations: '/ai/conversations',
    modelEntries: '/ai/model-entries',
    promptTemplates: '/ai/prompt-templates',
    mcpServers: '/ai/mcp-servers',
    skills: '/ai/skills',
    harnessLab: '/ai/harness-lab',
  },
  governance: {
    /** 旧「人员管理」并行面；adminRoutes 内 redirect → system.users */
    team: '/team',
  },
  legacy: {
    sites: '/sites',
    appsSites: '/apps/sites',
    /** #215 退役：「API 管理」页撤除，网关 Key 管理已搬入模型 API 管理页。 */
    api: '/agent/api',
    proxyServices: '/ai/proxy-services',
    /** #214 UoW-3 撤页：对话链模板区现居模型 API 管理页。 */
    chainPresets: '/ai/chain-presets',
    /** #214 UoW-4 撤页：配置预设退役，Prompt 模板独立成页。 */
    configPresets: '/ai/config-presets',
    ai: '/ai',
    settings: '/settings',
    /** #299 批三 D：逐 Agent Prompt 已并入 prompt-templates 单入口（?tab=agent-prompt）。 */
    aiPrompts: '/ai/prompts',
    /** 已下线占位页旧址：统一说明页，不裸 404。 */
    configParams: '/config/params',
    analytics: '/analytics',
    systemSettings: '/system',
    developer: '/developer',
  },
} as const
