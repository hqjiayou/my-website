/** 对齐 Admin AI Prompt / KB / Conversation / Preview DTO（FORCE REAL）。 */

/** proxy-services 进程状态。不含管理密钥与客户端 key。 */
export interface ProxyServicesStatus {
  name: string
  baseUrl: string
  reachable: boolean
  managementConfigured: boolean
  accounts: ProxyServicesAccount[]
  /** 代理进程里正在生效的按账号 pacing。拿不到时为 null。某一项为 0 表示该闸关闭。 */
  accountPacing: ProxyServicesAccountPacing | null
  /** 代理 routing.force-model-prefix。读不到时为 null。 */
  forceModelPrefix: boolean | null
}

export interface ProxyServicesAccountPacing {
  minIntervalMs: number
  minIntervalJitterMs: number
  maxInFlight: number
  quotaUsedPercent: number
  /** 只为间隔闸等待的上限。0 表示不等，撞间隔立刻不合格。 */
  maxWaitMs: number
}

export interface ProxyServicesAccount {
  name: string
  provider: string
  disabled: boolean
  unavailable: boolean
  /** 上游账号邮箱。没有时为 null。 */
  email: string | null
  /** 这次进程启动后的成功次数。 */
  success: number
  /** 这次进程启动后的失败次数。 */
  failed: number
  /** 上游观察到的额度已用百分比。没有观察时为 null。 */
  usedPercent: number | null
  /** 模型名 → 已用百分比。没有观察的模型不出现。 */
  modelUsedPercent: Record<string, number>
}

/** CLIProxyAPI access.api-keys。调用代理的客户端 key，不是上游模型密钥。 */
export interface ProxyServicesApiKeys {
  apiKeys: string[]
}

export interface ProxyServicesApiKeyCreated {
  apiKey: string
}

export type ProxyLoginProvider = 'codex' | 'claude' | 'antigravity' | 'meta'

export interface ProxyServicesLogin {
  provider: ProxyLoginProvider
  url: string
  state: string
}

export interface ProxyServicesLoginStatus {
  status: 'wait' | 'ok' | 'error'
  error: string
}

export interface ProxyServicesUsage {
  apiBaseUrl: string
  callable: boolean
  accounts: ProxyServicesPublishedAccount[]
}

export interface ProxyServicesPublishedAccount {
  name: string
  provider: string
  disabled: boolean
  unavailable: boolean
  modelIds: string[]
}

/** 平台模型入口。接口不返回 apiKey 正文。 */
export interface AiModelEntry {
  id: number
  displayName: string
  modelSpec: string
  apiKeyConfigured: boolean
  apiKeyHint: string
  baseUrl: string | null
  /** 来源标注：平台化前所属 agent id（Issue #210 UoW-6）；平台原生入口为 null。原 agentId 作用域已退役。 */
  sourceAgentId: number | null
  embeddingSpec: string | null
  enabled: boolean
  defaultEntry: boolean
  version: number
  updatedAt: string | null
  /** 双模式归属：KEY 直连 / CLI 代理池。旧数据后端缺省 KEY。 */
  mode: string
  /** 网关路由别名；null 表示未设置。服务端校验 `^[a-z0-9][a-z0-9_-]{1,63}$`（会转小写）。 */
  alias: string | null
  /** 派生行标记（Issue #214 UoW-2）：derivedSource 非空＝由来源自动派生，管理面只读。 */
  derived: boolean
  /** 派生来源：'PROXY'＝CLI 代理派生；人工登记为 null。 */
  derivedSource: string | null
  /** 所属通道；null 为尚未归属通道的存量行。 */
  channelId: number | null
}

/**
 * CLI 派生条目同步报告（#214 UoW-2 / #248）。status: OK / PROXY_UNAVAILABLE / SNAPSHOT_UNAVAILABLE /
 * NO_CLIENT_KEY / PREFIX_FAILED。
 */
export interface AiCliEntrySyncReport {
  status: string
  proxyReady: boolean
  created: number
  /** 存量无通道 CLI 行按模型 id 原地归到通道（id 不变）。 */
  claimed: number
  reactivated: number
  deactivated: number
  unchanged: number
  skippedNoClientKey: number
  prefixAssigned: number
  /** 路由前缀没写成功的账号数；该通道请求会找不到这些账号。 */
  prefixFailed: number
  /** 代理 force-model-prefix；读不到时为 null。 */
  prefixEnforced: boolean | null
}

/** 新建条目只写在 API_KEY 通道下：key、地址、模式都取自通道；仅更新无通道存量条目时可省略 channelId。 */
export interface AiModelEntryWriteInput {
  channelId?: number
  displayName: string
  modelSpec: string
  embeddingSpec?: string | null
  enabled: boolean
  defaultEntry: boolean
  version?: number | null
  alias?: string | null
}

export type AiModelBrand = 'openai' | 'anthropic' | 'google' | 'meta'

export type AiModelChannelAuthType = 'OAUTH' | 'API_KEY'

/** 已接入的通道类型（预留类型后端不返回）。cpaProvider / cpaPrefix 只有 OAUTH 类有值。 */
export interface AiModelChannelType {
  type: string
  brand: AiModelBrand
  authType: AiModelChannelAuthType
  entryMode: 'CLI' | 'KEY'
  /** 例如 'openai:' / 'anthropic:' / 'google:' / 'azure:'。 */
  protocolPrefix: string
  /** 代理账号的 provider（codex / claude / antigravity / meta）。 */
  cpaProvider: string | null
  /** 写进该通道账号的路由前缀（codex-oauth / claude-oauth / antigravity / muse-oauth）。 */
  cpaPrefix: string | null
}

