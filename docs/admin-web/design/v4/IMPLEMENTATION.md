# Agent Studio v4 — 实施切片笔记

**地位**：过审方向后的实施规划；**不是**现行视觉 SoT。  
代码侧 SoT 仍是 [`../v3/reference.html`](../v3/reference.html)，直至用户明确把权威切到 v4。  
本文件可勾选验收。**第一刀（垂直壳）已实施**；收口见 §8。

关联：[`README.md`](./README.md) · [`prototype.html`](./prototype.html)

---

## 1. 原型「第一刀」区域指认

打开 `prototype.html`，第一刀对齐下列**实线**区域（虚线「未来态」块本刀只保留诚实占位文案，不接假数据）：

| 原型区域 | DOM / 视觉 | 第一刀目标 |
|----------|------------|------------|
| 顶栏品牌 + 面包屑 | `.top` · `.brand` · `.crumb` | 进入某 Agent 后可读为 **Agent Studio**，面包屑落到当前 Agent |
| Draft · Publish 心智 | `#draftPill` · `Publish` | Draft＝未保存守卫；Publish 已接 `published-revisions`（dirty 禁用；409 诚实无变更；Rollback 见 §22「设为线上」） |
| 左栏 Agent 切换 | `.rail` · `.agent-list` | **可简化**：Agent 列表切换够用；Workspace 资源导航（Models/Tools/…）可收成链到既有平台页或暂藏 |
| 中栏标题 + Tabs | `.center-head` · `.tabs` | Tabs 改为 **Build \| Runs \| Versions \| Settings**（取代 Overview/Config/Debug 主导） |
| Build：Model / Instructions / Capabilities | `#pane-build` | 同屏构建面：接现有模型摘要 + Prompt 编辑 + 能力入口行 |
| 右栏 Playground | `#playground` · Chat | **同屏试跑**：嵌入现有 Preview 聊天；不离开 Build |
| Playground Trace 段 | `[data-play=trace]` | 有 `DONE.trace.spans` 时画轻量 AGENT+TOOL 树；无 spans 仍用 Inspector/`RunTrace` 摘要 + 诚实说明；不得称跨轮完整 Trace |
| Runs / Versions 面板 | `#pane-runs` · `#pane-versions` | Runs → 现有 Conversations 列表（标明非 Trace）；Versions → 未来态说明 |
| 完整 Langfuse 树 | `.trace-layout` + `.future` | **本刀不做** |

排斥自检（做出来算失败）：Agent CRUD 主导、多独立配置表单堆、单独聊天测试页、日志表冒充 Trace、只有「保存」无 Draft/Publish 心智、围绕后台菜单而不是当前 Agent。

---

## 2. 现状 → Studio 差距摘要（只读结论）

| 维度 | 现行 `apps/admin-web` | v4 目标 |
|------|----------------------|---------|
| 产品心智 | Agent Console（AC）管理后台 + 工作区 Tabs | Agent Development Environment / Studio |
| 壳 | 全局侧栏 + 工作面内身份带；`agentWorkspaceLayout` | 左资源/Agent · 中 Build · 右 Playground |
| 构建 | Config 子导航：Models / Prompt / Knowledge / Tools **分页** | 中栏统一 Build 一屏 |
| 试跑 | **独立** `/agent/:id/agent/debug`（Preview + Inspector） | 右栏同屏，不离开 Build |
| Runs | Conversations 列表明示为「运行记录」 | Runs 卡 +（未来）Trace；现状须诚实 |
| 版本 | 仅实体 `version` 乐观锁 / Prompt 草稿竞态 | Draft · 版本列表 · Publish（契约未就绪） |
| 概览 | `agentOverviewPage` 卡片摘要跳转 | Studio 不以 Overview CRUD 为入口 |

**可复用资产（第一刀应引用，不重写）：**

- Prompt：`agentAiPromptPanel.tsx` + `promptDraftSave.ts`（保存竞态 / writeSeq）
- Preview SSE：`agentAiPreviewChat.tsx` · `agentAiPreviewAdapter.ts` · `agentAiPreviewSse.ts` · `agentAiPreviewRunGuards.ts`
- 本轮执行字段：`agentAiDebugInspector.tsx` 的 `RunTrace` / Inspector（作 Trace 降级源）
- 模型链：`AgentAiChainPresetSection`（Build Model 区摘要或抽屉，勿复制业务）
- 能力：`AgentAiRuntimePanel`（Tools/Skills/MCP）、知识订阅页、`AgentAiConversationsPanel`
- 未保存守卫：`useUnsavedChangesGuard` / `useUnsavedDirtyKey`
- 路由常量：`ROUTES.apps.agent*`；权限码不新造
- e2e/mock：现有 preview SSE / prompt reliability 夹具（reliability 已在本地 commit，**勿混进本切片 diff 语义**）

**必须新 API（本刀不做，标依赖）：**

- ~~Agent 配置 **Rollback**~~：Publish / 版本列表见 §18，Restore 见 §20，设为线上（Rollback）已于刀 13 落地，见 §22
- 执行观测 **完整 Trace 树**（跨 turn span / I/O）

**暂不碰：**

- `.github/workflows`、Java / Python / Flyway、契约扩 Trace
- Gate3 按 V3 token 四试点换皮
- 平台列表页（知识空间 / Prompt 模板 / MCP 全局）大改
- 大爆炸重写 Prompt / SSE / Inspector 内核

---

## 3. 建议第一刀：垂直壳（进入 Agent 后的三栏 Studio）

### 3.1 行为目标（一句话）

用户从 Agent 列表进入某个 Agent 后，**3 秒内像 Studio 不是后台**：中间改 Instructions/看 Model/能力入口，**右侧同屏试跑**，不必点到独立「调试」页。

### 3.2 推荐边界

1. **路由**：在现有 `/agent/:agentId/agent/*` 工作区上，把 `AgentWorkspaceLayout` 演进为 Studio 三栏壳（或同路径替换布局），保留旧子路径 **redirect**（`config/prompt` → Build；`debug`/`preview` → 同屏 Playground 展开）。
2. **左栏简化**：Agent 切换列表（复用现有 aggregation list + 切换导航）；Workspace 资源链可选第二刀。
3. **中栏 Build**：纵向堆叠  
   - Model：只读摘要（当前默认入口）+「管理模型链」链到既有能力（抽屉或保留子路由，但**默认同屏不丢 Playground**）  
   - Instructions：嵌入 `AgentAiPromptPanel`（可收紧辅助栏密度）  
   - Capabilities：三行入口 Tools / Knowledge / Memory(诚实：无 Memory 契约则标未来态或映射现有 runtime 能力)
4. **右栏**：嵌入 `AgentAiPreviewChat`；Chat↔「本轮执行」切换；完整 Trace UI 用未来态条。
5. **Runs / Versions / Settings**：Runs = 现有 Conversations 面板 + 文案「非完整 Trace」；Versions = 未来态；Settings = 现有 `AgentSettingsPage`（可次要）。
6. **顶栏**：Studio 品牌条（可仍套在全局 AC 壳内——见拍板问题）+ Draft 态 + Publish disabled。

### 3.3 预期改动文件（确认实施后）

