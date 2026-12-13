# admin-web CURRENT_STATE

```yaml
artifact_type: SPEC
status: CURRENT
last_verified: 2026-12-10
source_of_truth: apps/admin-web/src
```

## 总览

管理后台 React 应用，产品壳为 **Agent Console**（侧栏标 AC）。主纵向域走 **REAL API**。默认落地与登录后进 `/agent`（旧 `/dashboard` 绝对重定向到此）。侧栏分组（Flyway V76）：**智能体**（仅列表）／**平台**（模型 API、知识空间、Prompt 模板、MCP、Skills、运行设置）／**观测**（AI 用量、实验与评测）／**系统**（用户／角色／菜单）。`/agent` 为 Agent 列表首页（**现行视觉权威** `design/v3/reference.html` + `DESIGN_SYSTEM.md` V3；`UI_STYLE_AGENT.md`／`design-preview.html` 为历史）：产品名统一 **Agent**；壳层侧栏 **220**/折叠 **64**、顶栏 **52**、工作面 margin **8**＋radius **9**、内容 padding **24**；紫主色仅主按钮/焦点，导航选中中性灰；列表工具栏左筛选+重置／右刷新+列+新建；默认列：名称/Code·类型身份单元、状态、模型链、能力配置、操作（其余列可显隐）；筛选仅服务端 status/type 并明示作用域。侧栏图标统一 16px；折叠钮在侧栏品牌区；列表页顶栏不重复主标题。**Agent 工作区 = Agent Studio 三栏全屏壳**（`agentWorkspaceLayout.tsx`，设计稿 `design/v4/`）：进入 `/agent/:id/**` 时 `AdminLayout` 隐藏全局侧栏与顶栏；顶栏 44 含品牌（<sm 只留图标）、面包屑、Draft 状态（读未保存守卫：未保存/已保存）、Playground 开关、**Publish**（`admin:agent:update` 可点；dirty 时禁用并提示先 Save；成功 toast + 刷新 Versions；同 live hash **409** 诚实「无变更」）与最右的**账户菜单**（`layouts/components/header.tsx` 的 `UserMenu`，与全局 Header 同一组件：头像菜单含当前用户、外观设置〔外观抽屉，语言也在其中〕、退出登录；dirty 时退出走「未保存」确认——`useUnsavedChangesGuard` 对跳转登录页一律放行，故由 `UserMenu` 自行把关：`unsavedDirty` 不传时订阅 `hooks/unsavedDirtyStore`（全局 Header 即此路径，非 Studio 页面有已登记的草稿时同样走「未保存」确认），Studio 显式传入 `hasUnsaved`，两者同一真相源）；左栏 220 为 Workspace 入口（按权限）+ Agent 列表（密度贴 v4 prototype `.rail`，选中中性底+字重，非全局侧栏克隆）；中栏为 Agent 身份信息带 + Tabs `Build / Runs / Versions / Settings`（Outlet `key={agentId}` 隔离状态）；右栏 Playground（约 340，常驻挂载，窄屏为覆盖层）复用对话预览，顶部 `Chat | 本轮执行` 切换；本轮终态后 Chat 有「查看本轮执行」跳到 Inspector/RunTrace 摘要（工具列表轻量缩进 + 未来态说明；调试参数默认收起），**不是**完整 Trace。Runs 可「打开试跑」关联右栏本轮摘要，并诚实标明历史完整 Trace 未接入。Build 为默认页：Model（模型链摘要；「管理模型链」→ 中栏同屏 `?cap=models`，复用 `AgentConfigModelsPage`）、Instructions（`AgentAiPromptPanel` `variant=studio`：编辑器为主，Temperature/模板等收入可折叠「高级」；保存竞态/writeSeq 未改）、Capabilities（Tools / Knowledge 在中栏同屏面板编辑，URL `?cap=tools|knowledge|models`，复用既有 config 页组件且同屏 cap 面板为 studio 轻量壳——无重复大页标题/描述，外层返回条承载标题；深链 `config/*` 仍完整壳；顶栏 Tabs 停在 Build、Playground 不卸载；行右侧 trail 为真实计数——Skills/MCP 与已关联知识空间，共享既有 queryKey；`?cap=` 切换时 Instructions 面板隐藏不卸载以免静默丢草稿，pathname 级未保存守卫不变；Memory 为禁用的未来态占位）。**Runs = 会话记录（conversations），不是 Trace**（中栏为 run-card 密度会话列表：`#id` + 来源徽章 + 时间 / title，非完整 Trace）；**Versions** = 当前工作态一行（Draft/Working copy + 实体 `version`）+ `GET .../published-revisions` 真列表（`r{n}` + Published/live）；已发布行「恢复」（`admin:agent:update`；dirty 禁用并提示先处理未保存；`POST .../published-revisions/{n}/restore` 只改写工作副本、**不切 live**，成功 toast + 失效 `sites.ai` 子树与 agent 详情）；非 live 的已发布行另有「设为线上」（`admin:agent:update`；先弹 `FormDialog` 确认，说明立即影响 Portal 用户/工作副本不变/当前 live 可再切回；`POST .../published-revisions/{n}/set-live` 只切 live 指针，**dirty 不禁用**；成功 toast「已切换到 r{n}」+ 失效 `sites.ai.publishedRevisions` 与 `sites.detail`；409 提示「已经是线上」、404 提示「修订不存在」）；每条已发布行可行内「查看」（一次展开一条，无更新权限也可看）：展开才请求 `getPublishedRevision`，显示快照摘要，并按字段（Prompt 行级 / Temperature / 模板 / 技能 / 两条链 / MCP / 知识库）看「对比 live」「对比上一条」或「对比工作副本」的差异（刀 15：`GET .../ai/working-copy-snapshot`，`aiApi.getWorkingCopySnapshot`，key `sites.ai.workingCopySnapshot`，不设长缓存、Versions 挂载必重取，Publish/设为线上/Restore/MCP 选择保存后失效；方向为该修订（base）→ 工作副本（target），取不到时该选项禁用并提示）；Versions 顶部工作副本行显示「与 live 一致 / 相对 r{n} 有未发布改动 / 尚未发布」，可「查看改动」展开 live → 工作副本的差异（无 live 时只给摘要并写明没有可对比的 live），Publish 按钮在 `unpublishedChanges=false` 时不禁用、仅加 title 提示；不做任意两条修订互比；diff 纯函数在同目录 `AgentStudioVersionDiff.ts`；「设为线上」「恢复」确认框在已看过差异时附一行变化摘要；无假 v11、无「恢复并 Publish」。旧 URL 兼容：`overview/ai/debug/preview` → Build，`config/*` 仍可用（中栏 config 壳 + Playground 常驻），`agentOverviewPage` 已不再挂路由。config 壳为「回 Build」+ 紧凑横滑分段（弱化旧 190 子导航主导感；给书签与旧深链），分段仍为 `模型链 / Prompt / 知识空间 / Tools`。Studio 布局为 v4 结构；**颜色：仅亮色**下 Studio（`/agent/:id/**`）走 v4 token 皮肤（`theme.css` 作用域类 `studio-skin-v4`，由 `agentWorkspaceLayout.tsx` 挂在 Studio 根；顶栏账户菜单的退出确认/外观抽屉 portal 到 body，经 `UserMenu` 的 `skinClassName` 在 portal 容器上补挂同一类）：主色为墨色（`24 24 27`），**主色预设在 Studio 亮色内不生效**（外观抽屉在 Studio 内于「主色」下显示说明；全局 Header 不显示），中性灰选中/边框/焦点环；状态色、info、图表色沿用 V3。**暗色整体仍是 V3**（作用域选择器 `:root:not(.dark)`，暗色下该类不产生覆盖），预设在 Studio 暗色内照常生效；非 Studio 页面不变。`sonner` Toaster 与 `DataTableRowActions` 行菜单不处理，仍是 V3 皮肤。Studio 亮色内 input/textarea 的 `::placeholder` 统一取 `--muted-foreground`（Playground composer 由 3.40 升到 7.73；暗色与非 Studio 不变；CodeMirror `.cm-placeholder` 固定 #888、未处理）。**字体、圆角档、字号档仍以 V3 为准**（未引入 IBM Plex）；视觉 SoT 未切换（取值与对比度见 `DESIGN_SYSTEM.md`「Studio 亮色皮肤（v4 token）」）。Gate2/P0 截图闸已按 Studio（无全局侧栏假定；Playground Chat|本轮执行）对齐，**不**把 Gate3 V3 换皮当产品 SoT。配置页经 `ResourcePickerDrawer` 选择模型／Skills／知识空间／MCP（确认≠保存；保存走各自 Agent API）。配置区有未保存离开保护（入口为 `createBrowserRouter`＋`RouterProvider` 的 `useBlocker`：Tabs／子导航／侧栏／Agent 切换／浏览器后退前进均拦，另有刷新 `beforeunload`）；Agent 面板按 `key={agentId}` 切换即整体重挂载，调试预览的 skills／todos／mode／定位／trace 不跨 Agent 泄漏，旧流迟到事件被丢弃；抽屉按打开会话冻结选择，不因后台刷新 remount；知识空间批量关联如实反馈部分成功并刷新。调试页以聊天为主、Inspector 默认宽屏展开（约 320，可收起/拖宽；窄屏抽屉）；试聊定位默认关闭，仅显式开启才请求；请求模型与实际作答模型分开展示。运行记录复用 Conversations API，区分 ADMIN_PREVIEW／用户会话，无 agentMeta 时标明非完整 Trace。Runs 详情每轮 ASSISTANT 的 `AiRunMetaSummary` 在 `agentMeta.bundle` 存在时多一行配置归属（刀 12）：`LIVE` →「r{n} · 线上」、`WORKING_COPY` →「工作副本」（zh/en/ja）；旧消息无 bundle 则不渲染、不回填；仅落库回读，Playground 实时 DONE 不带 bundle 故不显示。模型链分 CLI/KEY 有序名单，首位为主用，不把平台 `defaultEntry` 当 Agent 主用；停用入口不可新增、既有失效入口保留告警。Prompt 为 Agent 自有副本（CodeMirror Markdown + 查找；模板套用是拷贝）；默认 Skills 仅允许目录 ID。知识空间关联与文档管理分离，解绑不删平台空间。MCP 保留 INHERIT/OFF/CUSTOM。模型 API 管理页（`/ai/model-entries`）按 **品牌 → 通道 → 模型** 组织，URL `?tab=channels|chains|proxy`（缺省 channels；旧 `?mode=` 规范化掉）；通道分区选中项在 `?channel=`（`<id>`／`type:<TYPE>`／`unassigned`）。左侧通道树（约 245）按 OpenAI／Anthropic／Google／Meta 分组，右侧为 OAuth 账号表＋只读派生模型表，或 API 通道凭据摘要＋可编辑模型表；「未归属」节点可编辑／删除人工 Key 行，或挂到已有 API 通道（派生行仍只读）；写操作 UI 与契约均要求 `admin:ai-model:update`；链模板成员显示「通道 · 模型」；代理分区展示可达性、force-model-prefix 与客户端 Key。Settings 聚合 Basic＋嵌入只读 Access（平台入口参考，无 defaultEntry 写；旧 `/access` redirect 可见；Access 外层不再套厚卡）并保留 Theme／Contents／Files 与启停/删除。平台列表页（Prompt 模板／Skills／MCP／用量／知识空间／模型 API）页头与空态密度与 Agent 列表对齐。旧路径绝对重定向到 V2 等价页（`/proxy-services`→`?tab=proxy`，`/chain-presets`→`?tab=chains`）。Agent Console **V3 Gate1/2 试点（列表／Prompt／Debug／模型 API）已落地**；**Gate 2.1** 已接 `test:prompt-workspace`＋`test:e2e:gate2-shots` 入 admin-web-ci（artifact `admin-web-gate2-v3-shots`），并闭环 Prompt/Debug 可靠性。视觉意图以 `design/v3/reference.html` 为准；实现漂移先修实现，禁止自动反向改规范。