/** 通道行，不含 apiKey 正文。OAUTH 通道由 CLI 同步建立，key 是代理客户端 key。 */
export interface AiModelChannel {
  id: number
  channelType: string
  brand: AiModelBrand
  authType: AiModelChannelAuthType
  displayName: string
  apiKeyConfigured: boolean
  apiKeyHint: string
  baseUrl: string | null
  entryCount: number
  enabledEntryCount: number
  version: number
  updatedAt: string | null
}

export interface AiModelChannelCatalog {
  types: AiModelChannelType[]
  channels: AiModelChannel[]
  /** 尚未归属通道的存量条目数。 */
  unassignedEntryCount: number
}

/** 只用于 API_KEY 类通道。更新时 apiKey 留空即保留原值，channelType 须与原值一致。 */
export interface AiModelChannelWriteInput {
  channelType: string
  displayName: string
  apiKey?: string
  baseUrl?: string | null
  version?: number | null
}

/**
 * 嵌入类登记行（Issue #126 UoW-1/UoW-3）：登记只存入口引用，embeddingSpec 与
 * className（规范化类键）由服务端读时从被引用入口解析；入口已删时三者为 null，
 * 页面须如实呈现异常态并允许移除。字段与后端 AdminEmbeddingClassDto 逐项对齐。
 */
export interface AiEmbeddingClass {
  id: number
  baseId: number | null
  entryId: number
  entryDisplayName: string | null
  embeddingSpec: string | null
  className: string | null
  enabled: boolean
  sortOrder: number
}

/** 整表保存的单项：数组序即类优先级；enabled 缺省后端视为 true，前端总是显式传。 */
export interface AiEmbeddingClassSaveItem {
  entryId: number
  enabled: boolean
}

export type AiRuntimeConfigPushStatus = 'APPLIED' | 'BLOCKED' | 'FAILED'

/**
 * agent-services 运行配置视图（Issue #146）：DSN 只回脱敏形、Gemini key 只回
 * configured＋末 4 位 hint，任何情况下不含明文。字段与后端 AdminAiRuntimeConfigDto 逐项对齐。
 */
export interface AiRuntimeConfig {
  retrievalDatabaseUrlConfigured: boolean
  retrievalDatabaseUrlMasked: string | null
  aiEmbeddingModel: string | null
  aiEmbeddingDimensions: number | null
  geminiApiKeyConfigured: boolean
  geminiApiKeyHint: string | null
  configVersion: number
  lastPushStatus: AiRuntimeConfigPushStatus | null
  lastPushMessage: string | null
  lastPushedAt: string | null
  version: number | null
  updatedAt: string | null
}

/** 保存运行配置：密钥字段缺省/留空＝保留原值；aiEmbeddingModel 空＝清空、aiEmbeddingDimensions 为 null＝清空。 */
export interface AiRuntimeConfigUpdateInput {
  retrievalDatabaseUrl?: string | null
  aiEmbeddingModel?: string | null
  aiEmbeddingDimensions?: number | null
  geminiApiKey?: string | null
}

/** MCP 条目里密钥型键值对的回显形（Issue #192）：只回 configured＋末 4 位 hint，永不回明文。 */
export interface AiMcpSecretKv {
  key: string
  configured: boolean
  valueHint: string | null
}

/**
 * MCP 服务器条目视图（Issue #192）：url 只回 configured＋hint（可能内嵌凭证，按密钥处理）；
 * args 不是密钥、原样回。字段与后端 McpServerEntryDto 逐项对齐。
 */
export interface AiMcpServerEntry {
  name: string
  transport: string | null
  urlConfigured: boolean
  urlHint: string | null
  enabled: boolean
  toolPrefix: string | null
  initTimeoutSeconds: number | null
  command: string | null
  args: string[]
  cwd: string | null
  headers: AiMcpSecretKv[]
  env: AiMcpSecretKv[]
}

/** MCP 全局注册表视图：条目列表＋与运行配置同口径的版本/推送状态（共用同一行与推送管线）。 */
export interface AiMcpConfig {
  servers: AiMcpServerEntry[]
  configVersion: number
  lastPushStatus: AiRuntimeConfigPushStatus | null
  lastPushMessage: string | null
  lastPushedAt: string | null
  version: number | null
  updatedAt: string | null
}

/** 密钥型键值对的提交形：value 留空＝保留原值；clear=true＝删除该键（优先于 value）。 */
export interface AiMcpSecretKvInput {
  key: string
  value?: string | null
  clear?: boolean
}

/**
 * MCP 条目提交形：非密钥字段整体替换（null＝清掉）；url 留空＝保留原值；
 * headers/env 为 null＝保留既有整表，非 null＝列表即最终键集合。
 */
export interface AiMcpServerEntryInput {
  name: string
  transport: string | null
  url?: string | null
  enabled?: boolean | null
  toolPrefix?: string | null
  initTimeoutSeconds?: number | null
  command?: string | null
  args?: string[] | null
  cwd?: string | null
  headers?: AiMcpSecretKvInput[] | null
  env?: AiMcpSecretKvInput[] | null
}

/** MCP per-agent 选择三态：INHERIT＝用全局启用集、OFF＝明确不用、CUSTOM＝名字子集（与全局启用集取交集）。 */
export type AiMcpSelectionMode = 'INHERIT' | 'OFF' | 'CUSTOM'

export interface AiMcpSelection {
  mode: AiMcpSelectionMode
  serverNames: string[]
}

/**
 * 对话链模板（Issue #210 UoW-7 引入，#214 UoW-3 降级为模板库）：平台级命名链
 * 快照，entryIds 有序＝成员与顺序。模板不被 agent 引用：载入到 agent 时按模式
 * 拷贝其成员进 agent 自有链，之后改模板不影响 agent。用途 v1 只有 CHAT。
 */