| 动作 | 文件（预计） |
|------|----------------|
| 改 | `agentWorkspaceLayout.tsx` — 三栏壳、Tabs 重命名/重映射、顶栏 Draft/Publish 占位 |
| 增 | `console/AgentStudioBuildPane.tsx`（或同级）— 组装 Model/Instructions/Capabilities，**薄编排** |
| 改 | `agentPages.tsx` / `adminRoutes.tsx` — 默认落地 Build；旧 debug/config redirect |
| 改 | `agentAiPreviewChat.tsx` — 可嵌入右栏的布局变体（去掉「整页调试」假定；Inspector 可收入 Trace 段） |
| 改 | locales `sites`/`aiAdmin` — Studio 文案；Runs≠Trace |
| 改 | 任务范围内 `docs/admin-web/CURRENT_STATE.md` |
| 测 | 新增或扩展 mock e2e：**同屏**可见 Prompt 区 + Playground；旧 `/debug` redirect |
| 不动 | Prompt 竞态内核、SSE 守卫逻辑、后端、CI workflow、V3 reference |

样式策略（待拍板）：第一刀允许 **Studio 布局结构**优先，颜色尽量走现有 admin token；**不**借机做 Gate3 全站换肤。原型 IBM Plex / 锌灰是方向参考，SoT 未切换前不强制替换全局字体。

### 3.4 明确不做（本刀）

- [ ] Gate3 V3 分批换皮 / 对齐 V3 四试点修补  
- [ ] 完整 Trace 假装上线 / Conversations 改文案成 Trace  
- [x] 真 Publish / Versions 列表（§18）；Rollback（设为线上）已于刀 13 落地（§22）  
- [ ] 重写 Prompt 编辑器或 Preview transport  
- [ ] 去掉全局侧栏的平台入口（除非拍板「Studio 全屏替换 AC 壳」）  
- [ ] Memory 产品能力（无契约）  
- [ ] 大爆炸一次改完列表首页 + 全部平台页  

---

## 4. 后续刀（仅索引，本会话不实施）

| 刀 | 内容 | 依赖 |
|----|------|------|
| 2 | Capabilities 同屏编辑（Build 内面板）；左栏 Workspace 仅小改/可后续 | 无硬后端 — **已落地见 §9** |
| 3 | Playground Trace 与 Inspector 信息架构合并、Runs→本轮关联 UX | 仍可无完整 Trace API — **已落地见 §10** |
| 3.5 | Models 同屏（`?cap=models`，复用 Models 页） | 无硬后端 — **已落地见 §11** |
| 4 | Draft/Publish 真流程 | **新后端契约** |
| 5 | 完整 Trace 树 | **执行观测契约** |
| 6 | 视觉 SoT 切 v4（token/字体/密度） | 用户明确切 SoT |

---

## 5. 验收项（请确认；可证伪）

### 观感（核心）

- [x] **A1** 进入任一有权限的 Agent 后，主工作面为**三栏**（左可窄/简化，中 Build，右 Playground）；3 秒内不像「后台详情 Tabs + 独立调试页」。
- [x] **A2** 中栏默认 **Build**，可见 Model 摘要、Instructions（Prompt）、Capabilities 入口行；不再以 Overview 卡片墙为默认首页。
- [x] **A3** 顶栏或工作区头可见 **Draft** 态与 **Publish** 控件；Publish 未接 API 时必须禁用或标注未来态（不得静默假装成功）。

### 行为（核心）

- [x] **B1** 在 Build 修改 Prompt（或至少聚焦 Instructions）时，**同屏**右侧可发送 Preview 消息；无需导航到 `/agent/.../debug`。
- [x] **B2** 旧 URL `/agent/:id/agent/debug` 与 `/preview` **redirect** 到 Studio 且 Playground 可用（不 404、不丢权限闸）。
- [x] **B3** Runs 仍展示 Conversations 真实数据；UI 文案**不**声称完整 Trace；Trace 段仅本轮执行摘要或未来态说明。
- [x] **B4** Prompt 保存竞态与 Preview SSE 既有守卫行为不回退（沿用现有单测/脚本；本刀不删 reliability 覆盖）。

### 非核心 / 可降级

- [x] **C1** Versions Tab 仅未来态说明可过。  
- [x] **C2** 左栏无完整 Workspace 资源导航可过。  
- [x] **C3** 窄屏 Playground 抽屉/叠层可接受，但须能打开试跑。

### 验证方式（实施阶段）

- 手工：列表 → 进 Agent → 同屏改 Prompt + 发一条 Preview（mock 或 real 按环境）。  
- 自动化：mock e2e 断言三栏关键节点 + debug redirect；Gate2/P0 截图闸已对齐 Studio（不把 Gate3 V3 换皮当产品 SoT）。

**需求质量（A 段）自检**：上列动词有对象与成功条件；「像 Studio」用 A1 三栏+默认 Build 操作化；完整 Trace/Publish 已标边界，避免与 B3/A3 冲突。

---

## 6. 拍板结论（已确认）

用户确认「全部执行，按照原型的走」：

1. **全局壳**：（b）进 Agent 后全屏 Studio，隐藏 AC 侧栏/顶栏  
2. **路由**：（a）原地替换 `AgentWorkspaceLayout`  
3. **Capabilities**：（a）深链到既有 config 面板（中栏渲染，Playground 常驻）  
4. **Inspector**：（a）收入右栏「本轮执行」  
5. **工作树**：基于当前 `dev`  
6. **验收**：A1–A3、B1–B4 核心必过；C1–C3 可降级  

实施见 §7。

---

## 7. 实施记录（第一刀，已落地）

拍板结论：全屏 Studio 隐藏全局侧栏/顶栏；原地替换 `AgentWorkspaceLayout`（无 `/studio`）；Capabilities 为深链行，面板在中栏渲染、Playground 常驻；Trace 复用 Inspector/RunTrace 作「本轮执行」；基于当前 `dev`。

- **壳**：`layouts/index.tsx` 对 `/agent/:id/**` 隐藏 Sidebar/Header；`agentWorkspaceLayout.tsx` 重写为顶栏 44 / 左栏 220 / 中栏 / Playground 340 三栏。
- **Build**：新增 `console/AgentStudioBuildPane.tsx`（Model 摘要、复用 `AgentAiPromptPanel` 的 Instructions、Capabilities 深链行；Memory 为禁用未来态）。
- **Playground**：`AgentAiPreviewChat` 增 `variant='playground'`，`Chat | 本轮执行` 切换；`AgentAiDebugInspector` 增 `embedded`。SSE/保存竞态内核未改。
- **路由**：index → Build；`debug/preview/overview` → Build；新增 `versions`（`AgentStudioVersionsPane` 未来态）；`config/*`、`runs`、`settings` 保持。
- **i18n**：`sites` 命名空间新增 `studio.*`（zh-CN / en-US / ja-JP）。
- **验收**：A1–A3、B1–B4 已勾选；C1–C3 按降级口径满足。
- **未做 / 残留**：Publish 无后端契约保持禁用；Versions/Memory/完整 Trace 为未来态；Studio 内暂无全局顶栏（主题/外观/用户菜单）〔已于 §25 刀 16 在 Studio 顶栏补账户菜单〕；`agentOverviewPage.tsx` 留盘未挂路由；视觉 SoT 仍为 V3 token，未做 Gate3 换肤。

---

## 8. 收口记录（CI + Build 观感）

目标：合入不红 + 默认 Build 更接近 `prototype.html`（编辑器主视觉），不改壳 IA、不接 Publish/完整 Trace。

### P0 — CI / 截图闸（策略 a，未动 workflow）

- `e2e/gate2-v3-shots.mock.spec.ts`：Agents/Models 仍验全局壳几何；Prompt/Debug 走 Studio 全屏（不假定 `#admin-sidebar`）；`/debug` redirect → Build；就绪与种子轮改为 Playground `Chat | This run`（诚实「非完整 Trace」）；截图文件名兼容旧 artifact 路径。
- `e2e/99-p0-screenshots.mock.spec.ts`：去掉 `Open debug parameters`；Playground 开合截图；新增默认 Build `studio-build.png`。
- 本地：`pnpm test:e2e:gate2-shots`、`playwright.p0-shots.config.ts` 已通过。**未改** `.github/workflows/**`。

