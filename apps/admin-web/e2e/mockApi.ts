import type { Page, Route } from '@playwright/test'

import { buildCompletePreviewSseBody } from './previewSseMock'

/** 统一业务包装；与 unwrapData 契约一致。 */
function ok<T>(data: T) {
  return { code: 0, message: 'ok', data }
}

function fail(message: string, code = 40400) {
  return { code, message, data: null }
}

/**
 * 对齐 MenuNodeDto（menuCode/menuName/sort/path/icon/children）。
 * 树结构对照 Flyway V76/V77 侧栏 IA：Agent／平台／观测／系统。
 */
type MockMenuNode = {
  id: number
  menuCode: string
  menuName: string
  path: string | null
  icon: string | null
  sort: number
  status: string
  children: MockMenuNode[]
}

function leaf(
  id: number,
  menuCode: string,
  menuName: string,
  sort: number,
  path: string,
  icon: string,
): MockMenuNode {
  return { id, menuCode, menuName, path, icon, sort, status: 'ACTIVE', children: [] }
}

function group(
  id: number,
  menuCode: string,
  menuName: string,
  sort: number,
  icon: string,
  children: MockMenuNode[],
): MockMenuNode {
  return { id, menuCode, menuName, path: null, icon, sort, status: 'ACTIVE', children }
}

/** 真实导航所需节点（英文名便于 en-US mock 选择器稳定）。 */
const MOCK_MENUS: MockMenuNode[] = [
  group(100, 'admin:menu:apps', 'Agent', 10, 'layers', [
    leaf(101, 'admin:menu:apps.sites', 'Agent', 10, '/agent', 'layers'),
  ]),
  group(200, 'admin:menu:platform', 'Platform', 20, 'blocks', [
    leaf(201, 'admin:menu:ai.modelentries', 'Model API', 10, '/ai/model-entries', 'plug'),
    leaf(202, 'admin:menu:ai.knowledgebases', 'Knowledge spaces', 20, '/ai/knowledge-bases', 'book-open'),
    leaf(203, 'admin:menu:ai.prompttemplates', 'Prompt templates', 30, '/ai/prompt-templates', 'file-text'),
    leaf(204, 'admin:menu:ai.mcpservers', 'MCP', 40, '/ai/mcp-servers', 'server'),
    leaf(205, 'admin:menu:ai.skills', 'Skills', 50, '/ai/skills', 'sliders'),
    leaf(206, 'admin:menu:ai.settings', 'Runtime settings', 60, '/ai/settings', 'settings'),
  ]),
  group(300, 'admin:menu:stats', 'Observe', 30, 'chart', [
    leaf(301, 'admin:menu:ai.usage', 'AI usage', 10, '/ai/usage', 'chart'),
    leaf(302, 'admin:menu:ai.harnessLab', 'Harness lab', 20, '/ai/harness-lab', 'file-text'),
  ]),
  group(400, 'admin:menu:system', 'System', 40, 'setting', [
    leaf(401, 'admin:menu:system.user', 'Users', 10, '/system/users', 'user'),
    leaf(402, 'admin:menu:system.role', 'Roles', 20, '/system/roles', 'team'),
    leaf(403, 'admin:menu:system.menu', 'Menus', 40, '/system/menus', 'menu'),
  ]),
]

const AGENT = {
  id: 42,
  agentCode: 'demo-agent',
  agentName: 'Demo Agent',
  agentType: 'general',
  agentKind: 'AI_ONLY',
  status: 'ACTIVE',
  defaultDomain: null,
  description: 'mock',
  version: 1,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-09T00:00:00Z',
  subscriptionCount: 1,
  chainKeyCount: 1,
  chainCliCount: 0,
  promptTemplateId: null,
  promptTemplateName: null,
  promptConfigured: true,
  defaultSkillCount: 1,
}

const FULL_PERMISSIONS = [
  'admin:agent:list',
  'admin:agent:create',
  'admin:agent:update',
  'admin:agent:status',
  'admin:agent:delete',
  'admin:ai-prompt:read',
  'admin:ai-prompt:update',
  'admin:ai-kb:list',
  'admin:ai-kb:update',
  'admin:ai-conversation:list',
  'admin:ai-model:read',
  'admin:ai-model:update',
  'admin:user:list',
  'admin:role:list',
  'admin:menu:list',
  'admin:media:list',
  'admin:content:list',
]

const MODEL_ENTRY_KEY = {
  id: 1,
  displayName: 'Mock Model',
  modelSpec: 'openai:gpt-test',
  mode: 'KEY',
  enabled: true,
  defaultEntry: true,
  derived: false,
  derivedSource: null,
  apiKeyConfigured: true,
  apiKeyHint: 'sk-…test',
  baseUrl: 'https://api.openai.com/v1',
  alias: null,
  sourceAgentId: null,
  embeddingSpec: null,
  version: 1,
  updatedAt: '2026-11-09T00:00:00Z',
  channelId: 11,
}

/** CLI 派生行：只读；mock 故意不带 apiKey 明文。 */
const MODEL_ENTRY_CLI = {
  id: 2,
  displayName: 'gpt-test-cli',
  modelSpec: 'openai:codex-oauth/gpt-test-cli',
  mode: 'CLI',
  enabled: true,
  defaultEntry: false,
  derived: true,
  derivedSource: 'PROXY',
  apiKeyConfigured: true,
  apiKeyHint: 'cli-…key',
  baseUrl: 'http://127.0.0.1:8317/v1',
  alias: null,
  sourceAgentId: null,
  embeddingSpec: null,
  version: 1,
  updatedAt: '2026-11-09T00:00:00Z',
  channelId: 10,
}

const MODEL_ENTRY_DISABLED = {
  ...MODEL_ENTRY_KEY,
  id: 3,
  displayName: 'Disabled Model',
  modelSpec: 'openai:gpt-disabled',
  enabled: false,
  defaultEntry: false,
  apiKeyHint: 'sk-…off',
}

const MODEL_ENTRIES = [MODEL_ENTRY_KEY, MODEL_ENTRY_CLI, MODEL_ENTRY_DISABLED]

const MODEL_CHANNEL_TYPES = [
  { type: 'CODEX_OAUTH', brand: 'openai', authType: 'OAUTH', entryMode: 'CLI', protocolPrefix: 'openai:', cpaProvider: 'codex', cpaPrefix: 'codex-oauth' },
  { type: 'OPENAI_API', brand: 'openai', authType: 'API_KEY', entryMode: 'KEY', protocolPrefix: 'openai:', cpaProvider: null, cpaPrefix: null },
  { type: 'AZURE_OPENAI', brand: 'openai', authType: 'API_KEY', entryMode: 'KEY', protocolPrefix: 'azure:', cpaProvider: null, cpaPrefix: null },
  { type: 'CLAUDE_OAUTH', brand: 'anthropic', authType: 'OAUTH', entryMode: 'CLI', protocolPrefix: 'openai:', cpaProvider: 'claude', cpaPrefix: 'claude-oauth' },
  { type: 'ANTHROPIC_API', brand: 'anthropic', authType: 'API_KEY', entryMode: 'KEY', protocolPrefix: 'anthropic:', cpaProvider: null, cpaPrefix: null },
  { type: 'ANTIGRAVITY', brand: 'google', authType: 'OAUTH', entryMode: 'CLI', protocolPrefix: 'openai:', cpaProvider: 'antigravity', cpaPrefix: 'antigravity' },
  { type: 'GEMINI_API', brand: 'google', authType: 'API_KEY', entryMode: 'KEY', protocolPrefix: 'google:', cpaProvider: null, cpaPrefix: null },
  { type: 'MUSE_CODE_OAUTH', brand: 'meta', authType: 'OAUTH', entryMode: 'CLI', protocolPrefix: 'openai:', cpaProvider: 'meta', cpaPrefix: 'muse-oauth' },
]