export interface AiChainPreset {
  id: number
  name: string
  purpose: string
  entryIds: number[]
  version: number
  createdAt: string
  updatedAt: string
}

export interface AiChainPresetWriteInput {
  name: string
  entryIds: number[]
  version?: number
}

/**
 * agent 自有对话链（Issue #214 UoW-3）：按模式各一份有序 entry id 名单；
 * 空数组＝该模式未配链（对话诚实 BLOCKED）。
 */
export interface AiAgentChain {
  agentId: number
  keyEntryIds: number[]
  cliEntryIds: number[]
}

/** 对话链模式：Key＝API Key 入口链 / CLI＝CLI 代理入口链。 */
export type AiChainMode = 'KEY' | 'CLI'

/**
 * Prompt 模板（Issue #214 UoW-4）：命名提示词资产＝名称＋systemPrompt＋temperature，
 * 不带 skill 集。agent 套用即拷贝为本地副本、之后互不联动；删除为软删，
 * 已套用 agent 的本地副本不受影响。
 */
export interface AiPromptTemplate {
  id: number
  name: string
  systemPrompt: string | null
  temperature: number | null
  version: number
  updatedAt: string
}

/** Skills 货架条目（Issue #214 UoW-6）：agent-services 文件定义的元数据，只读。 */
export interface AiSkillCatalogItem {
  id: string
  description: string | null
  version: string | null
  license: string | null
  compatibility: string | null
  metadata: Record<string, string>
  allowedTools: string[]
}

/** 平台技能目录快照：目录全量＋B 层自选开关的进程实际状态（只展示、不可改）。 */
export interface AiSkillCatalog {
  skills: AiSkillCatalogItem[]
  skillsSelfSelectEnabled: boolean
}

/**
 * 「实验与评测」页（Issue #276）：agent-services 本地 evals/reports 的只读清单。
 * kind 由 Python 侧分类（文件名优先＋内容嗅探兜底，设计稿 R4）；v1 页面只呈
 * 现 eval/rescore/experiment 三类，run/other 照常返回但不进页签。
 */
export type AiHarnessLabReportKind = 'eval' | 'run' | 'experiment' | 'rescore' | 'other'

/** 列表 headline：eval 为六指标（数值或 null），experiment 为各臂通过率，其余为空对象。 */
export interface AiHarnessLabHeadline {
  passed?: number | null
  refusal_correct?: number | null
  retrieval_hit?: number | null
  citation_precision?: number | null
  keyword_coverage?: number | null
  count?: number | null
  arms?: Record<string, number | null>
  [key: string]: unknown
}

export interface AiHarnessLabReportItem {
  name: string
  kind: AiHarnessLabReportKind
  generatedAt: string
  model: string | null
  headline: AiHarnessLabHeadline
  /** 數據集指紋（Python report_store 真值生產者）：缺失時兩份報告不可比，不得以差值報退化。 */
  datasetFingerprint?: string | null
  /** 評測規則版本（passRule 哈希）：同上。 */
  ruleVersion?: string | null
}

export interface AiHarnessLabReportList {
  reports: AiHarnessLabReportItem[]
  truncated: boolean
}

/** 逐题用量（run_answer_eval USAGE_KEYS，与顶层 usage 同形状）。 */
export interface AiEvalUsage {
  requests?: number
  toolCalls?: number
  inputTokens?: number
  outputTokens?: number
  [key: string]: unknown
}

export interface AiEvalCaseScores {
  passed?: boolean | null
  retrieval_hit?: number | null
  citation_precision?: number | null
  keyword_coverage?: number | null
  refusal_correct?: boolean | null
  [key: string]: unknown
}

export interface AiEvalCase {
  id: string
  category?: string
  scores?: AiEvalCaseScores
  durationMs?: number | null
  usage?: AiEvalUsage
  /** provider 受阻（#204）：无可判回答，指标全 null。 */
  blocked?: boolean
  /** 单题运行失败未判分（#187）：不记 0 分。 */
  unscored?: boolean
  unscoredReason?: string
  [key: string]: unknown
}

export interface AiEvalMetricBlock {
  count?: number
  passed?: number | null
  retrieval_hit?: number | null
  citation_precision?: number | null
  keyword_coverage?: number | null
  refusal_correct?: number | null
  [key: string]: unknown
}

/** 报告配置指纹（build_fingerprint）：#274 身份字段缺失的旧报告一律容错呈「—」。 */
export interface AiEvalFingerprint {
  model?: string
  passRule?: string
  casesFile?: { path?: string | null; count?: number }
  casesContentSha256?: string | null
  corpus?: { documents?: number; sha256?: string }
  harnessDir?: string
  harnessContentSha256?: string | null
  skillsSelfSelect?: boolean
  [key: string]: unknown
}

export interface AiEvalBaselineDiff {
  baselineModel?: string | null
  baselineGeneratedAt?: string | null
  flips?: { passToFail?: string[]; failToPass?: string[] }
  fingerprintWarnings?: string[]
  [key: string]: unknown
}

/** 发布判定器裁决（eval_pipeline 盖章在 eval_binding.judge，非指纹内）。 */
export interface AiEvalBinding {
  judge?: {
    passed?: boolean
    conditions?: Array<{ name?: string; status?: string; detail?: string }>
    [key: string]: unknown
  }
  acceptance?: boolean
  [key: string]: unknown
}