### P1 — Build 观感收紧

- Instructions：`AgentAiPromptPanel` 增 `variant="studio"`（Build 传入）：侧栏参数收入可折叠「高级」；保存竞态 / writeSeq / 未保存守卫未重写。
- Capabilities：`AgentConfigLayout` 改为「回 Build」+ 紧凑横滑分段，弱化 190 子导航主导；深链仍中栏渲染、Playground 常驻。
- 右栏「本轮执行」：embedded Inspector 本轮摘要优先、Skills 默认收起、分区更紧；文案仍标明非完整 Trace。

### 相对 prototype 仍差（收口时；第二刀见 §9）

- Capabilities：当时仍深链 config；第二刀已改为 Build 同屏面板。
- Playground Trace 仍是 Inspector/RunTrace 摘要，不是原型树。
- 视觉 token / 字体仍 V3，未切 v4 SoT。
- Publish / Versions / Memory 仍未来态。

---

## 9. 第二刀记录（Capabilities 同屏）

目标：点 Capabilities 行后**不离开 Build**——中栏同屏面板编辑 Tools/Knowledge，右栏 Playground 始终在；旧 `config/*` 不 404。

### 方案（a）

Build 内叠层/同屏面板打开既有 Tools/Knowledge 内容（复用 `AgentConfigToolsPage` / `AgentConfigKnowledgePage`，不复制业务）。

### 落地

- `AgentStudioBuildPane`：Capabilities 行改为按钮；打开后中栏渲染能力面板，URL `?cap=tools|knowledge`（浏览器后退可关）；「返回 Build」清 `cap`，回到 Model + Instructions + Capabilities 主视觉。
- 顶栏 Tabs 仍停在 Build；Playground 由 Workspace 常驻挂载，不随面板开合卸载。
- 旧 `/agent/:id/agent/config/*` **保留可用**（`AgentConfigLayout` 深链壳：回 Build + 横滑分段）；Models 同屏见 §11（曾深链 `config/models`）。
- i18n：`studio.build.capabilities.hint` 改为同屏编辑表述（zh / en / ja）。
- mock e2e（`04-agent-console-v2`）：Build → Tools 面板 → Playground 仍在 → 回 Build；Knowledge 同理；直达 `config/tools` 不 404。证据：`e2e/artifacts/studio-build-default.png`、`studio-build-capabilities-tools.png`。

### 验收

- [x] Build 上点 Tools/Knowledge，中栏出现配置内容，右栏 Playground 不卸载
- [x] 关闭/返回后回到 Build 主视觉
- [x] 旧 `config/*` 仍可用
- [x] Prompt studio 变体与 Draft/禁用 Publish 未回退（本刀未改 Prompt/SSE/壳）
- [x] 相关 mock e2e 覆盖同屏路径

### 相对 prototype 仍差（第二刀后）

- Playground Trace 仍是 Inspector/RunTrace 摘要，不是原型树。
- 视觉 token / 字体仍 V3，未切 v4 SoT。
- Publish / Versions / Memory 仍未来态。
- Capabilities 同屏是「整页内容叠在中栏」，尚未做到原型级轻量行内抽屉密度；Models 仍深链 config。

---

## 9.1 丢草稿修复（`?cap=` 打开）

**问题**：`capability != null` 时整树替换中栏会卸载 `AgentAiPromptPanel`；`useUnsavedChangesGuard` 只拦 pathname、不拦 search → dirty Instructions 点 Tools/Knowledge 后草稿静默丢失。

**修法（b）**：打开 capability 时 **隐藏但不卸载** Build 主树（含 Prompt）；返回 Build 草稿仍在。不改全局守卫语义；pathname 级未保存确认仍有效。

**验收**：mock e2e `04`「dirty Instructions must not silently vanish when opening Tools」；无 dirty 时一键同屏路径不回退。

---

## 9.2 布局修复（Build「高级」展开溢出）

**问题**：Instructions 外层 `h-[34rem]` + 默认 `overflow: visible`；展开 Prompt「高级」后「另存为模板」等溢出盖住下方 Capabilities（实测重叠、编辑器 Click intercepted）；grid 列内按钮被拉成近中栏全宽。

**修法**：去掉 Build 外层固定高，改由中栏 `overflow-auto` 随内容滚动；studio 编辑器自带 `h-[28rem]`；「另存为模板」加 `w-fit`。不改 Prompt 竞态 / SSE / 三栏壳。

**验收**：mock e2e `04`「expand Advanced must not overlap Capabilities or block prompt editor」（几何 gap≥8、按钮宽 <480、编辑器可聚焦）。

---

## 10. 第三刀记录（Playground Trace IA + Runs 关联）

目标：对齐原型 Chat「View trace」与 Runs→试跑关联心智；**不接**完整 Trace API；**不**把 Conversations 冒充 Trace；**不做**假 span 树 / 假 I/O。

### 落地

- Chat（playground）：本轮 `RunTrace` 进入终态后，composer 上方出现真实 usage（有则）+ **「查看本轮执行 / View this run」** → 切到「本轮执行」视图。
- embedded Inspector：标题「本轮执行」；工具列表轻量树形缩进（仅真实 `tools[]`）；调试参数默认收起；底部虚线 **未来态**说明（跨 span / 节点 I/O 待契约）。
- Runs：会话空态与详情头提供 **「打开试跑」**（`openPlayground('trace')`），打开右栏并切本轮摘要；诚实文案声明历史完整 Trace 未接入。
- i18n：`studio.playground.viewThisRun` / `thisRunTitle` / `traceFuture`；`studio.runs.openPlayground*` / `historicalTraceFuture`（zh / en / ja）。
- 测：`04`「View this run + Runs open playground」；`gate2` seed 改走 View this run；`08`/`10` 展开调试参数后再选入口。

### 验收

- [x] 预览一轮完成后可见「View this run」，点击后分段为「本轮执行」，字段 ⊆ `RunTrace`
- [x] 文案仍标明非完整 Trace；无假 Prepare/Model 树、无假 Input/Output JSON
- [x] Runs 仍为 Conversations；打开试跑不声称历史完整 Trace
- [x] 三栏壳 / Draft / 禁用 Publish / Capabilities 同屏不回退

### 相对 prototype 仍差（第三刀后）

- 完整 Langfuse `.trace-layout` 树与节点 I/O（刀 5，需观测契约）
- Publish / Versions / Memory（刀 4+）
- 视觉 SoT 仍 V3（刀 6，需明确切 SoT）
- Models 同屏见 §11；同屏密度收紧见 §13

---

## 11. 刀 3.5 记录（Models 同屏）

目标：Build Model 区「管理模型链」与 Capabilities 同模式——中栏同屏编辑模型链，Playground 常驻；不离开三栏；无新后端。

### 落地

- `AgentStudioBuildPane`：`?cap=models` 并列 `tools|knowledge`；「管理模型链」改为打开同屏面板（复用 `AgentConfigModelsPage`，不复制业务）；Build 主树（含 Prompt）隐藏不卸载。
- 旧 `/agent/:id/agent/config/models` **保留可用**（config 深链壳）。
- i18n：`studio.build.model.hint` 改为同屏编辑表述（zh / en / ja）。
- mock e2e（`04`）：Build → Models 面板 → Playground 仍在 → 回 Build；dirty Prompt → Models → 草稿仍在；直达 `config/models` 不 404。

### 验收

- [x] Build 点「管理模型链」→ 中栏同屏模型配置，右栏 Playground 不卸载
- [x] 返回 Build 后 Instructions 草稿不丢
- [x] 旧 `config/models` 仍可用
- [x] View this run / Runs 诚实文案 / 禁用 Publish 未回退（本刀未改）