/** OAuth 通道 key 是代理客户端 key，同样只回末尾提示。 */
const MODEL_CHANNELS = [
  {
    id: 10,
    channelType: 'CODEX_OAUTH',
    brand: 'openai',
    authType: 'OAUTH',
    displayName: 'Codex OAuth',
    apiKeyConfigured: true,
    apiKeyHint: 'cli-…key',
    baseUrl: 'http://127.0.0.1:8317/v1',
    entryCount: 1,
    enabledEntryCount: 1,
    version: 1,
    updatedAt: '2026-11-09T00:00:00Z',
  },
  {
    id: 11,
    channelType: 'OPENAI_API',
    brand: 'openai',
    authType: 'API_KEY',
    displayName: 'OpenAI Main',
    apiKeyConfigured: true,
    apiKeyHint: 'sk-…test',
    baseUrl: 'https://api.openai.com/v1',
    entryCount: 2,
    enabledEntryCount: 1,
    version: 1,
    updatedAt: '2026-11-09T00:00:00Z',
  },
]

const AGENT_B = {
  ...AGENT,
  id: 43,
  agentCode: 'other-agent',
  agentName: 'Other Agent',
  subscriptionCount: 0,
  chainKeyCount: 0,
}

const SKILL_CATALOG = {
  skills: [
    {
      id: 'orchestration',
      description: 'Orchestrate multi-step work with Todo.',
      version: '1.0.0',
      license: null,
      compatibility: null,
      metadata: {},
      allowedTools: [],
    },
    {
      id: 'doc-qa-cited',
      description: 'Answer with citations from knowledge docs.',
      version: '1.0.0',
      license: null,
      compatibility: null,
      metadata: {},
      allowedTools: [],
    },
  ],
  skillsSelfSelectEnabled: true,
}

const MCP_CONFIG = {
  servers: [
    {
      name: 'filesystem',
      transport: 'stdio',
      urlConfigured: false,
      urlHint: null,
      enabled: true,
      toolPrefix: null,
      initTimeoutSeconds: null,
      command: 'npx',
      args: [],
      cwd: null,
      headers: [],
      env: [],
    },
    {
      name: 'legacy-off',
      transport: 'stdio',
      urlConfigured: false,
      urlHint: null,
      enabled: false,
      toolPrefix: null,
      initTimeoutSeconds: null,
      command: 'npx',
      args: [],
      cwd: null,
      headers: [],
      env: [],
    },
  ],
  configVersion: 1,
  lastPushStatus: null,
  lastPushMessage: null,
  lastPushedAt: null,
  version: 1,
  updatedAt: null,
}

const PROXY_ACCOUNT = {
  name: 'codex-demo.json',
  provider: 'codex',
  disabled: false,
  unavailable: false,
  email: 'demo@example.com',
  success: 3,
  failed: 0,
  usedPercent: 12,
  modelUsedPercent: { 'gpt-test-cli': 8 },
}

const PROXY_STATUS = {
  name: 'CLIProxyAPI',
  baseUrl: 'http://127.0.0.1:8317',
  reachable: true,
  managementConfigured: true,
  accounts: [PROXY_ACCOUNT],
  accountPacing: null,
  forceModelPrefix: true,
}

const PROXY_USAGE = {
  apiBaseUrl: 'http://127.0.0.1:8317/v1',
  callable: true,
  accounts: [
    {
      name: PROXY_ACCOUNT.name,
      provider: PROXY_ACCOUNT.provider,
      disabled: false,
      unavailable: false,
      modelIds: ['gpt-test-cli'],
    },
  ],
}

const KNOWLEDGE_BASE_OWNED = {
  id: 7,
  agentId: 42,
  ownerAgentName: 'Demo Agent',
  name: 'Demo KB',
  isDefault: true,
  owned: true,
  documentCount: 2,
  linkedAgentIds: [] as number[],
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-09T00:00:00Z',
}

const KNOWLEDGE_BASE_OTHER = {
  id: 8,
  agentId: 43,
  ownerAgentName: 'Other Agent',
  name: 'Shared KB',
  isDefault: false,
  owned: false,
  documentCount: 5,
  linkedAgentIds: [] as number[],
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-09T00:00:00Z',
}

/** 关联 POST 故意失败，用于 PR-4.1 部分成功冒烟。 */
const KNOWLEDGE_BASE_FAIL = {
  id: 9,
  agentId: 43,
  ownerAgentName: 'Other Agent',
  name: 'Fail KB',
  isDefault: false,
  owned: false,
  documentCount: 1,
  linkedAgentIds: [] as number[],
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-09T00:00:00Z',
}

export type MockAuthOptions = {
  /** 覆盖 /admin/auth/me 的 permissions；用于无权限冒烟。 */
  permissions?: string[]
  /**
   * 覆盖 roles。默认：未限制权限时用 super_admin；显式传入 permissions 时用 mock_admin，
   * 避免前端 hasPermission 的 super_admin 短路淹没权限冒烟。
   */
  roles?: string[]
  /** Prompt PUT / load-template 人为延迟（ms），用于保存中继续编辑 / 写互斥 e2e。 */
  promptWriteDelayMs?: number
  /** 下一次 Prompt PUT 失败一次（之后恢复成功），用于失败恢复 e2e。 */
  promptPutFailOnce?: boolean
}

function buildMe(permissions: string[], roles: string[]) {
  return {
    user: {
      userCode: 'ADMIN_000001',
      username: 'mock-admin',
      displayName: 'Mock Admin',
      avatarUrl: null,
      status: 'ACTIVE',
    },
    roles,
    permissions,
    menus: MOCK_MENUS,
  }
}

/** 关键读接口未匹配时不得用空对象掩盖；与菜单 / agent / model / preview 同口径。 */
function isCriticalApiPath(path: string): boolean {
  if (path === '/admin/auth/me' || path === '/admin/menus' || path === '/admin/agents') return true
  if (/^\/admin\/agents\/\d+$/.test(path)) return true
  if (path.includes('/model-channels') || path.includes('/model-entries')) return true
  if (path.includes('/preview/')) return true
  return false
}

async function json(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  })
}

/**
 * Agent Console V2 浏览器冒烟用 Mock API。
 * 标注：此处不验证真实后端契约，只覆盖路由/布局/权限 UI。
 */