**Studio 结构与密度（刀 19，细节见 `design/v4/IMPLEMENTATION.md` §29）**：标题信息带（`agentWorkspaceLayout`）= 名称 · 状态 · live 版本 chip（`studio-live-chip`，取自工作副本快照，取不到不渲染）· 草稿态（`role="status"`，原在顶栏，现并入带内）；code / 更新时间 ≥sm 靠右。Playground 头的「新预览」改为图标按钮（`aria-label`/`title` 仍是原文案），用量行与「查看本轮」同排。Runs 卡片压到约 54px；每条助手回复的元信息里归属（`r{n} · live` / `Working copy`，`run-meta-bundle`）与用量同一行、在其之前。<sm 下这三处的触控目标 ≥44px。无 API / 类型 / i18n key 变化。

## 域 × 数据源

| 域 | 数据源 | 说明 |
|----|--------|------|
| Auth | REAL | `authApi`；同标签页换账号时由 `SessionBridge` 在身份终止边界 `cancelQueries`＋`clear` React Query 缓存，避免闪现/写回旧账号数据（FE-02）；Agent/平台 Query Key scope 见 [`STATE_AND_QUERY.md`](./STATE_AND_QUERY.md) |
| RBAC / Users / Roles / Menus读 | REAL | `rbacApi`；进页鉴权矩阵见 [`ROUTING.md`](./ROUTING.md)（FE-10：业务页 ACTION；占位页有意仅登录） |
| Site Core | FORCE REAL | `siteApi` |
| Site runtime-status | 由 REAL API 推导 | 非独立端点；访问量 / 当日 AI 会话为 `null`；AI 配置看 prompt profile 是否已落库 |
| Appearance | FORCE REAL | `heroLayout` |
| Media | FORCE REAL | |
| Content | FORCE REAL | |
| AI 工作台与全局 Prompt / 知识库 / 会话 | FORCE REAL | 工作台概览、对话预览、Prompt、知识空间页（`/ai/knowledge-bases`：左目录右详情，`?base=`／`?panel=docs|links|embedding`；上传成功后索引后台进行，列表先见 PENDING；新建空间为居中弹窗）、对话、运行状态走 `aiApi`（由 `aiPlatformApi` / `aiKnowledgeApi` / `aiAgentRuntimeApi` 聚合，URL 不变）。跨页知识库 Panel 在 `components/ai/`（平台详情可 `lockedBaseId`）。对话预览按 CLI / API key 选择接入，请求带上浏览器 IANA 时区和用户授予的定位坐标，并可在该模式的生效链里指定下一轮入口；不指定则用该模式的默认入口，只调用这一条；不勾选 skill 则本轮不注入。「正在使用 X / 无可用入口」文案、默认模式初始化与 DONE 回传模型的比对基准，均来自 `GET .../ai/preview/model` 回填（`mode` 缺省拿服务端默认判定，切换 CLI/KEY 带 `mode` 重查），与后端 `previewStream` 同一判定路径；本页不再本地拉全平台入口列表算这条规则。对话预览（调试）以聊天区为主，模式/入口／Skills／本轮执行／MCP／Todo／定位开关收入可收起 Inspector（桌面右侧停靠、窄屏抽屉）；助手回复的引用以正文 `[n]` 角标＋可展开来源卡呈现（引用数据来自 DONE 事件的 citations，Issue #178）。概览读运行状态里的 Harness（平台文件、技能、运行上限、MCP）、Prompt、知识库和会话消息上的用量；会话列表按条展示模型、条数、最近一轮上下文和累计输入输出 token。新的一轮会把请求的模型 spec 记在助手消息上，更早的消息没有这条记录时列表用当前模型名。`pages/ai/settingsPage` 是模型入口，同页有运行配置卡和 MCP 服务器卡；工作台运行状态页可改本智能体的 MCP 选择（继承／关闭／子集），深检按该选择过滤。AI 子页页头不再展示共享备注文案。 |
| 占位页 | 无后端 | 域名页已从工作台拿掉，`/domain` 回到基础信息。`ParamsConfigPage`、`AnalyticsPage`、`SystemSettingsPage`、`DeveloperPage` 仍是 `EmptyModulePage` |
| 运营全局 Contents/Files | REAL | `api/operation/*` 客户端跨站聚合（每站按 total 翻页；任一子站失败则 `OperationAggregationError` fail-all，不展示部分结果） |
| AI 用量 | FORCE REAL | `/ai/usage`：加载中／失败与真实 0 可区分；刷新失败保留上次成功并提示 |
| Dashboard | 已退役入口 | `/dashboard` → `/agent`；原「数据概要」页不再作为默认首页（组件可留仓，路由不渲染） |
| RBAC 前端门控 | REAL | `hasPermission`／`useHasPermission` 与后端 `AdminPermissionChecker` 一致：`super_admin` 短路为真；普通角色仍按 permissions 列表 |