### 11.1 回归修复（刀 3.6）

- Model 摘要整行按钮显式 `aria-label=studio.build.model.manage`，避免可访问名拼成 `CLI … KEY …`。
- embedded Inspector 去掉重复可见「This run」h3；容器 `aria-label=thisRunTitle`；保留可折叠 run section（h4）。
- e2e：Playground 模式钮收窄到 `CLI proxy` / `API key`；`This run` 分段钮 `exact: true`；heading 严格只命中 1 个。

验证（须先杀占用 4173 的 preview，再 `pnpm run build`）：

```text
pnpm exec playwright test -c playwright.mock.config.ts e2e/04-agent-console-v2.mock.spec.ts e2e/06-agent-config-pr4.mock.spec.ts e2e/07-agent-config-pr41.mock.spec.ts e2e/08-agent-debug-pr5.mock.spec.ts e2e/10-agent-debug-reliability.mock.spec.ts --reporter=line
# gate2 / 99 不在 mock testMatch 内，需各自 config：
pnpm exec playwright test -c playwright.gate2-shots.config.ts e2e/gate2-v3-shots.mock.spec.ts --reporter=line
pnpm exec playwright test -c playwright.p0-shots.config.ts e2e/99-p0-screenshots.mock.spec.ts --reporter=line
```

---

## 12. 刀 4 记录（Capabilities trail 真实计数）

目标：Build Capabilities 行右侧 trail 对齐 prototype `.cap-row .trail`——显示与当前 Agent 配置一致的真实摘要；Memory 仍未来态；无新后端。

### 落地

- `AgentStudioBuildPane`：复用 `queryKeys.sites.ai.prompt` / `mcpSelection` / `queryKeys.ai.knowledgeBases`（与 Tools/Knowledge 面板同一 key + 既有 `aiApi` queryFn）；仅 `capability == null` 时 `enabled`。
- Tools trail：`N skills · MCP inherit|off|N`；Knowledge：`N linked`；加载中用 loading；失败回落静态 hint；无权限不请求。
- 同屏保存后靠共享 queryKey 刷新（Skills `setQueryData`+invalidate sites；MCP invalidate selection；Knowledge link/unlink 已 invalidate knowledgeBases）——未另抽 helper。
- i18n：`studio.build.capabilities.toolsTrail*` / `knowledgeTrail`（zh / en / ja）。
- mock e2e `04`：断言 mock 默认 trail；Knowledge 同屏解绑后回 Build 计数 −1。

### 验收

- [x] Tools / Knowledge 右侧为真实摘要，非静态 hint（有数据时）
- [x] Memory 无计数、仍禁用未来态
- [x] 同屏变更后回 Build trail 更新
- [x] 三栏 / Prompt / SSE / Publish·Trace 诚实口径未回退

### 仍差

- Publish / Versions / Memory / 完整 Trace（后续刀）
- 视觉 SoT 仍 V3

---

## 13. 刀 5 记录（Capabilities / Models 同屏密度）

目标：`?cap=tools|knowledge|models` 打开时，中栏为轻量同屏编辑面（对齐 prototype 抽屉感），不再像「整页 config 搬进来」；右栏 Playground 常驻；草稿保活与 trail 真实计数不回退；无新后端。

### 落地

- `AgentConfigSectionShell` / Tools·Knowledge·Models 页增加 `variant="studio"`：去掉页面级大标题与描述（`data-testid=agent-config-page-title` 仅 default 壳渲染）；保留 summary / action / 真实编辑控件与保存流。
- `AgentStudioBuildPane` 同屏面板传 `variant="studio"`；旧 `/agent/:id/agent/config/*` 深链仍用完整壳（默认 variant）。
- e2e `04`：`studio-capability-panel` 内无 `agent-config-page-title`；Playground 仍在；dirty Prompt → Tools → 草稿仍在。

### 验收

- [x] 同屏 cap 无重复大页标题；编辑/保存控件可用
- [x] 深链 config 仍完整壳、书签不 404
- [x] Playground / Build Tabs / Prompt 草稿保活 / trail 不回退

### 仍差

- Publish / Versions / Memory / 完整 Trace（后续刀）
- 视觉 SoT 仍 V3

---

## 14. 刀 6 记录（Runs run-card 密度）

目标：Runs 中栏对齐 prototype `.run-card` 密度；数据源仍是真实 Conversations；禁止冒充完整 Trace / 假 latency·token·span；无新后端。

### 落地

- `AgentAiConversationsPanel` `variant="studio"`（仅 `AgentConversationsPage` / Runs）：列表为紧凑卡流——`#id` mono + Preview/Portal 来源徽章 + 右侧时间，下一行 title（无则 untitled）；`data-testid=studio-run-card`；选中态轻量边框/背景。
- 去掉 Workspace 顶栏与卡片区叠放的双份诚实说明；列表下保留一条 `studio.runs.note`；详情头栏保留「打开试跑」+ `historicalTraceFuture`。
- 「打开试跑」仍 `openPlayground('trace')`；空态 / 加载 / 分页 / 权限不变；平台 `/ai/conversations` 仍用 default 列表壳。
- e2e `04` / `08`：run-card 可见、来源区分、打开试跑、非完整 Trace 文案仍在。

### 验收

- [x] Runs 为 run-card 密度会话列表，非 Trace / 非 DataTable 感
- [x] 无假 duration/tokens；打开试跑只开右栏本轮摘要
- [x] 诚实文案单份承载；草稿 / Prompt / SSE 未改

### 仍差

- Publish / Versions / Memory / 完整 Trace（后续刀）
- 视觉 SoT 仍 V3

### 14.1 刀 6.1（平台 Conversations 对 openPlayground 硬依赖回归）

- `AgentAiConversationsPanel` 安全读取 `useOutletContext`：无 Studio outlet 时 `openPlayground` 为 `undefined`，页面可渲染。
- 「打开试跑」仅在 `openPlayground` 可用时显示（Studio Runs）；平台 `/ai/conversations` default 变体不显示该按钮，仍保留 `noTraceHint` / `historicalTraceFuture` 诚实提示。
- e2e：`08` 补平台 Conversations「无 Open playground」；Studio Runs 仍断言该按钮可用（`04` / `08`）。

## 15. 刀 7 记录（Versions 当前态行，无假发布历史）

目标：Versions 中栏对齐 prototype `.version-row` 心智；只展示真实 Draft/Current + 实体 `version`；禁止假 v11/v10 Published 列表；Publish 顶栏仍禁用。

### 落地

- `AgentStudioVersionsPane`：轻量单行当前态（`data-testid=studio-version-current`）—— mono `v{site.version}` + Draft/Current 标签 + editing/current badge；Draft 读未保存守卫同一 dirty store（不新造 store、不二次挂 blocker）。
- 下方一条 `studio.versions.future` 诚实说明：Publish / 不可变历史未接入；无 Rollback / Publish 操作；无假时间线多行。
- Prompt 无独立 version 字段 → 不编造；顶栏 Publish 未改。

### 验收

- [x] Versions 可见当前态行 + future；无 “Published” 假历史
- [x] e2e `04` 覆盖；Publish 仍 disabled
- [x] 未改 header/sidebar/theme、Conversations API、Prompt/SSE、后端、CI

### 仍差

- Publish / 不可变版本 API / Memory / 完整 Trace（后续刀）
- 视觉 SoT 仍 V3

## 16. 刀 8 记录（Studio 左栏 rail 密度）

目标：左栏 Workspace / Your Agents 贴 prototype `.rail` / `.rail-label` / `.nav` / `.agent-item` 密度；当前 Agent 选中更清晰（底 + 字重 + dot）；不做成第二套全局侧栏；链接目标保持平台入口现状。