export async function installAgentConsoleMocks(page: Page, options: MockAuthOptions = {}) {
  const permissions = options.permissions ?? FULL_PERMISSIONS
  const roles =
    options.roles ?? (options.permissions != null ? ['mock_admin'] : ['super_admin'])
  const me = buildMe(permissions, roles)
  const promptWriteDelayMs = options.promptWriteDelayMs ?? 0
  let promptPutFailOnce = options.promptPutFailOnce === true
  // 设置模板 e2e：运行配置 / MCP 注册表按页会话有状态，保存后版本 +1、回读即新值。
  let runtimeConfig = {
    retrievalDatabaseUrlConfigured: true,
    retrievalDatabaseUrlMasked: 'postgresql://***@db:5432/rag',
    aiEmbeddingModel: 'text-embedding-3-small',
    aiEmbeddingDimensions: 1536,
    geminiApiKeyConfigured: false,
    geminiApiKeyHint: null as string | null,
    configVersion: 3,
    lastPushStatus: 'APPLIED' as string | null,
    lastPushMessage: null as string | null,
    lastPushedAt: '2026-12-16T09:00:00Z' as string | null,
    version: 3,
    updatedAt: '2026-12-16T09:00:00Z' as string | null,
  }
  let mcpConfig = structuredClone(MCP_CONFIG)
  let chainState = { agentId: 42, keyEntryIds: [1], cliEntryIds: [] as number[] }
  const emptyPrompt = (agentId: number) => ({
    agentId,
    systemPrompt: 'You are a helpful assistant.',
    temperature: 0.2,
    promptTemplateId: null as number | null,
    promptTemplateName: null as string | null,
    defaultSkillIds: [] as string[],
    toolPermissionModes: {} as Record<string, string>,
  })
  const promptByAgent = new Map<number, ReturnType<typeof emptyPrompt>>([
    [42, emptyPrompt(42)],
    [43, emptyPrompt(43)],
  ])
  let mcpSelection = { mode: 'INHERIT' as string, serverNames: [] as string[] }
  // #298 UoW-1：探針集有狀態 mock（initialized/syncToken/baseSyncToken 409 口徑同後端）
  const probeSets = new Map<number, { probes: unknown[]; initialized: boolean; syncToken: number }>()
  let probeRowSeq = 0
  // V5 列表模板：角色管理（super_admin 不可选 / 不可编辑）
  // V6 值班台：经验待审种子（agent 42 一条 PENDING），approve/reject/disable 改状态
  let mockLessons = [
    {
      id: 7,
      title: 'Weather API rate limit: retry with backoff',
      lessonSummary: 'On 429 from weather.query, wait and retry once instead of failing the turn.',
      sourceAgentId: 42,
      status: 'PENDING',
      lessonNo: null,
      createdAt: '2026-11-09T07:00:00Z',
      reviewedAt: null,
    },
  ]
  let mockRoles = [
    { id: 1, roleCode: 'super_admin', roleName: 'Super admin', status: 'ACTIVE', description: 'Built-in' },
    { id: 2, roleCode: 'ops', roleName: 'Operations', status: 'ACTIVE', description: 'Runs agents' },
    { id: 3, roleCode: 'viewer', roleName: 'Viewer', status: 'DISABLED', description: null as string | null },
  ]
  // V5 列表模板：用户管理（含受保护用户，验证批量选择排除）
  let mockUsers = [
    { id: 1, userCode: 'ADMIN_000001', username: 'root', displayName: 'Root', email: 'root@example.com', phone: null, status: 'ACTIVE', protectedUser: true },
    { id: 2, userCode: 'ADMIN_000002', username: 'alice', displayName: 'Alice Chen', email: 'alice@example.com', phone: '13800000001', status: 'ACTIVE', protectedUser: false },
    { id: 3, userCode: 'ADMIN_000003', username: 'bob', displayName: 'Bob Li', email: 'bob@example.com', phone: null, status: 'DISABLED', protectedUser: false },
    { id: 4, userCode: 'ADMIN_000004', username: 'carol', displayName: 'Carol Wang', email: 'carol@example.com', phone: null, status: 'ACTIVE', protectedUser: false },
  ]
  // V4 BE-2a/2b：记忆策略（工作副本）与计数摘要（不含正文）
  let memoryMode = 'ON'
  const memorySummary = { memoryCount: 3, userCount: 2, lastCreatedAt: '2026-12-10T03:00:00Z' }
  const knowledgeBases = [
    { ...KNOWLEDGE_BASE_OWNED, linkedAgentIds: [] as number[] },
    { ...KNOWLEDGE_BASE_OTHER, linkedAgentIds: [] as number[] },
    { ...KNOWLEDGE_BASE_FAIL, linkedAgentIds: [] as number[] },
  ]

  type MockPublishedRevision = {
    revisionNo: number
    contentHash: string
    note: string | null
    publishedAt: string
    publishedBy: number
    live: boolean
    snapshotSchemaVersion: number
    snapshot: {
      systemPrompt: string | null
      temperature: number | null
      promptTemplateId: number | null
      defaultSkillIds: string[]
      chainKeyEntryIds: number[]
      chainCliEntryIds: number[]
      mcp: { mode: string; serverNames: string[] }
      knowledgeBaseIds: number[]
      memoryMode?: string
      toolPermissionModes?: Record<string, string>
    }
  }
  const revisionsByAgent = new Map<number, MockPublishedRevision[]>()

  function buildWorkingSnapshot(agentId: number) {
    const prompt = promptByAgent.get(agentId) ?? emptyPrompt(agentId)
    const knowledgeBaseIds = knowledgeBases
      .filter((base) => base.agentId === agentId || base.linkedAgentIds.includes(agentId))
      .map((base) => base.id)
      .sort((a, b) => a - b)
    const sameChainAgent = chainState.agentId === agentId
    return {
      systemPrompt: prompt.systemPrompt,
      temperature: prompt.temperature,
      promptTemplateId: prompt.promptTemplateId,
      defaultSkillIds: [...prompt.defaultSkillIds],
      chainKeyEntryIds: sameChainAgent ? [...chainState.keyEntryIds] : [],
      chainCliEntryIds: sameChainAgent ? [...chainState.cliEntryIds] : [],
      mcp: { mode: mcpSelection.mode, serverNames: [...mcpSelection.serverNames] },
      knowledgeBaseIds,
      memoryMode,
      toolPermissionModes: { ...prompt.toolPermissionModes },
    }
  }

  function mockContentHash(snapshot: ReturnType<typeof buildWorkingSnapshot>) {
    return `mock-${JSON.stringify(snapshot)}`
  }

  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const method = request.method()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api/, '')

    if (path === '/auth/admin/login' && method === 'POST') {
      await json(route, ok({ accessToken: 'mock-access-token', expiresIn: 3600 }))
      return
    }
    if (path === '/admin/auth/me' && method === 'GET') {
      await json(route, ok(me))
      return
    }
    if (path === '/admin/menus' && method === 'GET') {
      await json(route, ok(MOCK_MENUS))
      return
    }
    if (path === '/admin/users' && method === 'GET') {
      const status = url.searchParams.get('status')
      await json(route, ok(status ? mockUsers.filter((u) => u.status === status) : mockUsers))
      return
    }
    if (/^\/admin\/users\/\d+\/status$/.test(path) && method === 'PATCH') {
      const id = Number(path.split('/')[3])
      const body = request.postDataJSON() as { status: string }
      mockUsers = mockUsers.map((u) => (u.id === id ? { ...u, status: body.status } : u))
      await json(route, ok(null))
      return
    }
    if (/^\/admin\/users\/\d+$/.test(path) && method === 'DELETE') {
      const id = Number(path.split('/')[3])
      mockUsers = mockUsers.filter((u) => u.id !== id)
      await json(route, ok(null))
      return
    }
    if (path === '/admin/roles' && method === 'GET') {
      const status = url.searchParams.get('status')
      await json(route, ok(status ? mockRoles.filter((r) => r.status === status) : mockRoles))
      return
    }
    if (/^\/admin\/roles\/\d+$/.test(path) && method === 'PUT') {
      const id = Number(path.split('/')[3])
      const body = request.postDataJSON() as { roleName: string; description?: string; status: string }
      mockRoles = mockRoles.map((r) => (r.id === id ? { ...r, ...body, description: body.description ?? null } : r))
      await json(route, ok(mockRoles.find((r) => r.id === id)))
      return
    }
    if (/^\/admin\/roles\/\d+$/.test(path) && method === 'DELETE') {
      const id = Number(path.split('/')[3])
      mockRoles = mockRoles.filter((r) => r.id !== id)
      await json(route, ok(null))
      return
    }
    if (path === '/admin/agents' && method === 'GET') {
      const keyword = (url.searchParams.get('keyword') ?? '').toLowerCase()
      const records = [AGENT, AGENT_B].filter(
        (a) => !keyword || a.agentName.toLowerCase().includes(keyword) || a.agentCode.toLowerCase().includes(keyword),
      )
      await json(
        route,
        ok({
          records,
          total: records.length,
          pageNum: Number(url.searchParams.get('pageNum') ?? 1),
          pageSize: Number(url.searchParams.get('pageSize') ?? 20),
        }),
      )
      return
    }
    if (path === '/admin/agents' && method === 'POST') {
      await json(route, ok({ ...AGENT, id: 99, agentName: 'Created Agent', agentCode: 'created-agent' }))
      return
    }
    if (/^\/admin\/agents\/\d+$/.test(path) && method === 'GET') {
      const id = Number(path.split('/').pop())
      await json(route, ok(id === 43 ? AGENT_B : AGENT))
      return
    }
    if (/^\/admin\/agents\/\d+$/.test(path) && (method === 'PUT' || method === 'PATCH')) {
      await json(route, ok({ ...AGENT, version: 2 }))
      return
    }
    if (/^\/admin\/agents\/\d+\/kind$/.test(path) && method === 'PUT') {
      await json(route, ok({ ...AGENT, agentKind: 'SITE', version: 2 }))
      return
    }
    if (/\/ai\/chain$/.test(path) && method === 'GET') {
      const agentId = Number(path.split('/')[3])
      await json(route, ok({ ...chainState, agentId }))
      return
    }
    if (/\/ai\/chain\/(KEY|CLI)$/.test(path) && method === 'PUT') {
      const mode = path.endsWith('/KEY') ? 'KEY' : 'CLI'
      const body = request.postDataJSON() as { entryIds?: number[] }
      const entryIds = body.entryIds ?? []
      chainState =
        mode === 'KEY'
          ? { ...chainState, keyEntryIds: entryIds }
          : { ...chainState, cliEntryIds: entryIds }
      await json(route, ok({ ...chainState }))
      return
    }
    if (/\/ai\/chain\//.test(path)) {
      await json(route, ok({ ...chainState }))
      return
    }
    if (/\/ai\/runtime$/.test(path)) {
      await json(
        route,
        ok({
          reachable: true,
          errorCode: null,
          status: {
            provider: 'openai:gpt-test',
            providerStatus: 'READY',
            fallbackProviders: [],
            mcpStatus: 'READY',
            mcpServers: [],
            limits: {
              maxRequests: null,
              maxToolCalls: null,
              maxTotalTokens: null,
              toolTimeoutSeconds: null,
              historyMaxChars: null,
            },
            retrievalStatus: 'READY',
            retrievalBlockedReason: null,
            harness: { background: true, guardrails: true, toolGuidance: true },
          },
        }),
      )
      return
    }
    if (path === '/admin/ai/model-entries/sync-cli' && method === 'POST') {
      await json(
        route,
        ok({
          status: 'OK',
          proxyReady: true,
          created: 0,
          claimed: 0,
          reactivated: 0,
          deactivated: 0,
          unchanged: 1,
          skippedNoClientKey: 0,
          prefixAssigned: 0,
          prefixFailed: 0,
          prefixEnforced: true,
        }),
      )
      return
    }
    if (path === '/admin/ai/model-channels' && method === 'GET') {
      await json(route, ok({ types: MODEL_CHANNEL_TYPES, channels: MODEL_CHANNELS, unassignedEntryCount: 0 }))
      return
    }
    if (path === '/admin/ai/model-entries' && method === 'GET') {
      // 永不回显密钥明文；仅脱敏 hint。
      await json(route, ok(MODEL_ENTRIES))
      return
    }
    if (/^\/admin\/ai\/model-entries\/\d+$/.test(path) && (method === 'PUT' || method === 'PATCH')) {
      const id = Number(path.split('/').pop())
      const existing = MODEL_ENTRIES.find((entry) => entry.id === id) ?? MODEL_ENTRY_KEY
      await json(route, ok({ ...existing, version: existing.version + 1 }))
      return
    }
    if (path === '/admin/ai/model-entries' || /\/model-entries(\/|$)/.test(path)) {
      await json(route, ok(MODEL_ENTRIES))
      return
    }
    if (/^\/admin\/agents\/\d+\/probes$/.test(path)) {
      const probeAgentId = Number(path.split('/')[3])
      const current = probeSets.get(probeAgentId) ?? { probes: [], initialized: false, syncToken: 0 }
      if (method === 'PUT') {
        const body = route.request().postDataJSON() as {
          probes: Record<string, unknown>[]
          baseSyncToken: number
        }
        if (body.baseSyncToken !== current.syncToken) {
          await route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ code: 1005, message: 'common.error.conflict', data: null }),
          })
          return
        }
        const probes = body.probes.map((probe) => ({ ...probe, id: ++probeRowSeq }))
        if (probes.length === 0) probeRowSeq += 1 // 空集墓碑行，token 前進
        const saved = { probes, initialized: true, syncToken: probeRowSeq }
        probeSets.set(probeAgentId, saved)
        await json(route, ok(saved))
        return
      }
      await json(route, ok(current))
      return
    }
    if (path === '/admin/inbox/attention' && method === 'GET') {
      await json(route, ok({
        facts: [
          { agentId: 42, agentName: 'Demo Agent', status: 'ACTIVE', conversations24h: 1, failedTurns24h: 0, lastFailedAt: null, pendingLessons: mockLessons.filter((l) => l.status === 'PENDING').length, lastActiveAt: new Date().toISOString(), liveRevisionNo: 1 },
          { agentId: 43, agentName: 'Other Agent', status: 'ACTIVE', conversations24h: 0, failedTurns24h: 0, lastFailedAt: null, pendingLessons: 0, lastActiveAt: null, liveRevisionNo: 1 },
        ],
        failedRuns: [],
        fetchedAt: new Date().toISOString(),
      }))
      return
    }
    if (path.startsWith('/admin/inbox/dispositions') || path === '/admin/inbox/audit') {
      await json(route, ok(method === 'GET' ? [] : { itemKey: 'mock', dismissedUntil: null }))
      return
    }
    if (path === '/admin/ai/experience-lessons' && method === 'GET') {
      const status = url.searchParams.get('status')
      await json(route, ok(status ? mockLessons.filter((l) => l.status === status) : mockLessons))
      return
    }
    if (/^\/admin\/ai\/experience-lessons\/\d+\/(approve|reject|disable)$/.test(path) && method === 'POST') {
      const id = Number(path.split('/')[4])
      const action = path.split('/')[5]
      const next = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'DISABLED'
      mockLessons = mockLessons.map((l) => (l.id === id ? { ...l, status: next } : l))
      await json(route, ok(mockLessons.find((l) => l.id === id)))
      return
    }
    if (path === '/admin/ai/harness-lab/reports' && method === 'GET') {
      await json(route, ok(HARNESS_LAB_REPORTS))
      return
    }
    if (path.startsWith('/admin/ai/harness-lab/reports/') && method === 'GET') {
      const detail = harnessLabReportDetail(decodeURIComponent(path.slice('/admin/ai/harness-lab/reports/'.length)))
      await json(route, detail == null ? fail('report not found') : ok(detail), detail == null ? 404 : 200)
      return
    }
    if (path === '/admin/ai/usage' && method === 'GET') {
      await json(route, ok(mockAiUsage(url.searchParams.get('source'), Number(url.searchParams.get('days') ?? 14))))
      return
    }
    if (path === '/admin/ai/proxy-services' && method === 'GET') {
      await json(route, ok(PROXY_STATUS))
      return
    }
    if (path === '/admin/ai/proxy-services/usage' && method === 'GET') {
      await json(route, ok(PROXY_USAGE))
      return
    }
    if (path === '/admin/ai/proxy-services/api-keys' && method === 'GET') {
      await json(route, ok({ apiKeys: ['mock-client-key'] }))
      return
    }
    if (/\/proxy-services\/api-keys/.test(path)) {
      await json(route, ok(method === 'POST' ? { apiKey: 'mock-client-key-created' } : null))
      return
    }
    if (/\/proxy-services\/login/.test(path)) {
      await json(route, ok({ provider: 'codex', url: 'https://example.com/oauth', state: 'mock' }))
      return
    }
    if (/\/proxy-services/.test(path)) {
      await json(route, ok(PROXY_STATUS))
      return
    }
    if (path === '/admin/ai/chain-presets' || /\/chain-presets(\/|$)/.test(path)) {
      await json(route, ok([]))
      return
    }
    if (path === '/admin/ai/knowledge-bases' && method === 'GET') {
      await json(route, ok(knowledgeBases))
      return
    }
    if (/\/knowledge-bases\/\d+\/links\/\d+$/.test(path) && method === 'POST') {
      const parts = path.split('/')
      const baseId = Number(parts[4])
      const targetAgentId = Number(parts[6])
      if (baseId === 9) {
        await json(route, { code: 50001, message: 'mock link failed', data: null }, 500)
        return
      }
      const base = knowledgeBases.find((item) => item.id === baseId)
      if (base && !base.linkedAgentIds.includes(targetAgentId)) {
        base.linkedAgentIds.push(targetAgentId)
      }
      await json(route, ok(null))
      return
    }
    if (/\/knowledge-bases\/\d+\/links\/\d+$/.test(path) && method === 'DELETE') {
      const parts = path.split('/')
      const baseId = Number(parts[4])
      const targetAgentId = Number(parts[6])
      const base = knowledgeBases.find((item) => item.id === baseId)
      if (base) {
        base.linkedAgentIds = base.linkedAgentIds.filter((id) => id !== targetAgentId)
      }
      await json(route, ok(null))
      return
    }
    if (/\/knowledge-bases/.test(path)) {
      await json(route, ok(method === 'GET' ? knowledgeBases : null))
      return
    }
    if (path === '/admin/ai/prompt-templates' || /\/prompt-templates(\/|$)/.test(path)) {
      await json(
        route,
        ok([
          {
            id: 11,
            name: 'Support template',
            systemPrompt: 'Copied from template.',
            temperature: 0.4,
            version: 1,
          },
        ]),
      )
      return
    }
    if (/\/ai\/prompt$/.test(path) && method === 'PUT') {
      if (promptWriteDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, promptWriteDelayMs))
      }
      if (promptPutFailOnce) {
        promptPutFailOnce = false
        await json(route, fail('mock: prompt save failed', 50001), 500)
        return
      }
      const agentId = Number(path.split('/')[3])
      const current = promptByAgent.get(agentId) ?? emptyPrompt(agentId)
      const body = request.postDataJSON() as {
        systemPrompt?: string | null
        temperature?: number | null
        defaultSkillIds?: string[]
        toolPermissionModes?: Record<string, string>
      }
      const next = {
        ...current,
        agentId,
        systemPrompt: body.systemPrompt ?? current.systemPrompt,
        temperature: body.temperature ?? current.temperature,
        defaultSkillIds: body.defaultSkillIds ?? current.defaultSkillIds,
        toolPermissionModes: body.toolPermissionModes ?? current.toolPermissionModes,
      }
      promptByAgent.set(agentId, next)
      await json(route, ok(next))
      return
    }
    if (/\/ai\/prompt\/load-template$/.test(path) && method === 'POST') {
      if (promptWriteDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, promptWriteDelayMs))
      }
      const agentId = Number(path.split('/')[3])
      const current = promptByAgent.get(agentId) ?? emptyPrompt(agentId)
      // 与真实请求体一致（{ templateId }）；缺省仍是 11，既有用例不变。其它 id 只用于 Versions 名称解析用例。
      const templateId = (request.postDataJSON() as { templateId?: number } | null)?.templateId ?? 11
      const next = {
        ...current,
        agentId,
        systemPrompt: 'Copied from template.',
        temperature: 0.4,
        promptTemplateId: templateId,
        promptTemplateName: templateId === 11 ? 'Support template' : `Template ${templateId}`,
      }
      promptByAgent.set(agentId, next)
      await json(route, ok(next))
      return
    }
    if (/\/ai\/memory-policy$/.test(path)) {
      if (method === 'PUT') {
        memoryMode = (request.postDataJSON() as { memoryMode: string }).memoryMode
      }
      await json(route, ok({ memoryMode }))
      return
    }
    if (/\/ai\/memories\/summary$/.test(path)) {
      await json(route, ok({ memoryMode, ...memorySummary }))
      return
    }
    if (/\/ai\/prompt(\/|$)/.test(path)) {
      const agentId = Number(path.split('/')[3])
      await json(route, ok(promptByAgent.get(agentId) ?? emptyPrompt(agentId)))
      return
    }
    if (/\/ai\/working-copy-snapshot$/.test(path) && method === 'GET') {
      const agentId = Number(path.split('/')[3])
      const snapshot = buildWorkingSnapshot(agentId)
      const contentHash = mockContentHash(snapshot)
      const live = (revisionsByAgent.get(agentId) ?? []).find((item) => item.live)
      // 与后端同口径：有 live 时 hash 不同才算有改动；从未发布过恒为 true。
      await json(
        route,
        ok({
          contentHash,
          liveContentHash: live?.contentHash ?? null,
          liveRevisionNo: live?.revisionNo ?? null,
          unpublishedChanges: !live || live.contentHash !== contentHash,
          snapshot,
        }),
      )
      return
    }
    if (/\/ai\/published-revisions\/\d+$/.test(path) && method === 'GET') {
      const parts = path.split('/')
      const agentId = Number(parts[3])
      const revisionNo = Number(parts[6])
      const row = (revisionsByAgent.get(agentId) ?? []).find((item) => item.revisionNo === revisionNo)
      if (!row) {
        await json(route, fail('mock: published revision not found', 1004), 404)
        return
      }
      await json(route, ok(row))
      return
    }
    if (/\/ai\/published-revisions$/.test(path) && method === 'GET') {
      const agentId = Number(path.split('/')[3])
      // 列表接口不带快照正文（与后端一致）
      const list = (revisionsByAgent.get(agentId) ?? []).map((revision) => {
        const item: Record<string, unknown> = { ...revision }
        delete item.snapshot
        delete item.snapshotSchemaVersion
        return item
      })
      await json(route, ok(list))
      return
    }
    if (/\/ai\/published-revisions$/.test(path) && method === 'POST') {
      const agentId = Number(path.split('/')[3])
      const body =
        (request.postDataJSON() as { note?: string | null; expectedLiveRevisionNo?: number | null } | null) ?? {}
      const snapshot = buildWorkingSnapshot(agentId)
      const contentHash = mockContentHash(snapshot)
      const existing = revisionsByAgent.get(agentId) ?? []
      const live = existing.find((item) => item.live)
      // 与后端同序：先校验前置条件（409 + data.currentLiveRevisionNo），再判「无变更」。
      // 已有 live 时前置条件不可省略（null 同样 409），仅首发允许 null。
      if (
        (body.expectedLiveRevisionNo == null && live != null) ||
        (body.expectedLiveRevisionNo != null && body.expectedLiveRevisionNo !== (live?.revisionNo ?? 0))
      ) {
        await json(route, { ...fail('common.error.conflict', 1005), data: { currentLiveRevisionNo: live?.revisionNo ?? 0 } }, 409)
        return
      }
      if (live && live.contentHash === contentHash) {
        await json(route, fail('common.error.conflict', 1005), 409)
        return
      }
      const revisionNo = existing.length === 0 ? 1 : Math.max(...existing.map((item) => item.revisionNo)) + 1
      const next: MockPublishedRevision = {
        revisionNo,
        contentHash,
        note: body.note ?? null,
        publishedAt: new Date().toISOString(),
        publishedBy: 1,
        live: true,
        snapshotSchemaVersion: 1,
        snapshot,
      }
      const updated = existing.map((item) => ({ ...item, live: false }))
      updated.unshift(next)
      revisionsByAgent.set(agentId, updated)
      await json(route, ok(next))
      return
    }
    if (/\/ai\/published-revisions\/\d+\/set-live$/.test(path) && method === 'POST') {
      const parts = path.split('/')
      const agentId = Number(parts[3])
      const revisionNo = Number(parts[6])
      const existing = revisionsByAgent.get(agentId) ?? []
      const row = existing.find((item) => item.revisionNo === revisionNo)
      const setLiveBody = (request.postDataJSON() as { expectedLiveRevisionNo?: number | null } | null) ?? {}
      const currentLiveNo = existing.find((item) => item.live)?.revisionNo ?? 0
      if ((setLiveBody.expectedLiveRevisionNo == null && currentLiveNo !== 0) || (setLiveBody.expectedLiveRevisionNo != null && setLiveBody.expectedLiveRevisionNo !== currentLiveNo)) {
        await json(route, { ...fail('common.error.conflict', 1005), data: { currentLiveRevisionNo: currentLiveNo } }, 409)
        return
      }
      if (!row) {
        await json(route, fail('mock: published revision not found', 1004), 404)
        return
      }
      if (row.live) {
        await json(route, fail('common.error.conflict', 1005), 409)
        return
      }
      // 只切 live 标记；工作副本（promptByAgent 等）与修订列表长度都不动。
      const updated = existing.map((item) => ({ ...item, live: item.revisionNo === revisionNo }))
      revisionsByAgent.set(agentId, updated)
      await json(route, ok(updated.find((item) => item.revisionNo === revisionNo)))
      return
    }
    if (/\/ai\/published-revisions\/\d+\/restore$/.test(path) && method === 'POST') {
      const parts = path.split('/')
      const agentId = Number(parts[3])
      const revisionNo = Number(parts[6])
      const existing = revisionsByAgent.get(agentId) ?? []
      const row = existing.find((item) => item.revisionNo === revisionNo)
      if (!row) {
        await json(route, fail('mock: published revision not found', 1004), 404)
        return
      }
      const restoreBody =
        (request.postDataJSON() as { expectedLiveRevisionNo?: number | null; expectedWorkingCopyHash?: string | null } | null) ?? {}
      const restoreLiveNo = existing.find((item) => item.live)?.revisionNo ?? 0
      if ((restoreBody.expectedLiveRevisionNo == null && restoreLiveNo !== 0) || (restoreBody.expectedLiveRevisionNo != null && restoreBody.expectedLiveRevisionNo !== restoreLiveNo)) {
        await json(route, { ...fail('common.error.conflict', 1005), data: { currentLiveRevisionNo: restoreLiveNo } }, 409)
        return
      }
      const currentHash = mockContentHash(buildWorkingSnapshot(agentId))
      if (restoreBody.expectedWorkingCopyHash && restoreBody.expectedWorkingCopyHash !== currentHash) {
        await json(route, { ...fail('common.error.conflict', 1005), data: { currentWorkingCopyHash: currentHash } }, 409)
        return
      }
      // 只写工作副本；live 标记与修订列表保持不变。
      const { snapshot } = row
      promptByAgent.set(agentId, {
        ...(promptByAgent.get(agentId) ?? emptyPrompt(agentId)),
        agentId,
        systemPrompt: snapshot.systemPrompt,
        temperature: snapshot.temperature,
        promptTemplateId: snapshot.promptTemplateId,
        defaultSkillIds: [...snapshot.defaultSkillIds],
        toolPermissionModes: { ...(snapshot.toolPermissionModes ?? {}) },
      })
      if (chainState.agentId === agentId) {
        chainState = {
          ...chainState,
          keyEntryIds: [...snapshot.chainKeyEntryIds],
          cliEntryIds: [...snapshot.chainCliEntryIds],
        }
      }
      mcpSelection = { mode: snapshot.mcp.mode, serverNames: [...snapshot.mcp.serverNames] }
      memoryMode = snapshot.memoryMode ?? 'ON'
      for (const base of knowledgeBases) {
        if (base.agentId === agentId) continue
        const wanted = snapshot.knowledgeBaseIds.includes(base.id)
        const linked = base.linkedAgentIds.includes(agentId)
        if (wanted && !linked) base.linkedAgentIds.push(agentId)
        if (!wanted && linked) base.linkedAgentIds = base.linkedAgentIds.filter((id) => id !== agentId)
      }
      await json(
        route,
        ok({
          restoredRevisionNo: revisionNo,
          liveRevisionNo: existing.find((item) => item.live)?.revisionNo ?? null,
          workingCopy: buildWorkingSnapshot(agentId),
          skippedKnowledgeBaseIds: [],
        }),
      )
      return
    }
    if (/\/knowledge/.test(path) || /\/documents/.test(path)) {
      await json(route, ok({ records: [], total: 0, pageNum: 1, pageSize: 20 }))
      return
    }
    if (path === '/admin/ai/skills') {
      await json(route, ok(SKILL_CATALOG))
      return
    }
    if (/\/preview\/chat\/stream$/.test(path) && method === 'POST') {
      await route.fulfill({
        status: 200,
        headers: {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
        },
        body: buildCompletePreviewSseBody({ conversationId: 101, text: 'Mock preview reply.' }),
      })
      return
    }
    if (/\/preview\/model/.test(path) && method === 'GET') {
      const mode = url.searchParams.get('mode') === 'CLI' ? 'CLI' : 'KEY'
      const entries = MODEL_ENTRIES.filter((entry) => (entry.mode ?? 'KEY') === mode && entry.enabled)
      const primary = entries[0] ?? MODEL_ENTRY_KEY
      await json(
        route,
        ok({
          available: true,
          mode,
          modelSpec: primary.modelSpec,
          entryId: primary.id,
          entries: entries.map((entry) => ({
            id: entry.id,
            displayName: entry.displayName,
            modelSpec: entry.modelSpec,
            mode: entry.mode,
            enabled: entry.enabled,
          })),
        }),
      )
      return
    }
    if (/\/preview\/skills/.test(path) || /\/skills/.test(path)) {
      await json(route, ok(SKILL_CATALOG.skills.map(({ id, description, version }) => ({ id, description, version }))))
      return
    }
    // 未匹配的 preview 子路径：明确失败，禁止 ok({}) 掩盖。
    if (path.includes('/preview/')) {
      await json(route, fail(`mock: unhandled preview API ${method} ${path}`), 404)
      return
    }
    if (/\/conversations\/\d+\/traces$/.test(path) && method === 'GET') {
      // V4 BE-1c：只含带 trace 的助手消息；agent 42 / 会话 101（预览）给一轮带 I/O 的 AGENT+TOOL 树，
      // 会话 102（Portal，BE-1b）只有结构与时钟；其余为空。
      const agentId = Number(path.split('/')[3])
      const conversationId = Number(/conversations\/(\d+)\/traces$/.exec(path)?.[1])
      if (agentId === 42 && conversationId === 102) {
        await json(
          route,
          ok([
            {
              messageId: 12,
              createdAt: '2026-11-08T12:00:00Z',
              trace: {
                traceId: '019a0000-0000-7000-8000-0000000000f1',
                schemaVersion: 1,
                source: 'PORTAL',
                status: 'completed',
                startedAt: '2026-11-08T11:59:59Z',
                durationMs: 700,
                rootSpanId: 'root-f1',
                spans: [
                  { spanId: 'root-f1', parentSpanId: null, kind: 'AGENT', name: 'Agent execution', status: 'ok', attributes: {}, input: null, output: null },
                  { spanId: 'tool-f1', parentSpanId: 'root-f1', kind: 'TOOL', name: 'search_site_knowledge', status: 'ok', durationMs: 40, attributes: { toolCallId: 'p1', ok: true }, input: null, output: null },
                ],
              },
            },
          ]),
        )
        return
      }
      await json(
        route,
        ok(
          agentId === 42
            ? [
                {
                  messageId: 2,
                  createdAt: '2026-11-09T01:00:01Z',
                  trace: {
                    traceId: '019a0000-0000-7000-8000-0000000000e1',
                    schemaVersion: 1,
                    source: 'ADMIN_PREVIEW',
                    status: 'completed',
                    startedAt: '2026-11-09T01:00:00Z',
                    durationMs: 900,
                    rootSpanId: 'root-e1',
                    spans: [
                      { spanId: 'root-e1', parentSpanId: null, kind: 'AGENT', name: 'Agent execution', status: 'ok', attributes: {}, input: null, output: null },
                      { spanId: 'tool-e1', parentSpanId: 'root-e1', kind: 'TOOL', name: 'kb_search', status: 'ok', attributes: { toolCallId: 'c1', ok: true }, input: '{"query": "hours"}', output: 'Open 9-18' },
                      // Q7：超过保留期的摘录被清除，只留结构与 ioExpired 标记
                      { spanId: 'tool-e2', parentSpanId: 'root-e1', kind: 'TOOL', name: 'fetch_page', status: 'ok', attributes: { toolCallId: 'c2', ok: true, ioExpired: true }, input: null, output: null },
                    ],
                  },
                },
              ]
            : [],
        ),
      )
      return
    }
    if (/\/conversations\/\d+\/messages$/.test(path) && method === 'GET') {
      const agentId = Number(path.split('/')[3])
      await json(
        route,
        ok(
          agentId === 42
            ? [
                {
                  id: 1,
                  role: 'USER',
                  content: 'Hello from preview',
                  createdAt: '2026-11-09T01:00:00Z',
                  agentMeta: null,
                },
                {
                  id: 2,
                  role: 'ASSISTANT',
                  content: 'Mock reply without run meta',
                  createdAt: '2026-11-09T01:00:01Z',
                  agentMeta: null,
                },
              ]
            : [],
        ),
      )
      return
    }
    if (/\/conversations/.test(path) && method === 'GET') {
      const agentId = Number(path.split('/')[3])
      const records =
        agentId === 42
          ? [
              {
                id: 101,
                agentId: 42,
                agentName: 'Demo Agent',
                title: 'Preview debug session',
                source: 'ADMIN_PREVIEW',
                agentUserId: null,
                lastMessageAt: '2026-11-09T01:00:01Z',
                createdAt: '2026-11-09T01:00:00Z',
                lastRunStatus: 'completed',
                lastDurationMs: 1200,
                lastModel: 'gpt-test-cli',
              },
              {
                id: 102,
                agentId: 42,
                agentName: 'Demo Agent',
                title: 'Portal user chat',
                source: 'PORTAL',
                agentUserId: 7,
                lastMessageAt: '2026-11-08T12:00:00Z',
                createdAt: '2026-11-08T11:00:00Z',
                lastRunStatus: 'error',
                lastDurationMs: 700,
                lastModel: 'mock-model',
              },
            ]
          : []
      await json(
        route,
        ok({
          records,
          total: records.length,
          pageNum: Number(url.searchParams.get('pageNum') ?? 1),
          pageSize: Number(url.searchParams.get('pageSize') ?? 20),
        }),
      )
      return
    }
    if (/\/mcp-selection$/.test(path) && method === 'PUT') {
      const body = request.postDataJSON() as { mode?: string; serverNames?: string[] }
      mcpSelection = {
        mode: body.mode ?? mcpSelection.mode,
        serverNames: body.serverNames ?? mcpSelection.serverNames,
      }
      await json(route, ok(mcpSelection))
      return
    }
    if (/\/mcp-selection/.test(path)) {
      await json(route, ok(mcpSelection))
      return
    }
    if (path === '/admin/ai/runtime-config') {
      if (method === 'PUT') {
        const body = request.postDataJSON() as {
          aiEmbeddingModel?: string | null
          aiEmbeddingDimensions?: number | null
        }
        runtimeConfig = {
          ...runtimeConfig,
          aiEmbeddingModel: body.aiEmbeddingModel ?? null,
          aiEmbeddingDimensions: body.aiEmbeddingDimensions ?? null,
          configVersion: runtimeConfig.configVersion + 1,
          version: runtimeConfig.configVersion + 1,
        }
      }
      await json(route, ok(runtimeConfig))
      return
    }
    if (path === '/admin/ai/mcp-config' || /\/mcp-config/.test(path)) {
      if (method === 'PUT') {
        const body = request.postDataJSON() as { servers: Array<Record<string, unknown>> }
        mcpConfig = {
          ...mcpConfig,
          servers: body.servers.map((server) => ({
            ...MCP_CONFIG.servers[0],
            ...server,
            urlConfigured: false,
            urlHint: null,
            headers: [],
            env: [],
          })) as typeof MCP_CONFIG.servers,
          configVersion: mcpConfig.configVersion + 1,
        }
      }
      await json(route, ok(mcpConfig))
      return
    }
    if (/\/mcp-ready/.test(path) || /\/mcp/.test(path)) {
      await json(route, ok({ reachable: true, errorCode: null, probe: null }))
      return
    }
    // DELETE 等可能要求 data 为 null；unwrapVoid 允许。
    if (method === 'DELETE') {
      await json(route, ok(null))
      return
    }
    // 未识别关键 API 明确失败；其余未知路径同样不返回空对象掩盖。
    const status = isCriticalApiPath(path) ? 404 : 501
    await json(
      route,
      fail(`mock: unhandled ${method} ${path}`, isCriticalApiPath(path) ? 40400 : 50100),
      status,
    )
  })
}