/** 评测报告详情（GET 报告全量 JSON 透传，设计稿 R3；只声明页面实际读的字段）。 */
export interface AiEvalReportDetail {
  model?: string
  generatedAt?: string
  passRule?: string
  paceSeconds?: number
  fingerprint?: AiEvalFingerprint
  summary?: {
    overall?: AiEvalMetricBlock
    /** 分类通过率（scoring.aggregate byCategory）；旧报告可能缺省。 */
    byCategory?: Record<string, AiEvalMetricBlock>
    [key: string]: unknown
  }
  cases?: AiEvalCase[]
  baselineDiff?: AiEvalBaselineDiff
  eval_binding?: AiEvalBinding
  usage?: AiEvalUsage
  usagePartial?: boolean
  meanLatencyMs?: number
  latencyPartial?: boolean
  [key: string]: unknown
}

/** rescore 留痕详情（rescore_baseline 产出：只重判不可答题的拒答口径）。 */
export interface AiRescoreReportDetail {
  generatedBy?: string
  sourceGeneratedAt?: string | null
  model?: string | null
  passRule?: string
  cueCount?: number
  summary?: {
    unanswerable_count?: number
    original_refusal_correct_rate?: number | null
    current_refusal_correct_rate?: number | null
    flipped_ids?: string[]
    [key: string]: unknown
  }
  cases?: Array<{
    id: string
    original_refusal_correct?: boolean | null
    original_passed?: boolean | null
    current_refusal_correct?: boolean | null
    current_passed?: boolean | null
    matched_cues?: string[]
    has_citations?: boolean
    [key: string]: unknown
  }>
  [key: string]: unknown
}

export interface AiExperimentArm {
  arm?: string
  description?: string
  metrics?: {
    pass_rate?: number | null
    retrieval_hit?: number | null
    citation_precision?: number | null
    keyword_coverage?: number | null
    [key: string]: unknown
  }
  library_entries?: number
  optimization_usage?: AiEvalUsage
  proposer_calls?: number
  budget?: {
    max_rollouts?: number | null
    used_rollouts?: number
    max_proposer_calls?: number | null
    used_proposer_calls?: number
    deadline_seconds?: number | null
    remaining_seconds?: number | null
    expired?: boolean
    [key: string]: unknown
  }
  budget_exhausted_reason?: string | null
  [key: string]: unknown
}

/** 三臂实验汇总详情（experiment.py summary()：臂摘要在 arms，对照在 comparison）。 */
export interface AiExperimentSummaryDetail {
  experiment?: string
  k?: number
  task_sets?: { optimization?: string[]; validation?: string[] }
  arms?: Record<string, AiExperimentArm>
  comparison?: {
    baseline_arm?: string | null
    flips_vs_baseline?: Record<string, { passToFail?: string[]; failToPass?: string[] }>
    key_case_pass_to_fail_vs_baseline?: Record<string, string[]>
    pass_rate_delta_vs_baseline?: Record<string, number | null>
    [key: string]: unknown
  }
  [key: string]: unknown
}

/** 报告详情透传的联合类型：页面按清单条目的 kind 分派渲染。 */
export type AiHarnessLabReportDetail =
  | AiEvalReportDetail
  | AiRescoreReportDetail
  | AiExperimentSummaryDetail

export interface AiPromptTemplateCreateInput {
  name: string
  systemPrompt?: string | null
  temperature?: number | null
}

export interface AiPromptTemplateUpdateInput {
  name: string
  systemPrompt?: string | null
  temperature?: number | null
  version: number
}

/**
 * agent 的 Prompt 配置（Issue #214 UoW-4）：本地副本（systemPrompt/temperature，
 * 解析真相源）＋来源模板留痕（id＋名，名解析不到时为 null）＋自有默认 skill 集。
 */
export interface AiAgentPromptConfig {
  agentId: number
  systemPrompt: string | null
  temperature: number | null
  promptTemplateId: number | null
  promptTemplateName: string | null
  defaultSkillIds: string[]
  toolPermissionModes?: Record<string, string>
}

export interface AiAgentPromptConfigUpdateInput {
  systemPrompt?: string | null
  temperature?: number | null
  defaultSkillIds?: string[]
  toolPermissionModes?: Record<string, string>
}

/** Publish 请求体：仅可选 note；不收配置包（防用 Publish 当 Save）。 */
export interface AiAgentPublishInput {
  note?: string | null
  /**
   * 可选前置条件：调用方所基于的 live 修订号（从未发布＝0）。与服务端当前 live 不一致 → 409，
   * 响应 `data.currentLiveRevisionNo` 给出当前值。缺省＝不校验。
   */
  expectedLiveRevisionNo?: number | null
}

/**
 * Restore body：可选前置条件。`expectedWorkingCopyHash`＝调用方看到的工作副本 `contentHash`；
 * 与当前不一致（别处已保存改动）→ 409，响应 `data.currentWorkingCopyHash` 给出当前值。
 */
export interface AiAgentRestoreInput {
  expectedLiveRevisionNo?: number | null
  expectedWorkingCopyHash?: string | null
}

/** Set-live body：可选前置条件，语义同 {@link AiAgentPublishInput.expectedLiveRevisionNo}。 */
export interface AiAgentSetLiveInput {
  expectedLiveRevisionNo?: number | null
}

/** 已发布修订列表项（不含大正文）。 */
export interface AiAgentPublishedRevisionListItem {
  revisionNo: number
  contentHash: string
  note: string | null
  publishedAt: string
  publishedBy: number | null
  live: boolean
}

/** Studio Runtime Bundle 闭集快照（与后端 AdminAgentRuntimeSnapshotDto 对齐）。 */
export interface AiAgentRuntimeSnapshot {
  systemPrompt: string | null
  temperature: number | null
  promptTemplateId: number | null
  defaultSkillIds: string[]
  chainKeyEntryIds: number[]
  chainCliEntryIds: number[]
  mcp: { mode: string; serverNames: string[] }
  knowledgeBaseIds: number[]
  /** V4 BE-2c：记忆策略；旧后端 / 旧快照可能缺省，按 ON 处理。 */
  memoryMode?: AiAgentMemoryMode
  /** #296：工具三态（只含非 RUN 条目）；旧后端 / 旧快照可能缺省，按空表（全 RUN）处理。 */
  toolPermissionModes?: Record<string, string>
}