### 落地

- `agentWorkspaceLayout.tsx` 左栏 aside：去掉 `admin-nav-item`（避免 density min-height），自管 `py-[7px]` / `gap-2` / `text-[10px]` 标签；选中用 `admin-active-inset` + `font-semibold`。
- `data-testid`：`studio-rail-workspace` / `studio-rail-agents`。
- `studio.rail.*` 文案缩短（zh/en/ja：Your Agents / Tools / Observability 等）。
- e2e `04`：lg 视口断言 Workspace + Agent 列表；rail 点 Other Agent 切换再切回。

### 验收

- [x] 左栏密度/选中更贴原型；非全局侧栏克隆
- [x] Workspace 链接仍为 Agents 列表 / 模型 API / MCP / 知识空间 / Usage（非 config 深链）
- [x] 未改中栏 Tabs / Playground / Publish / VersionsPane / Conversations / BuildPane / header/sidebar/theme
- [x] e2e `04` / `08` / `10` 全绿

### 仍差

- Publish / Memory / 完整 Trace；视觉 SoT 仍 V3

---

## 17. Trace 契约刀（Python 生产真实 spans；Java 落库另记）

目标：冻结 schemaVersion=1 的 `DONE.trace`，由 `agent-services` 生产 **真实** AGENT 根 + TOOL spans。本刀 admin-web **不画树**（画树见 §19）。

### 拍板

- 粒度 = 单轮 run；整棵树挂 DONE（无 `SPAN_*` 流式事件）
- 仅 AGENT + 真实 TOOL（`attributes.toolCallId` 对齐 SSE）；禁止 PREPARE/MODEL 半真实节点；`input`/`output` 默认 null
- 旧数据 / 无 trace：不合成树；无 Provider 诚实 503/ERROR（ADR-0004）
- Python 不落库（ADR-0005）

### 落地

- 契约：[`docs/contracts/AGENT_TRACE_CONTRACT.md`](../../../contracts/AGENT_TRACE_CONTRACT.md)
- 生产：`schemas/trace.py`、`agent/run_trace.py`；`stream_runtime` 在 DONE / ERROR 终态附加
- 测：`tests/test_trace_contract.py`（T1 带工具 / T2 无工具 / T7 无 Provider）
- **Java 落库（已完成）**：`AgentTrace` + ADMIN_PREVIEW `agent_meta.trace`；`GET .../messages` 读回；旧消息 null
- **本刀未做**：admin-web Trace 树 UI（→ §19）；Conversations 冒充 Trace

### 验收

- [x] T1/T2/T7 契约测绿
- [x] 无假 span / 假 I/O；未改 CI、admin-web 壳、Publish

---

## 18. 刀 9 记录（Publish 前端接线 + Versions 真列表）

目标：启用 Studio 顶栏 Publish 与 Versions 真列表；对接已落地的 `POST/GET .../published-revisions`；无 Rollback、无假历史。

### 落地

- API：`aiAgentRuntimeApi`（经 `aiApi`）`publishAgentRevision` / `listPublishedRevisions` / `getPublishedRevision`；类型在 `types/ai.ts`；queryKey `sites.ai.publishedRevisions`。
- 顶栏 Publish：`admin:agent:update` 可点；dirty（未保存守卫）禁用并提示先 Save；成功 toast + invalidate Versions；**409** → 诚实「无变更」。
- Versions：工作态一行 + GET 列表（`r{n}` Published / live）；去掉「无后端契约」过时文案（zh/en/ja）；仍无 Rollback。
- mockApi + e2e `04`：Publish → Versions 出现 revision；再 Publish → 409 提示；dirty 不能 Publish。`10` 同步 dirty 禁用断言。

### 验收

- [x] Publish / list / detail 客户端与现有 agents AI API 同风格
- [x] dirty 禁用；409 诚实；Versions 真列表无假 v11
- [x] e2e `04` / `08` / `10` mock；未改 CI、Trace 树、header/sidebar/theme/agentsPage、Python

### 仍差

- ~~Rollback~~（刀 13 已落地，§22）/ 修订 diff 详情 UI
- Memory / 跨轮完整 Trace；视觉 SoT 仍 V3

---

## 19. 刀 10 记录（Playground 有 spans 才画轻量树）

目标：直播 `DONE.trace` 有真实 spans 时，Playground「本轮执行」渲染轻量树（仅 AGENT+TOOL）；无 spans 保持摘要 + 诚实说明；禁止合成 PREPARE/MODEL。历史 Runs 仅当 `meta.trace.spans` 回读时只读展示。

### 落地

- 类型：`AiAgentTrace` / `AiAgentSpan`；`AiRunMeta.trace`；`AiPreviewAgentEvent` done 携带 `trace`
- SSE：`toAgentTrace` 解析 DONE.trace → `RunTrace.doneTrace`；坏数据整棵丢弃
- UI：`AiTraceSpanTree`；Inspector embedded 有 spans 画树，无则旧摘要 + 诚实 note；Runs 消息 `AiRunMetaSummary` 只读树
- mock + e2e `04`：无 spans 不出现假 Prepare；带 spans 可见 TOOL 节点。`08`/`10` 文案同步

### 验收

- [x] 有 spans 才画树；无 spans 不合成 PREPARE/MODEL
- [x] Java 落库已就绪（§17）；本刀完成 UI
- [x] e2e `04` / `08` / `10`；未改 CI、Rollback、header/sidebar/theme/agentsPage、Conversations≠Trace

### 仍差

- 节点 I/O 正文；跨轮 Trace；Portal 用户侧 Trace；ERROR 无 DONE 落库

---

## 20. 刀 11 记录（已发布修订 Restore 到工作副本）

目标：Versions 已发布行「恢复」——把修订快照写回工作副本；**不自动切 live**、不删修订。

### 落地

- Java：`POST /api/admin/agents/{id}/ai/published-revisions/{revisionNo}/restore`（`admin:agent:update`；修订缺失 404）。`AdminAgentPublishedRevisionServiceImpl.restore` 单事务写 agent 行（Prompt/温度/模板留痕/技能集/两条链，空集落 NULL）+ MCP selection + 知识订阅对齐（快照里已不存在的空间跳过并回 `skippedKnowledgeBaseIds`；自建空间创建者行保留）；`live_revision_*` 与修订行不动。
- 响应 `{restoredRevisionNo, liveRevisionNo, workingCopy, skippedKnowledgeBaseIds}`。
- 前端：`aiApi.restorePublishedRevision`；Versions 已发布行「恢复」（无 update 权限不显示；dirty 禁用并提示先保存/放弃）；成功 toast（有跳过的空间另提示）+ 失效 `sites.ai.root` 与 `sites.detail`；i18n zh/en/ja `studio.versions.restore*`。
- Java `AdminAgentPublishedRevisionMvcTest`：restore 后工作副本与快照逐位一致（再 Publish 命中同 hash 409）、live 指针/修订数不变、缺失空间跳过、404、403。
- mockApi restore 处理 + e2e `04`：Publish r1 → 改 Prompt Save → Restore r1 → Build 回快照；live 仍 r1、无 r2。

- **11.1 二次确认**：点「恢复」先开 `FormDialog`（沿用 AgentSettingsPage 删除确认范式，不新建 Confirm 组件），说明覆盖已保存工作副本、live 不变需再 Publish、未保存修改已被拦截；确认按钮「恢复」，取消复用 `list.actions.cancel`，pending 时禁用；i18n `studio.versions.restoreConfirm{Title,Body,Action}`（zh/en/ja）。e2e `04` Restore 用例：先弹窗 → 取消后工作副本不变 → 再点并确认才恢复。