/**
 * vite preview 偶发 `Failed to fetch dynamically imported module`；
 * 卡在 React Router 错误页时 reload 一次常可恢复，避免等满 test timeout。
 */
export async function reloadIfChunkLoadError(page: Page) {
  const appError = page.getByRole('heading', { name: 'Unexpected Application Error!' })
  if (!(await appError.isVisible().catch(() => false))) return
  const detail = ((await page.getByRole('heading', { level: 3 }).textContent().catch(() => '')) ?? '').trim()
  if (!/Failed to fetch dynamically imported module/i.test(detail)) return
  await page.reload()
  await page.waitForLoadState('domcontentloaded')
}

export async function loginWithMocks(page: Page, options: MockAuthOptions = {}) {
  await page.addInitScript(() => {
    window.localStorage.setItem('admin-web.locale', 'en-US')
    window.localStorage.setItem('admin_access_token', 'mock-access-token')
  })
  await installAgentConsoleMocks(page, options)
  await page.goto('/agent')
  await page.waitForLoadState('domcontentloaded')
}

/**
 * AI 用量 mock（V5 2.4）：确定性数据，结束日固定 2026-11-09（与对话 mock 同期）；
 * 来源筛选按比例缩放，day 3 / 第 9 日带 tokens 未知调用，明细含上游错误与 null tokens。
 */