/** V4 BE-2a：Agent 记忆策略。 */
export type AiAgentMemoryMode = 'OFF' | 'READ_ONLY' | 'ON'

export interface AiAgentMemoryPolicy {
  memoryMode: AiAgentMemoryMode
}

/** V4 BE-2b：记忆治理摘要——只有计数与时间，不含正文与用户标识（Q8 默认）。 */
export interface AiAgentMemorySummary {
  memoryMode: AiAgentMemoryMode
  memoryCount: number
  userCount: number
  lastCreatedAt: string | null
}

/** 已发布修订详情（只读完整 snapshot）。 */
export interface AiAgentPublishedRevisionDetail extends AiAgentPublishedRevisionListItem {
  snapshotSchemaVersion: number
  snapshot: AiAgentRuntimeSnapshot
}

/** Restore 结果：写回后的工作副本（闭集同 snapshot）；live 不变；快照里已不存在的空间在 skipped 中。 */
export interface AiAgentRestoreResult {
  restoredRevisionNo: number
  liveRevisionNo: number | null
  workingCopy: AiAgentRuntimeSnapshot
  skippedKnowledgeBaseIds: number[]
}

/**
 * 工作副本运行时快照（只读，与后端 AdminAgentWorkingCopySnapshotDto 对齐）。
 * `unpublishedChanges` 与 Publish 的 409 同口径：有 live 时看 hash 是否不同，从未发布过恒为 true。
 */
export interface AiAgentWorkingCopySnapshot {
  contentHash: string
  liveContentHash: string | null
  liveRevisionNo: number | null
  unpublishedChanges: boolean
  snapshot: AiAgentRuntimeSnapshot
}

/** set-live 结果：复用修订详情 DTO（`live` 已为 true）；不新增响应形状。 */
export type AiAgentSetLiveResult = AiAgentPublishedRevisionDetail

/** 经验条目状态（与后端 agent_experience_lesson.status 状态机一致，Issue #184）。 */
export type AiExperienceLessonStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'DISABLED'

/**
 * 经验审核列表行（Issue #184 UoW-3）：lesson 只带服务端摘要，全文走详情。
 * 来源只回表里实存的 sourceAgentId；提炼信号不落条目表，列表不展示信号类型。
 */
export interface AiExperienceLessonListItem {
  id: number
  title: string
  lessonSummary: string | null
  sourceAgentId: number | null
  status: AiExperienceLessonStatus
  lessonNo: number | null
  createdAt: string
  reviewedAt: string | null
}

/** 经验条目详情：结构化四字段全文＋来源三 id（手动新建时三 id 皆 null）。 */
export interface AiExperienceLesson {
  id: number
  title: string
  symptom: string | null
  lesson: string
  evidence: string | null
  sourceAgentId: number | null
  sourceConversationId: number | null
  sourceMessageId: number | null
  status: AiExperienceLessonStatus
  lessonNo: number | null
  createdAt: string
  updatedAt: string | null
  reviewedAt: string | null
}

/** 手动新建候选：title/lesson 必填，来源三 id 由后端固定留空。 */
export interface AiExperienceLessonCreateInput {
  title: string
  symptom?: string | null
  lesson: string
  evidence?: string | null
}

/** 批准修订：字段缺省＝不改、沿用候选原文；批准存改写后的版本。 */
export interface AiExperienceLessonApproveInput {
  title?: string | null
  symptom?: string | null
  lesson?: string | null
  evidence?: string | null
}

/** 一批提炼的汇总（与后端 AdminAiExperienceExtractionResultDto 逐项对齐）。 */
export interface AiExperienceExtractionResult {
  windowDays: number
  scannedTurns: number
  extractionCalls: number
  producedCandidates: number
  failedTurns: number
}

/** AI 用量来源（与后端 AgentUsageService 的 SOURCE_* 常量一致）。 */
export type AiUsageSource = 'PORTAL' | 'ADMIN_PREVIEW' | 'GATEWAY_V1'

export type AiUsageStatus = 'SUCCESS' | 'UPSTREAM_ERROR'

/**
 * AI 用量聚合报告（Issue #140 UoW-2），字段与后端 AdminAiUsageDtos 逐项对齐：
 * daily 按 UTC 日升序、byAgent/byModel 按调用数降序、recent 按时间倒序（条数受 limit 夹取）。
 */
export interface AiUsageReport {
  daily: AiUsageDaily[]
  byAgent: AiUsageByAgent[]
  byModel: AiUsageByModel[]
  recent: AiUsageRecent[]
}

/** 按 UTC 日聚合；unknownTokenCalls 是 tokens 记 NULL 的调用数（未知不并入 0 静默吞掉）。 */
export interface AiUsageDaily {
  date: string
  calls: number
  promptTokens: number
  completionTokens: number
  unknownTokenCalls: number
}

export interface AiUsageByAgent {
  agentId: number | null
  calls: number
  promptTokens: number
  completionTokens: number
}

/** 按入口聚合；alias 只有 GATEWAY_V1 行有值。 */
export interface AiUsageByModel {
  entryId: number | null
  alias: string | null
  calls: number
  promptTokens: number
  completionTokens: number
}

export interface AiUsageRecent {
  id: number
  createdAt: string
  source: AiUsageSource
  agentId: number | null
  entryId: number | null
  alias: string | null
  mode: string | null
  /** 上游未回 usage 时为 null（未知），不得按 0 呈现。 */
  promptTokens: number | null
  completionTokens: number | null
  latencyMs: number | null
  status: AiUsageStatus
  gatewayAccessKeyId: number | null
}