### 验收

- [x] 不改 `live_revision_*`；不删修订；无「恢复并 Publish」
- [x] dirty 禁用；成功 toast + 相关 query 失效
- [x] 未改 CI、Trace、header/sidebar/theme/agentsPage

### 仍差

- ~~切 live 的 Rollback~~（刀 13 已落地，§22）；修订 diff 详情 UI

## 21. 刀 12 记录（Run 归属：每轮用的是 live rN 还是工作副本）

目标：刀 9/11 后 Portal 读 live、Preview 读工作副本，但 `agent_meta` 不记这一轮用了哪个；Runs 回读时看不出。只做落库回读，不新增接口。

### 落地

- Java：`AgentRunMeta` 新增可空 `bundle{source: LIVE|WORKING_COPY, revisionNo?, contentHash?}`（旧构造点/旧 JSON 缺省 null；`withoutTrace` 保留；admin `withTraceRefs` 重建时携带）。
- 写入点：Portal 由 `AgentAiConversationServiceImpl.prepare` 解析 bundle——`AgentLiveRuntimeBundleService` 新增 `findLive`（返回 bundle + `revisionNo`；`findLiveBundle` 改为默认委托，既有调用方不变）——结果放进 `ChatPreparation.bundle`，`AgentAiServiceImpl.persistTurn`（同步/流式/断连补落库）并入 runMeta，执行层回报的 bundle 不采信；LIVE 的 hash 复用 `AgentRuntimeBundleCodec.contentHash`。Admin Preview 在 `AdminAiPreviewServiceImpl` 两处落库点恒标 `WORKING_COPY`。
- 偏离设计：`WORKING_COPY` 不记 `contentHash`（null）。工作副本可变、其装配（`assembleWorkingCopyBundle`）只在 admin 侧且依赖 admin 实体；Portal 无 live 分支要 hash 就得在 agent-core 复制一份装配，违反「不复制」；本刀 UI 也不显示 hash。
- admin 读侧：`AdminAiMessageDto.agentMeta` 原样透出，无新接口。
- 前端：`AiRunMeta.bundle`；`AiRunMetaSummary` 加一行（LIVE「r{n} · 线上」/ WORKING_COPY「工作副本」/ null 不渲染），i18n zh/en/ja `aiWorkspace.runMeta.bundle*`。`studio.runs.note` 措辞未受影响，未改。
- Playground 实时：Preview DONE 由 Python 直转、不含 bundle，不为此另做转发；Playground 本刀不显示。

### 验收

- [x] Java：Portal live → LIVE+revisionNo+hash；无 live → WORKING_COPY；Preview（即使已有 live）→ WORKING_COPY；旧 JSON 无 bundle 可反序列化；Portal 落库保留 bundle 无 trace
- [x] e2e `08`：Runs 详情出现 r3 · live（en）与 Working copy，旧消息无该行
- [x] 未改 Python、Trace schemaVersion、Publish/Restore、CI、header/sidebar/theme/agentsPage

### 仍差

- 未记录的历史消息不回填；工作副本归属无 hash（若要追溯需把装配上提到共享位置）

## 22. 刀 13 记录（Rollback：把 live 切到已有修订）

目标：Versions 里对**非 live 的已发布修订**提供「设为线上」。只切 `agent.live_revision_id/no` 指针；不新增修订、不改工作副本、不删任何修订。

### 落地

- Java：`POST /api/admin/agents/{id}/ai/published-revisions/{revisionNo}/set-live`（`admin:agent:update`，与 Publish/Restore 同权限）。`AdminAgentPublishedRevisionServiceImpl.setLive` 单事务：`requireAgent` → `requireRevision`（不存在或不属于该 agent → 404）→ 目标 id 已等于 `live_revision_id` → 409（与 Publish「无变更」同语义）→ 写 `liveRevisionId/No` → `updateById` 返回 0 → 409 → `log.info`。不碰工作副本列、MCP selection、知识订阅，不 insert/delete 修订行。响应复用 `AdminAgentPublishedRevisionDetailDto`（`toDetail`，`live=true`），未新增 DTO。Portal 读 live 逻辑不改（`findLive` 每轮读最新指针）。
- 前端：`aiApi.setLiveRevision(agentId, revisionNo)`（类型 `AiAgentSetLiveResult` = 修订详情）；`AgentStudioVersionsPane` 在已发布且非 live 的行、`admin:agent:update` 下于「恢复」旁显示「设为线上」；点击先开 `FormDialog`（沿用 §20 的 11.1 范式，danger 确认钮，不新建 Confirm 组件），正文三点：立刻影响 Portal 用户 / 工作副本不变 / 当前 live 的 `r{x}` 之后可再切回；pending 时确认与取消都禁用。成功 toast「已切换到 r{n}」+ 失效 `sites.ai.publishedRevisions` 与 `sites.detail`，live 徽标随列表刷新移到新行。409 →「该修订已经是线上版本」、404 →「修订不存在」（两者都顺带刷新列表）。**dirty 不禁用**。i18n zh/en/ja `studio.versions.setLive*`；`studio.versions.note` 补一句设为线上只切指针。
- mockApi 加 set-live（404 / 409 / 只切 live 标记）。e2e `04` 新增：Publish r1 → 改 Prompt Save → Publish r2（live=r2）→ live 行无按钮 → 对 r1 点「设为线上」先确认、取消 live 不变 → 再确认 live=r1、r2 行仍在且无 r3 → Build 里工作副本仍是 r2 内容。
- 测试：`AdminAgentPublishedRevisionMvcTest` 新增 6 例（r1/r2 → set-live r1：`live_revision_no=1`、修订数不变、r2 行不变、工作副本 agent 行/MCP/订阅逐位不变；对 live 409；不存在 404；无权限 403；回滚后工作副本≠新 live → Publish 生成 r3；restore 到与新 live 相同 → Publish 409）。`AgentAiLiveRevisionResolutionTest` 新增 1 例：指针从 r2 切回 r1 后 `prepare` 解析 `LIVE` + `revisionNo=1` + r1 hash 与 r1 的 prompt/skills。

### 验收

- [x] 只写 live 指针；修订总数、r2 内容、工作副本、MCP/订阅不变（Java 测试断言）
- [x] 对当前 live 409；不存在 404；缺权限 403
- [x] 回滚后 Publish 照常对比新 live hash（不同 → r3；相同 → 409）
- [x] Portal prepare 回滚后解析 r1（agent-app 测试）
- [x] e2e `04` / `08` / `10` mock 绿；未改 CI、Trace、Python、header/sidebar/theme/agentsPage、Portal 读 live 逻辑

### 仍差

- 修订 diff 详情 UI（已在 §23 刀 14 落地）；「恢复并 Publish」不做
- dirty 下按钮「仍可点」只有代码保证，无 e2e 断言：Versions 页面本身到达不了 dirty 态（dirty 来源都在 Build 面板内，离开时被未保存守卫拦截，放弃后即清 dirty）
- 无并发保护：两个管理员同时设为线上，后写者生效（同 Publish，靠 `updateById` 命中行数兜底，不新增版本字段）

## 23. 刀 14 记录（修订详情展开 + 差异）

目标：Versions 里每条已发布修订可行内展开，看快照摘要，并在「对比 live」「对比上一条」二选一下按字段看差异。纯前端，只读，不改 Publish / Restore / 设为线上行为。

### 落地