export function mockAiUsage(source: string | null, days: number) {
  const scale = source === 'PORTAL' ? 0.55 : source === 'ADMIN_PREVIEW' ? 0.15 : source === 'GATEWAY_V1' ? 0.3 : 1
  const end = Date.UTC(2026, 10, 9)
  const daily = Array.from({ length: days }, (_, i) => {
    const date = new Date(end - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10)
    const wave = 1 + 0.35 * Math.sin(i / 1.7) + (i % 7 === 5 || i % 7 === 6 ? -0.4 : 0)
    const calls = Math.round(180 * wave * scale)
    return {
      date,
      calls,
      promptTokens: Math.round(calls * 1240),
      completionTokens: Math.round(calls * 310),
      unknownTokenCalls: i % 6 === 3 ? Math.max(1, Math.round(4 * scale)) : 0,
    }
  })
  const sum = daily.reduce((a, d) => ({ calls: a.calls + d.calls, p: a.p + d.promptTokens, c: a.c + d.completionTokens }), { calls: 0, p: 0, c: 0 })
  const split = <T extends object>(parts: [T, number][]) =>
    parts.map(([key, share]) => ({ ...key, calls: Math.round(sum.calls * share), promptTokens: Math.round(sum.p * share), completionTokens: Math.round(sum.c * share) }))
  const byAgent = split<{ agentId: number | null }>([[{ agentId: 1 }, 0.52], [{ agentId: 2 }, 0.31], [{ agentId: 3 }, 0.12], [{ agentId: null }, 0.05]])
  const byModel = split<{ entryId: number | null; alias: string | null }>([
    [{ entryId: 11, alias: null }, 0.46],
    [{ entryId: 12, alias: 'gpt-4.1-mini' }, 0.29],
    [{ entryId: 13, alias: 'claude-sonnet' }, 0.2],
    [{ entryId: null, alias: null }, 0.05],
  ])
  const sources = ['PORTAL', 'ADMIN_PREVIEW', 'GATEWAY_V1'] as const
  const recent = sum.calls === 0 ? [] : Array.from({ length: 12 }, (_, i) => {
    const src = source && source !== 'ALL' ? source : sources[i % 3]
    const unknown = i === 4
    return {
      id: 9000 - i,
      createdAt: new Date(end + 20 * 3_600_000 - i * 47 * 60_000).toISOString(),
      source: src,
      agentId: i === 7 ? null : (i % 3) + 1,
      entryId: 11 + (i % 3),
      alias: src === 'GATEWAY_V1' ? 'gpt-4.1-mini' : null,
      mode: i % 4 === 0 ? 'CLI' : 'KEY',
      promptTokens: unknown ? null : 900 + i * 37,
      completionTokens: unknown ? null : 210 + i * 11,
      latencyMs: i === 9 ? null : 820 + i * 63,
      status: i === 6 ? 'UPSTREAM_ERROR' : 'SUCCESS',
      gatewayAccessKeyId: src === 'GATEWAY_V1' ? 3 : null,
    }
  })
  return { daily, byAgent, byModel, recent }
}