/** 网关访问 Key。列表/详情不含明文与哈希。 */
export interface GatewayAccessKey {
  id: number
  name: string
  keyHint: string
  expiresAt: string | null
  revokedAt: string | null
  createdAt: string
  version: number
}

export interface GatewayAccessKeyIssueInput {
  name: string
  expiresAt?: string | null
}

/** 明文 apiKey 仅在签发响应中出现一次，不落入任何持久化状态。 */
export interface GatewayAccessKeyIssueResponse extends GatewayAccessKey {
  apiKey: string
}

export const AI_KB_STATUS = {
  ACTIVE: 'ACTIVE',
  DISABLED: 'DISABLED',
} as const

export type AiKnowledgeStatus = (typeof AI_KB_STATUS)[keyof typeof AI_KB_STATUS]

export const AI_KB_STATUS_VALUES = Object.values(AI_KB_STATUS)

export interface AiKnowledgeListItem {
  id: number
  agentId: number
  baseId: number | null
  owned: boolean
  title: string
  status: AiKnowledgeStatus
  indexStatus: string
  indexError: string | null
  indexedAt: string | null
  /** 最近一次成功索引时所用的 embedding spec；为 null 表示未索引过或用了进程默认嵌入模型。 */
  indexEmbeddingSpec: string | null
  /** 已索引但所用 embedding 模型与当前 selection 不一致（存量索引已过期，需重索引/重嵌修复）。 */
  indexStale: boolean
  sourceFormat: string | null
  originalFilename: string | null
  fileSizeBytes: number | null
  hasOriginal: boolean
  version: number
  createdAt: string
  updatedAt: string
  /** 未求值公式格数量。大于 0 时正文里这些格子是空的。 */
  unevaluatedFormulaCount?: number
}

export interface AiKnowledgeAgentStat {
  agentId: number
  agentName: string | null
  totalDocuments: number
  indexedDocuments: number
  failedDocuments: number
  originalBytes: number
}

export interface AiKnowledgeFailure {
  documentId: number
  agentId: number
  agentName: string | null
  title: string
  indexError: string | null
  updatedAt: string | null
}

export interface AiKnowledgeOverview {
  totalDocuments: number
  indexedDocuments: number
  failedDocuments: number
  pendingDocuments: number
  /** 已索引文档中，所用 embedding 模型与当前 selection 不一致的数量。 */
  staleDocuments: number
  originalBytes: number
  sites: AiKnowledgeAgentStat[]
  recentFailures: AiKnowledgeFailure[]
}

export interface AiKnowledgeDetail extends AiKnowledgeListItem {
  content: string
}

export interface AiKnowledgeArchiveFailure {
  fileName: string
  reason: string
}

export interface AiKnowledgeArchiveResult {
  createdCount: number
  documents: AiKnowledgeDetail[]
  failures: AiKnowledgeArchiveFailure[]
}

export interface AiKnowledgeListQuery {
  pageNum?: number
  pageSize?: number
  status?: AiKnowledgeStatus | ''
  baseId?: number
}

export interface CreateAiKnowledgeInput {
  title: string
  content: string
  baseId?: number | null
}

export interface AiKnowledgeBase {
  id: number
  agentId: number
  ownerAgentName: string | null
  name: string
  isDefault: boolean
  owned: boolean
  documentCount: number
  linkedAgentIds: number[]
  createdAt: string | null
  updatedAt: string | null
}

export interface UpdateAiKnowledgeInput {
  title: string
  content: string
  status: AiKnowledgeStatus
  version: number
}

export interface AiKnowledgeReembedFailure {
  agentId: number
  sourceId: string
  error: string
}

export interface AiKnowledgeReembedResult {
  sites: number
  documents: number
  dimensions: number | null
  recreatedSchema: boolean
  failed: AiKnowledgeReembedFailure[]
  status: 'SUCCESS' | 'PARTIAL'
}

export interface AiKnowledgeReembedConflict {
  agentId: number
  dimensions: number
}

/** PORTAL＝站点用户正式对话；ADMIN_PREVIEW＝后台试聊落库。 */
export type AiConversationSource = 'PORTAL' | 'ADMIN_PREVIEW'

export interface AiConversationListItem {
  id: number
  agentId: number
  /** G4-B：所屬 Agent 名（後端補欄；舊 mock/響應缺失時 undefined，顯示未知不合成）。 */
  agentName?: string | null
  /** 最近一輪 ASSISTANT 的 trace.status / durationMs / 實際模型；無落庫元數據為 null。 */
  lastRunStatus?: string | null
  lastDurationMs?: number | null
  lastModel?: string | null
  /** 预览会话为 null。 */
  agentUserId: number | null
  source: AiConversationSource
  title: string | null
  lastMessageAt: string | null
  createdAt: string
}

export interface AiConversationListQuery {
  pageNum?: number
  pageSize?: number
  /** 分面（#295）：PORTAL | ADMIN_PREVIEW */
  source?: string
  userId?: number
  startTime?: string
  endTime?: string
}

/**
 * Agent 单轮用量。字段仅在执行层/Provider 真实回报时出现；
 * 前端不得把缺失填成 0（未知 ≠ 0）。
 */
export interface AiRunUsage {
  requests?: number
  toolCalls?: number
  inputTokens?: number
  outputTokens?: number
}

/** 工具轨迹只有名称与成败，不含参数/返回内容。 */
export interface AiToolCallTrace {
  name: string
  ok: boolean
}

export interface AiCitationLocation {
  page?: number | null
  sheet?: string | null
  rowStart?: number | null
  rowEnd?: number | null
}