- 入口：`AgentStudioVersionsPane` 每行加「查看 / 收起」（`aria-expanded`），与既有「恢复」「设为线上」并排；一次只展开一条。无 `admin:agent:update` 也能查看，但看不到「恢复」「设为线上」。
- 请求：详情组件只在展开时挂载，才请求 `aiApi.getPublishedRevision`。queryKey 复用 `queryKeys.sites.ai.publishedRevision(agentId, revisionNo)`（`sites.ai.publishedRevisions` 前缀 + revisionNo），`staleTime: Infinity`（快照不可变；live 指针变化由 publishedRevisions 前缀失效驱动）。目标与对比对象（live 取列表里的 live 修订号，上一条取 `revisionNo-1`）是两个独立 `useQuery`，同帧并行，无瀑布；同一修订号在缓存里只请求一次。
- 对比切换：两段切换「对比 live / 对比上一条」。目标本身是 live → 禁用「对比 live」；目标是 r1 → 禁用「对比上一条」；默认「对比 live」，不可用时回落到「上一条」；两者都不可用（唯一一条且是 live）→ 只显示快照摘要 + 空态提示。
- 差异：`diffSnapshots(base, target)` 纯函数，写在 `AgentStudioVersionsPane.tsx` 内（同目录没有合适的现成文件，且仅此文件使用；未新建 Helper/Manager），按字段分 8 组：Prompt、Temperature、模板、技能、链（KEY）、链（CLI）、MCP、知识库。标量：相同 / 旧 → 新；集合（技能、两条链、MCP serverNames、知识库）：逐项新增 / 移除，集合相同但顺序不同单独标「顺序变化」（链的顺序有语义）；systemPrompt：手写行级 LCS（先裁公共头尾；中段超过 25 万格退化为整段删/增），未变行折叠为「N 行未变」，行数多时 `<details>` 默认折叠，只在有变化时展开。无变化的字段只占一行「无变化」。约定 base = 旧、target = 新（对 live：live → 目标；对上一条：上一条 → 目标）。
- 展示：仅用 design-system token；新增用 success、删除用 danger、变化用中性强调，增删另有 `+` / `−` 符号，不只靠颜色。加载态（Spinner）、错误态（诚实文案 + 重试，不吞错）、空态都有。
- 「设为线上」确认框：若目标与当前 live 的详情都已在缓存（用户看过差异），多一行变化摘要（如「Prompt 变更、技能 +2」，用 `getQueryData` 只读缓存）；没有就不显示，不为此发请求。
- i18n zh/en/ja：`studio.versions.view*` / `studio.versions.diff*` / `setLiveConfirmDiff`。mockApi 未改：既有 publish/detail 处理本就按工作副本生成各自快照，多条修订天然可区分。
- e2e `04` 新增一例（英文断言）：Publish r1 → 加技能 orchestration 并保存 → 改 Prompt 保存 → Publish r2；未展开时「设为线上」确认框无摘要；把 r2 详情 mock 成 500 → 展开 r1 出现错误态，恢复后点重试成功；r1 默认对比 live：Prompt 行级删/增、技能 orchestration 被移除、Temperature 无变化，「对比上一条」禁用；确认框出现「Prompt changed」「Skills −1」；展开 r2（live）：「对比 live」禁用，「对比上一条」显示 Prompt 新增行与技能新增。

### 验收

- [x] 展开才请求；目标与对比对象并行；同对象复用缓存
- [x] 二选一切换的禁用 / 默认规则（r1、live 两种边界）
- [x] 8 组字段按规则出差异；无变化一行带过；systemPrompt 行级
- [x] 加载 / 错误 + 重试 / 空态
- [x] 设为线上确认框摘要只读缓存
- [x] e2e `04` / `08` / `10` mock 绿；未改后端、DTO、契约、Publish/Restore/设为线上、Trace、Python、CI、header/sidebar/theme/agentsPage

### 仍差

- 与工作副本对比：需要新接口（已在 §24 刀 15 落地）
- 差异导出、修订备注编辑不做
- 一次只展开一条；不做两条任意修订互相对比（只有目标对 live / 对上一条）
- 知识库、链条目、模板只显示 id（`#12`），不解析名称；解析名称要再调模型/知识库列表接口

## 24. 刀 15 记录（工作副本快照 + 「未发布改动」对比）

目标：补上两个对比——「工作副本 vs live（现在 Publish 会发布什么）」「修订 vs 工作副本（Restore 会覆盖什么）」，并让 Versions 的工作副本行显示「与 live 一致 / 有未发布改动」。后端只加一个只读接口；不改 Publish / Restore / 设为线上。

### 落地

- Java：`GET /api/admin/agents/{agentId}/ai/working-copy-snapshot`（`admin:agent:list`，与 published-revisions 的 list/get 一致；agent 缺失 404、缺权限 403）。`AdminAgentPublishedRevisionServiceImpl.getWorkingCopySnapshot`（只读事务）= `requireAgent` → `assembleWorkingCopyBundle`（与 Publish 同一装配，不复制）→ `AgentRuntimeBundleCodec.contentHash` → 读 live 修订行 → `toSnapshotDto`。响应新 record `AdminAgentWorkingCopySnapshotDto{contentHash, liveContentHash, liveRevisionNo, unpublishedChanges, snapshot}`，放在已有 `AdminAgentPublishedRevisionDtos`。`unpublishedChanges` 与 Publish 的 409 判定同口径：live 行存在且 hash 相同 → false，其余（含从未发布）→ true。
- Controller 小改：类级 `@RequestMapping` 由 `.../ai/published-revisions` 上提为 `.../ai`，各既有方法补 `/published-revisions` 前缀（对外路径与行为不变），新接口挂 `/working-copy-snapshot`。
- 测试：`AdminAgentPublishedRevisionMvcTest` 新增 7 例——无 live（true、`liveContentHash`/`liveRevisionNo` 缺省）；Publish 后立刻查（false、`contentHash`=live hash、快照键集闭合）；改 prompt 后（true、快照里是新 prompt，且 true ⇒ Publish 成功转 false）；false ⇒ Publish 409；Restore r1 后 `contentHash` = r1 hash（live 仍 r2 时为 true）；404；403（用户 100 无 list 权限）。
- 前端：`aiApi.getWorkingCopySnapshot`、类型 `AiAgentWorkingCopySnapshot`、`queryKeys.sites.ai.workingCopySnapshot`。不设 `staleTime: Infinity`；Versions 用 `refetchOnMount: 'always'`。**失效核对**：Restore 已失效 `sites.ai.root`（覆盖）；Publish（`agentWorkspaceLayout`）只失效 `publishedRevisions`，已补；设为线上（Versions）只失效 `publishedRevisions`/`detail`，已补（live 变了判定会变，含 409/404 刷新分支）；保存——Prompt/技能/链/知识订阅已有 `['sites']` 或 `['sites', id, 'ai']` 级失效，覆盖；MCP 选择保存只失效 `mcp-selection`，已补。
- Versions 工作副本行：状态「与 live 一致 / 相对 r{n} 有未发布改动 / 尚未发布」（`data-state`: synced/unpublished/never/loading/error）+「查看改动」展开；展开为 base=live、target=工作副本；无 live 只给快照摘要并写明「尚未发布过，没有可对比的 live」；全无差异时一句「无变化」；加载 / 错误 + 重试齐全。
- 修订展开：对比切换由两段改三段（对比 live / 对比上一条 / 对比工作副本）。默认优先级不变（live → 上一条），工作副本只在用户主动选择时出现；工作副本加载中或失败时该项禁用，失败另有可见提示（不吞错）。**方向（刀 15.1 修正）**：工作副本作 base、该修订作 target（`diffSnapshots(workingCopy, revision)`），UI 头写 `工作副本 → r{n}`，并明示：「+」表示恢复后会出现、「−」表示恢复后会消失。理由：这个对比的用途是回答「恢复该修订会发生什么」，base=现状、target=恢复后，与刀 14「base=旧、target=新」同一约定；刀 15 初版把修订当 base，「+」反而成了「恢复会覆盖掉的内容」，与 Restore 的实际效果相反，容易读反。工作副本行自己的对比（live → 工作副本）不受影响。
- 「设为线上」「恢复」确认框：差异已在缓存才附一行摘要，不为此发请求。恢复确认框为新增摘要，沿用 `describeChanges`，方向同上（工作副本 → 修订，刀 15.1 修正；文案「恢复 r{n} 后工作副本的变化」）。
- Publish 按钮：`unpublishedChanges=false` 时不禁用，仅 `title` 提示「与 live 一致，发布会被拒绝」（`aria-label` 保持原样）；dirty / 无权限 / 发布中的提示优先级不变。布局层为此多一个 `getWorkingCopySnapshot` 请求（与 Versions 共用 queryKey）。
- 重构（只搬不改行为）：`diffSnapshots` / `diffLines` / `describeChanges` / `collapseSameLines` 等纯函数与类型从 `AgentStudioVersionsPane.tsx` 抽到同目录 `AgentStudioVersionDiff.ts`。`DiffGroupView` 加 `testIdPrefix`（默认 `studio-diff`，刀 14 用例不变），工作副本行用 `studio-workingcopy-diff`，避免两处同时展开时 testid 冲突。
- i18n zh/en/ja：`studio.versions.workingCopy*` / `studio.versions.diff*`（含 `diffRestoreSummary`）、`studio.publish.unchangedTitle`。mockApi 新增 `working-copy-snapshot`，与 mock 的 publish / restore / 保存 / 设为线上状态联动（同一 `buildWorkingSnapshot` + `mockContentHash`）。
- e2e `04` 新增两例（英文断言）：①未发布 →「Not published yet」+ 「no live to compare with」→ Publish r1 →「Matches live」+ 无变化 + Publish 按钮可点只有 title → 改 Prompt 保存 →「Unpublished changes vs r1」+ 行级新增 → r1 切「对比工作副本」方向文案与差异（15.1 后：头 `Working copy → r1`，wc-marker 为「−」）→ Restore 确认框摘要 → Restore 后回到「Matches live」；②快照 500 → 展开错误态、「对比工作副本」禁用且有提示 → 恢复后重试成功。