/**
 * Harness Lab mock（V5 2.5）：评测 3 份（同模型 2 份可对比 + 1 份 rescore）、三臂实验 1 份、run 1 份（不进页签）。
 * 指标为确定性小数；有一份旧报告缺 citation_precision（null，页面须显示「—」而不是 0）。
 */
export const HARNESS_LAB_REPORTS = {
  truncated: false,
  reports: [
    { name: 'eval-2026-11-09-gpt-4.1-mini.json', kind: 'eval', generatedAt: '2026-11-09T08:00:00Z', model: 'gpt-4.1-mini', headline: { passed: 0.82, refusal_correct: 0.9, retrieval_hit: 0.88, citation_precision: 0.74, keyword_coverage: 0.79, count: 50 } },
    { name: 'eval-2026-11-02-gpt-4.1-mini.json', kind: 'eval', generatedAt: '2026-11-02T08:00:00Z', model: 'gpt-4.1-mini', headline: { passed: 0.76, refusal_correct: 0.86, retrieval_hit: 0.84, citation_precision: null, keyword_coverage: 0.75, count: 50 } },
    { name: 'eval-2026-11-05-claude-sonnet.json', kind: 'eval', generatedAt: '2026-11-05T08:00:00Z', model: 'claude-sonnet', headline: { passed: 0.86, refusal_correct: 0.94, retrieval_hit: 0.9, citation_precision: 0.81, keyword_coverage: 0.83, count: 50 } },
    { name: 'rescore-2026-11-06.json', kind: 'rescore', generatedAt: '2026-11-06T09:30:00Z', model: 'gpt-4.1-mini', headline: { refusal_correct: 0.92, count: 12 } },
    { name: 'experiment-2026-11-07-harness.json', kind: 'experiment', generatedAt: '2026-11-07T12:00:00Z', model: 'gpt-4.1-mini', headline: { arms: { baseline: 0.74, library: 0.8, proposer: 0.83 } } },
    { name: 'run-2026-11-08.json', kind: 'run', generatedAt: '2026-11-08T10:00:00Z', model: null, headline: {} },
  ],
}