export interface AiCitation {
  sourceId: string
  chunkIndex: number
  score: number
  title?: string | null
  location?: AiCitationLocation | null
  cite?: number | null
}

/**
 * 单轮 Trace：schemaVersion=1（AGENT 根 + 真实 TOOL）或 2（另含真实计时的 MODEL，V4 FE-3b）。
 * 与 `docs/contracts/AGENT_TRACE_CONTRACT.md` / Python `schemas/trace.py` 对齐。
 * 读侧不得合成 PREPARE / MODEL；v1 里出现 MODEL 视为坏数据丢弃；无 spans 不画树。
 */
export type AiAgentSpanKind = 'AGENT' | 'TOOL' | 'MODEL'
export type AiAgentTraceSchemaVersion = 1 | 2
export type AiAgentSpanStatus = 'running' | 'ok' | 'error'
export type AiAgentTraceStatus = 'running' | 'completed' | 'error' | 'cancelled' | 'interrupted'
export type AiAgentTraceSource = 'ADMIN_PREVIEW' | 'PORTAL'

export interface AiAgentSpan {
  spanId: string
  parentSpanId: string | null
  kind: AiAgentSpanKind
  name: string
  status: AiAgentSpanStatus
  startedAt?: string | null
  endedAt?: string | null
  durationMs?: number | null
  attributes?: Record<string, unknown>
  /**
   * 无摘录为 null。ADMIN_PREVIEW 的 TOOL 节点可为脱敏 + 截断后的文本（V4 BE-1d）；
   * 截断见 attributes.ioTruncated，知识检索省略输出见 attributes.outputOmitted，超预算丢弃见 attributes.ioDropped。
   */
  input?: unknown
  output?: unknown
}

export interface AiAgentTrace {
  traceId: string
  schemaVersion: AiAgentTraceSchemaVersion
  source: AiAgentTraceSource
  status: AiAgentTraceStatus
  startedAt: string
  endedAt?: string | null
  durationMs?: number | null
  rootSpanId: string
  spans: AiAgentSpan[]
  conversationId?: string | null
  assistantMessageId?: string | null
}

export interface AiRunMeta {
  usage: AiRunUsage
  tools: AiToolCallTrace[]
  skillsApplied: string[]
  /** 本轮实际作答的模型名（执行层回报）。旧消息没有；旧消息的该字段曾是请求值。 */
  model?: string | null
  /** 本轮请求的主用入口 spec；与 model 不同即发生过备援切换。旧消息没有。 */
  requestedModel?: string | null
  /** 本轮模式（CLI / KEY）。旧消息没有。 */
  mode?: string | null
  /** 本轮引用。旧消息没有。后台只展示，不打开阅读器。 */
  citations?: AiCitation[] | null
  /** DONE.trace 落库回读；旧消息无则 null/缺省，读侧不合成树。 */
  trace?: AiAgentTrace | null
  /** 本轮配置归属：Portal 读 live 修订、Preview 读工作副本。旧消息无则 null/缺省（未记录，不回填）。 */
  bundle?: AiRunBundle | null
}

export type AiRunBundleSource = 'LIVE' | 'WORKING_COPY'

export interface AiRunBundle {
  source: AiRunBundleSource
  /** 仅 LIVE。 */
  revisionNo?: number | null
  /** 仅 LIVE；工作副本不记 hash。 */
  contentHash?: string | null
}

export interface AiMessage {
  id: number
  role: 'USER' | 'ASSISTANT'
  content: string
  createdAt: string
  /** 仅 ASSISTANT；历史消息或无数据时为 null / 缺省。 */
  agentMeta?: AiRunMeta | null
}

/** 跨轮 Trace 一项（V4 BE-1c）：只含带 trace 的助手消息，按消息 id 升序。trace 为原始载荷，前端须经 toAgentTrace 校验。 */
export interface AiTurnTrace {
  messageId: number
  createdAt: string
  trace: unknown
}

export interface AiPreviewHistoryMessage {
  role: 'USER' | 'ASSISTANT'
  content: string
}