### 验收

- [x] `unpublishedChanges` 与 Publish 409 同口径（Java 测试双向断言）
- [x] 只读、不写库；未改 Publish / Restore / 设为线上后端行为
- [x] Publish / 设为线上 / Restore / MCP 保存后判定失效；Versions 挂载必重取
- [x] 工作副本取不到时不吞错：行内错误 + 重试，「对比工作副本」禁用并提示
- [x] e2e `04` / `08` / `10` mock 绿，刀 14 用例断言未改
- [x] 未改 Trace、Python、CI、header / sidebar / theme / agentsPage

### 仍差

- 不做任意两条修订互相对比；仍不解析名称（知识库 / 链条目 / 模板只显示 id）
- 工作副本快照读的是**已保存**的工作副本；未保存的 Build 编辑不在内（dirty 时 Versions 本身到达不了，见 §22）
- Publish 的「与 live 一致」只是 title 提示，不禁用；若要禁用需另议（口径以后端 409 为准）
- 布局层为 Publish 提示多一次 `working-copy-snapshot` 请求；若嫌多可改为只在 Versions 读缓存，代价是 Build 页不显示该提示

## 25. 刀 16 记录（Studio 顶栏账户菜单与外观入口）

目标：补上 §7 一直记着的缺口——进入 `/agent/:id/**` 后，Studio 顶栏既没有退出登录，也不能切主题 / 语言。纯前端，不涉及接口，契约不改。

### 落地

- 复用而非复制：把全局 `Header` 里内联的「头像菜单 + 退出确认 + 外观抽屉」收成同文件 `layouts/components/header.tsx` 的导出组件 `UserMenu`，`Header` 与 Studio 顶栏共用。`AppearanceDrawer`、`PreferenceOptionGroup` 仍是该文件私有（引用方只有 `UserMenu` / `AppearanceDrawer`），没有拆文件。`UserMenu` 的 props：`compact`（只显示头像 + 菜单内多一行当前用户）、`unsavedDirty`（见下）。
- Studio 顶栏：`agentWorkspaceLayout.tsx` 在 Publish 之后放 `<UserMenu compact unsavedDirty={hasUnsaved} />`。菜单项：当前用户（只读一行）、外观设置（打开 `AppearanceDrawer`，语言切换在抽屉里，随之复用）、退出登录；不新增别的项。
- 弹层：退出确认与外观抽屉 `createPortal` 到 `document.body`。原因：`Header` 是 `sticky z-20` 的层叠上下文，弹层若留在里面会被 `z-50` 的侧栏压住（原先它们本就是 Header 的兄弟节点，不在该上下文内）；Studio 里同样走 portal，行为一致。Esc / 滚动锁 / 焦点还原仍走 `registerModalLayer`，与 Header 一致；下拉菜单本身与 Header 一样不响应 Esc（点外部关闭）。compact 下拉 `z-50`，压过 <xl 的 Playground 叠层（`z-40`）；全局 Header 保持 `z-30`。
- 退出与未保存守卫：`useUnsavedChangesGuard` 的 blocker 对 `nextLocation.pathname === ROUTES.login` **一律放行**（为了 401 / 主动登出不被草稿卡死），所以原有退出逻辑（`logout()` + `navigate(login)`）**绕过**守卫，dirty 时会静默丢草稿。本刀不改守卫：Studio 传入 `unsavedDirty`（来自 Studio 已有的 `useUnsavedChangesGuard().when`），`UserMenu` 在 dirty 时把退出确认换成「未保存」文案（`common:unsavedChanges.*`：继续编辑 / 放弃并离开）；选「继续编辑」留在原页，草稿不丢。全局 Header（列表页等）不传该参数，行为不变，**仍是绕过**——这些页面若有 dirty，退出同样会静默丢，另议。
- 窄屏：<sm 品牌文字隐藏、只留图标（`aria-label` 保名）。原因：新增头像后，dirty 的「Draft · unsaved」+ Playground + Publish + 头像在 390 宽放不下，量得溢出 27px；其余项（Draft、Playground、Publish）都未动。
- e2e `04` 新增 4 例（英文断言）：账户菜单显示当前用户 / 外观 / 退出；外观抽屉改主题，`html` 的 `dark` 类与 `data-theme-mode` 随之变化，Esc 关闭后 Publish 节点与 Playground 输入未重挂载；dirty 点退出出现未保存拦截，继续编辑后草稿与 URL 保持，无 dirty 时退出走普通确认；390 宽顶栏高度 44 / 无横向溢出（含 dirty 态），菜单可点；Agents 列表的 Header 菜单与外观入口行为不变（无多余用户行）。
- i18n：未新增 key，复用 `layout.userMenu.*` 与 `common.unsavedChanges.*`（zh/en/ja 已有）。

### 验收

- [x] Studio 顶栏有账户菜单；外观 / 语言可用；Esc、焦点与 Header 同一弹层栈
- [x] dirty 点退出被拦；继续编辑草稿保留
- [x] 390 宽不换行、无溢出，菜单可点
- [x] 全局 Header 行为不变；mock e2e 全绿

### 仍差

- 全局 Header 的退出仍绕过未保存守卫（见上）；守卫对 login 放行是有意设计，要不要改需另议
- 没有 Esc 关闭下拉菜单、没有方向键菜单导航（Header 原本也没有）
- 不做视觉 SoT（V3 → v4）换肤、Studio 内全局搜索 / 通知