## 实验与评测页（Issue #276，Harness 只读分析工作台）

- 路由 `/ai/harness-lab`（菜单：工具组「实验与评测」，V74 种子；进页鉴权沿 `admin:ai-model:read`，不新增权限码）。页面 `pages/ai/harnessLabPage.tsx`＋详情 `harnessLabDetail.tsx`。
- 页头显式「只读」徽章＋只读说明；客户端可按名称/模型筛选，评测页签内可再按 eval／rescore 细分。页签两枚：**评测报告**（kind=eval＋rescore）与**三臂实验**（kind=experiment）。清单 API 仍会返回 run/other 条目，页面过滤不展示（优化运行／经验库／发布备份未接 UI）。
- 数据源：`GET /api/admin/ai/harness-lab/reports`（清单摘要）与 `/reports/{name}`（全量 JSON 透传），Java 只做代理，Python 内部端点只读枚举 agent-services 本地 `evals/reports` 目录。详情在页内面板展开（不开新路由）：评测呈总体指标、分类通过率（`summary.byCategory`，缺则不渲染）、#274 身份指纹（缺字段跳过）、判定条件、逐题结果矩阵（PASS/FAIL/BLOCKED/UNSCORED＋类别筛选）、基线翻转与用量/延迟（仅真实字段）；实验呈 Baseline/Candidate 臂对照（comparison 段拼表）；rescore 呈原判/现判分列对照。证据/版本/Diff 仅当报告实有字段时展示。
- **只读边界**：不触发运行、不做在线 apply/rollback、无编辑/删除、无生产采纳入口。数据边界：页面只能看到 agent-services 本地磁盘现存的报告文件——临时 work-dir 的运行产物已随临时目录销毁，不会出现（空态文案如实说明）。缺字段诚实降级，不伪造 Candidate／阶段／指标／经验数据。

## Mock

- `src/mocks/**` 与 `src/api/ai/aiApi.ts`、`src/config/apiMode.ts` 已删除。
- `VITE_USE_MOCK` 无消费者。

## 开发规范

命名、路由、样式、列表基建：[`开发规范.md`](./开发规范.md)（SPEC，CURRENT）。

## 测试与已关闭跟踪项（指针）

- 前端命令矩阵：[`../testing/FRONTEND_TEST_MATRIX.md`](../testing/FRONTEND_TEST_MATRIX.md)；本应用 runbook：[`TESTING.md`](./TESTING.md)。
- Browser E2E [#2](https://github.com/hqjiayou/my-website/issues/2)、AI LIVE [#5](https://github.com/hqjiayou/my-website/issues/5) 均已关闭；开放工作以 [`../overview/ROADMAP.md`](../overview/ROADMAP.md) / GitHub Issues 为准，不在此维护第二套 TODO。