export const AI_PREVIEW_TODO_STATUS = {
  PENDING: 'PENDING',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const

export type AiPreviewTodoStatus = (typeof AI_PREVIEW_TODO_STATUS)[keyof typeof AI_PREVIEW_TODO_STATUS]

/** agent Todo 快照条目；预览不落库，由前端持有并在下一轮回传。 */
export interface AiPreviewTodoItem {
  id: string
  title: string
  status: AiPreviewTodoStatus
}

/** agent-services 技能目录条目（只元数据）。 */
export interface AiPreviewSkill {
  id: string
  description: string | null
  version: string | null
}

/** 生效的单轮运行预算；null = 不限（或 agent-services 未回报）。 */
export interface AiRuntimeLimits {
  maxRequests: number | null
  maxToolCalls: number | null
  maxTotalTokens: number | null
  toolTimeoutSeconds: number | null
  historyMaxChars: number | null
}

/** 三个平台 harness 文件是否在。旧版 agent-services 未回报时可能缺省。 */
export interface AiRuntimeHarness {
  background: boolean
  guardrails: boolean
  toolGuidance: boolean
}

export interface AiRuntimeStatus {
  provider: string | null
  providerStatus: string | null
  fallbackProviders: string[]
  mcpStatus: string | null
  mcpServers: Array<{ name: string; enabled: boolean }>
  limits: AiRuntimeLimits
  retrievalStatus: string | null
  retrievalBlockedReason: string | null
  harness?: AiRuntimeHarness | null
}

/** reachable=false 时 status 为 null，errorCode 说明原因。 */
export interface AiRuntime {
  reachable: boolean
  errorCode: string | null
  status: AiRuntimeStatus | null
}

/** MCP 深检。reachable=false 表示 agent-services 不可达；probe.ok=false 表示某个 MCP 不通。 */
export interface AiMcpReadyServer {
  name: string
  ok: boolean
  toolCount: number | null
  error: string | null
}

export interface AiMcpReadyProbe {
  ok: boolean
  mcpStatus: string | null
  servers: AiMcpReadyServer[]
  errorCode: string | null
  message: string | null
}

export interface AiMcpReady {
  reachable: boolean
  errorCode: string | null
  probe: AiMcpReadyProbe | null
}

/**
 * 对话预览回填：与 previewStream 走同一个 previewMode + selectionChain 判定路径。
 * mode 缺省时服务端按默认判定选出模式；modelSpec 为该模式链首 spec，无链为 null；
 * available 即链是否非空（含默认入口 key 解密失败导致整链为空的场景）。
 */
export interface AiPreviewModelEntry {
  id: number
  displayName: string
  modelSpec: string
}

export interface AiPreviewModelBackfill {
  mode: 'CLI' | 'KEY'
  modelSpec: string | null
  available: boolean
  entries?: AiPreviewModelEntry[]
}

export interface AiPreviewChatInput {
  message: string
  history?: AiPreviewHistoryMessage[]
  /** 含空数组：明确不注入 skill。缺省字段才会走服务端默认 skill。 */
  skills?: string[]
  todos?: AiPreviewTodoItem[]
  mode?: 'CLI' | 'KEY'
  /** 这一轮点名的入口。不传则用该模式链首。 */
  modelEntryId?: number
  /** 续写已有预览会话；空则 DONE 成功后新建，SSE CONVERSATION 回传 id。 */
  conversationId?: number
  /** 浏览器 IANA 时区。缺省时执行层回退 UTC。只用于钟点。 */
  timezone?: string
  /** 浏览器或手机定位权限授予后的纬度。须与经度一起传。 */
  latitude?: number
  /** 浏览器或手机定位权限授予后的经度。 */
  longitude?: number
  /** 定位精度，单位米。 */
  accuracyMeters?: number
}

/** 知识搜索工具的安全摘要：查询词与命中数（片段正文不进预览事件）。 */
export interface AiSearchSummary {
  query: string
  hitCount: number
}

/** 预览 SSE 中与 Agent 行为相关的事件（文本增量由 assistant-ui 消息承载）。 */
export type AiPreviewAgentEvent =
  | { type: 'start'; skillsApplied: string[]; skillsMissing: string[] }
  | { type: 'thinking'; delta: string }
  | { type: 'toolStart'; toolCallId: string; toolName: string }
  | { type: 'toolResult'; toolCallId: string; toolName: string; ok: boolean; summary?: AiSearchSummary }
  | {
      type: 'done'
      todos: AiPreviewTodoItem[]
      usage: AiRunUsage | null
      model: string | null
      /** 本轮引用（DONE 才有）：正文 [cN] 标记按 cite 对应，呈现层据此挂角标。 */
      citations: AiCitation[]
      /** DONE.trace：有真实 spans 才画树；缺省/坏数据为 null。 */
      trace: AiAgentTrace | null
    }
  /** message：Java 推流前失败时为本地化文案；推流中为 agent-services 原始诊断（仅后台可见） */
  | { type: 'error'; errorCode: string; message?: string }
  /** DONE 成功落库后回传；用于续写同一预览会话。 */
  | { type: 'conversation'; conversationId: number }

/**
 * 回复内卡片信封（Issue #179）：VISUALIZATION 事件 data 原文，与 agent-services
 * visualization.card_envelope 对齐——{ kind, payload, title? }（空 title 不写出，
 * 天气卡恒无 title）。adapter 校验＋清洗后才进消息流，字段口径以 Python
 * build_weather_card / build_chart_card 的写出为准：数值缺失即字段不写出，
 * 故可选字段一律 optional；time/date 是 payload 时区下的本地时刻字符串，
 * 呈现层原样用、不做二次时区换算。
 */
export interface AiWeatherCurrent {
  /** 本地时刻 ISO 字符串（如 2026-11-03T17:00）。 */
  time: string
  temperatureC?: number
  apparentTemperatureC?: number
  humidityPercent?: number
  windSpeedKmh?: number
  precipitationMm?: number
  weatherCode?: number
  /** Python 按 WMO 码表给的天气状况文本（英文），呈现层原样显示、不另译。 */
  weatherText?: string
}

export interface AiWeatherHourlyPoint {
  time: string
  temperatureC: number
  precipitationProbabilityPercent?: number
  weatherCode?: number
}

export interface AiWeatherDailyPoint {
  /** 本地日期字符串（YYYY-MM-DD）。 */
  date: string
  temperatureMaxC: number
  temperatureMinC: number
  precipitationProbabilityMaxPercent?: number
  weatherCode?: number
  weatherText?: string
}

export interface AiWeatherCardPayload {
  latitude?: number
  longitude?: number
  timezone?: string
  current: AiWeatherCurrent
  hourly: AiWeatherHourlyPoint[]
  daily: AiWeatherDailyPoint[]
}

export type AiChartType = 'line' | 'bar' | 'area' | 'pie'

export interface AiChartPoint {
  label: string
  value: number
}

export interface AiChartSeries {
  name: string
  points: AiChartPoint[]
}

/** chart payload 不含 title（在信封层）；上限系列 ≤4、每系列点 ≤50 由执行层校验保证。 */
export interface AiChartCardPayload {
  type: AiChartType
  series: AiChartSeries[]
}

export type AiVisualizationEnvelope =
  | { kind: 'weather'; title?: string; payload: AiWeatherCardPayload }
  | { kind: 'chart'; title?: string; payload: AiChartCardPayload }