export function harnessLabReportDetail(name: string): unknown {
  const item = HARNESS_LAB_REPORTS.reports.find((report) => report.name === name)
  if (!item) return null
  if (item.kind === 'experiment') {
    const arm = (key: string, rate: number, desc: string) => ({
      arm: key,
      description: desc,
      metrics: { pass_rate: rate, retrieval_hit: rate + 0.06, citation_precision: rate - 0.05, keyword_coverage: rate - 0.02 },
      library_entries: key === 'baseline' ? 0 : 14,
      proposer_calls: key === 'proposer' ? 9 : 0,
    })
    return {
      experiment: 'harness-2026-11-07',
      k: 3,
      task_sets: { optimization: ['opt-01', 'opt-02'], validation: ['val-01', 'val-02', 'val-03'] },
      arms: { baseline: arm('baseline', 0.74, '无经验库'), library: arm('library', 0.8, '经验库'), proposer: arm('proposer', 0.83, '经验库 + 提议器') },
      comparison: {
        baseline_arm: 'baseline',
        pass_rate_delta_vs_baseline: { library: 0.06, proposer: 0.09 },
        flips_vs_baseline: { library: { passToFail: ['val-02'], failToPass: ['val-01', 'val-03'] }, proposer: { passToFail: [], failToPass: ['val-01', 'val-03', 'opt-02'] } },
      },
    }
  }
  if (item.kind === 'rescore') {
    return { generatedBy: 'rescore_baseline', sourceGeneratedAt: '2026-11-02T08:00:00Z', model: item.model }
  }
  const h = item.headline as Record<string, number | null>
  return {
    model: item.model,
    generatedAt: item.generatedAt,
    passRule: 'keyword_coverage>=0.6 && citation_precision>=0.5',
    summary: { overall: { count: 50, passed: h.passed, retrieval_hit: h.retrieval_hit, citation_precision: h.citation_precision, keyword_coverage: h.keyword_coverage, refusal_correct: h.refusal_correct } },
    cases: Array.from({ length: 6 }, (_, i) => ({
      id: 'case-' + String(i + 1).padStart(2, '0'),
      category: i % 2 ? 'refusal' : 'answer',
      scores: { passed: i !== 3, retrieval_hit: i === 3 ? 0 : 1, citation_precision: 0.8, keyword_coverage: 0.75, refusal_correct: true },
      durationMs: 1200 + i * 140,
    })),
    meanLatencyMs: 1480,
  }
}
