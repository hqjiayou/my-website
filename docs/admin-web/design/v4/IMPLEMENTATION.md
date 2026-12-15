# Agent Studio v4 — 实施切片笔记

**地位（2026-12-14 起）**：V4 为**现行视觉权威**，本文为其实施记录。2026-12-14 用户决策把权威从 V3 切到 V4（V3 降为历史/参考，见 [`../v3/README.md`](../v3/README.md)）；此前本文写「不是现行视觉 SoT，代码侧 SoT 仍是 V3，直至用户明确把权威切到 v4」，该条件已由此次用户明确切换满足。  
**权威范围（以代码为准）**：已落地的是 Agent Studio（`/agent/:数字id/**`）的壳层结构与亮色 token 皮肤（刀 1–21）；Studio 暗色、字体、圆角/字号档以及全局壳、列表、平台/系统页、登录尚未迁移，暂按 V3 数值，迁移时以 V4 为准。完整声明见 [`README.md`](./README.md) 与 [`../../DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) 头部。  
下文各刀记录里的「视觉 SoT 仍 V3」「SoT 未切换」「需用户明确切 SoT」为**当时口径**（历史记录，未改动）；自 2026-12-14 起以本段为准，其中「§4 第 6 刀」所需的用户切换已发生，字体 / 暗色 / 圆角与字号档的落地仍未做。  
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
| 6 | 视觉 SoT 切 v4（token/字体/密度） | 用户明确切 SoT（**2026-12-14 已由用户决策切换**，权威声明见文首；token 级仅 Studio 亮色落地，字体/暗色/档位未落地） |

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
- **未做 / 残留**：Publish 无后端契约保持禁用；Versions/Memory/完整 Trace 为未来态；Studio 内暂无全局顶栏（主题/外观/用户菜单）〔已于 §25 刀 16 在 Studio 顶栏补账户菜单〕；`agentOverviewPage.tsx` 留盘未挂路由；视觉 SoT 仍为 V3 token，未做 Gate3 换肤〔Studio 亮色 token 级换肤已于 §27 刀 17a/17b 落地；暗色、字体、圆角/字号档仍为 V3〕。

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

## 26. 刀 17 调研记录（v4 视觉换肤，只读）

> 决策与落地：B（仅 Studio）+ 只做亮色 + 预设保留但 Studio 亮色内忽略 + 不引入 IBM Plex，已按 §27（刀 17a/17b）实施；§26 里「17 个未定义 token」「portal 外泄」等问题以 §27 为准。

范围：只读调研，未改任何源码、样式、i18n、测试、契约、CI。截图与脚本在 `%TEMP%\v4-research\`（不在仓库）。v4 仍是方向稿，不是 SoT（`v4/README.md`）；下文所有「换肤」都以用户切换 SoT 为前提。

### 结论摘要

1. 推荐 **B：只给 Studio（`/agent/:id/**`）做 token 级换肤**，全局 V3 不动。代码约 2–4 个文件（`theme.css` 加作用域块、`agentWorkspaceLayout.tsx` 加一个 class，可选 `font.css` / `markdownPromptEditor.tsx`），外加 3 份文档。Studio 源码里没有一处字面色（只有 3 处 token 写法的任意值），颜色全走 token，所以覆盖变量即可换色。
2. 肉眼可见的差距里，**纯 token 级只有 4 类**：主色紫→墨黑、状态色写法、字体、导航选中色相。中性色 ΔE2000 都在 0–2.7（几乎看不出）。其余差距（标题信息带、Playground 头、Runs 双栏、Versions 操作列）是**密度/结构级**，不属于换肤。
3. 风险 1：**作用域外泄漏**。`UserMenu` 的退出确认/外观抽屉 portal 到 `document.body`，`DataTableRowActions` 菜单、`sonner` Toaster 也在 body 下，作用域 class 盖不到，同一屏会出现两套皮肤。
4. 风险 2：**v4 原值不能照抄**。原型 24 个文本对比对里 8 个不到 AA（`--muted` 压在 hover/active/bg 上 3.81–4.40、`--ok`/`--warn` 当文字 3.30/2.94、占位/行号 `#a1a1aa` 2.5），要在值层修正，否则换肤等于引入可访问性回退。
5. 无像素基线：仓库里没有 `toHaveScreenshot` / 基线目录，CI 只上传 gate2 截图；换肤不需要改 `.github/workflows`，但**测试也抓不到视觉回归**，只能靠人工看图。

### Q1 token 映射（ΔE = CIEDE2000，V3 取 `theme.css` `:root`）

判定：一致 ΔE<1；近似 1–5；冲突 >5 或语义不同；缺失 = V3 没有对应 token。

| v4 变量 / 值 | 最近的 V3 token | ΔE | 判定 |
|---|---|---|---|
| `--surface` #fff | `--card` / `--workspace-surface` 255 255 255 | 0.00 | 一致 |
| `--bg` #f4f4f5 | `--workspace-background` / `--background` 247 247 248 | 0.61 | 一致 |
| `--surface-2` #fafafa | `--card-muted` 250 250 251 | 0.54 | 一致 |
| `.rail` 底 #f7f7f8 | `--workspace-background` | 0.00 | 一致 |
| `.status fail` 字 #991b1b | `--danger` 153 27 27 | 0.00 | 一致 |
| `--line` #e4e4e7 | `--border` 224 225 230 | 1.21 | 近似 |
| `--line-strong` #d4d4d8 | `--input` 222 223 229 | 2.69 | 近似（V3 无「更深边」档，借 input） |
| `--hover` #f4f4f5 | 无 token；`theme.css:657` 字面 `rgb(250 250 250)` | 1.32 | 近似（V3 hover 是字面值，不可被变量覆盖） |
| `--active` #e4e4e7 | `--navigation-active` / `--sidebar-accent` 232 231 237 | 1.84 | 近似（V3 偏紫，hsl 250°，v4 为 240°/6%） |
| `--ink` #18181b | `--foreground` 36 37 43 | 4.47 | 近似（v4 更黑） |
| `--muted` #71717a | `--muted-foreground` 105 107 118 | 2.76 | 近似 |
| 主按钮 hover #27272a | `--foreground` | 2.03 | 近似 |
| `.dot.live` #52525b | `--sidebar-foreground` 85 87 98 | 2.09 | 近似 |
| `--ink-2` #3f3f46 | `--sidebar-foreground` | 8.37 | 缺失（V3 无「次级墨」） |
| `--ok` #16a34a | `--success` 40 116 78 | 18.23 | 冲突（v4 更亮；#16a34a 恰是 V3 green 预设的主色，ΔE 0.00） |
| `--warn` #ca8a04 | `--warning` 146 64 14 | 29.67 | 冲突（黄 vs 棕） |
| `--danger` #dc2626 | `--danger` 153 27 27 | 14.00 | 冲突（亮红 vs 深红） |
| `--focus` #52525b | `--ring`（紫 45%，`rgb(105 89 219 / .45)`） | 23.48 | 冲突（语义：v4 焦点中性，V3 焦点紫） |
| 主按钮底 = `--ink` #18181b | `--primary` 93 80 199 | 34.94 | 冲突（核心差异） |
| `.dot` / 行号 / 占位 #a1a1aa | `--muted-foreground` | 19.75 | 缺失（V3 无「更浅的装饰灰」） |
| `.status ok` 底 #ecfdf3 / 字 #166534 | `--success-muted` 220 252 231 / `--success` | 6.23 / 6.42 | 冲突（轻微，同色系） |
| `.status fail` 底 #fef2f2 | `--danger-muted` 254 226 226 | 6.38 | 冲突（轻微） |

v4 有、V3 完全没有的项（Q1 要求单列）：

- `--ink-2`、`--hover`/`--active` 中性叠色、`--line-strong`、`--dot` 灰、中性 `--focus`。
- 字体变量 `--sans` / `--mono`：V3 没有字体 token，`font.css:7` 把栈写死在 `body`，等宽靠 Tailwind 默认 `font-mono`。
- 尺寸：`--play` 340。V3 的 Playground 宽度是 `agentWorkspaceLayout.tsx:290` 的字面 `23rem`（实测 368；`CURRENT_STATE` 写「约 340」，**文档与代码漂移**，以代码为准）。`--rail` 220 与 `--admin-sidebar-width` 一致。
- 圆角 4/5/7（徽章、按钮）：V3 规则只允许 6/8/9/10/12/16，**违反 `admin-web-design.mdc`**，属 token 体系变更，不是换色。
- 字号 13.5 / 12.5 / 11 / 10.5：不在 V3 的 10/12/14/16/20/24 档里。Studio 已有 18 处 `text-[Npx]` 任意字号（是否越档未逐个核）。

### Q2 对比度（WCAG 2.x）

v4 原值：

| 对 | 比值 | AA |
|---|---|---|
| `--ink` / `--ink-2` 在 surface、hover、active 上 | 8.23–17.72 | 通过 |
| `--muted` on `--surface` / `--surface-2` / rail | 4.83 / 4.63 / 4.51 | 通过（压线） |
| `--muted` on `--bg` / `--hover` / seg 底 | **4.40** | **不通过** |
| `--muted` on `--active`（当前导航/选中 agent 的图标） | **3.81** | **不通过** |
| `--ok` #16a34a 当文字 on 白 | **3.30** | **不通过** |
| `--warn` #ca8a04 当文字 on 白 | **2.94** | **不通过** |
| `--danger` #dc2626 on 白 | 4.83 | 通过 |
| status 徽章 #166534 on #ecfdf3 / #991b1b on #fef2f2 | 6.76 / 7.60 | 通过 |
| 行号 `#a1a1aa` on `--surface-2` / 占位符 on 白 | **2.46 / 2.56** | **不通过** |
| 主按钮白字 on #18181b | 17.72 | 通过 |
| 焦点 #52525b vs 白（非文本 ≥3） | 7.73 | 通过 |
| `--line-strong` 控件边 vs 白（非文本 ≥3） | **1.48** | 不通过 |
| `--line` 分割线 vs 白 | 1.27 | 装饰性，不适用 |

说明：`--ok`/`--warn` 在原型里只当圆点和徽章底用，徽章字走 #166534 / #991b1b，所以只要不把它们当正文色就没事；上表是按「状态文字」口径算的。24 个文本对里 8 个不通过。

V3 对照（`theme.css` 浅色）：`foreground` on card 15.28；`muted-foreground` on card 5.30 / card-muted 5.08 / workspace 4.95，**on navigation-active 4.31（不通过）**；`success/warning/danger` on 白 5.68 / 7.09 / 8.31；`--ring` 45% on 白 **1.92**、`border` / `input` 1.31 / 1.33（非文本，同样不过）；green / orange 预设的白字按钮 **3.30 / 3.56（不通过）**，blue 5.17 通过。

结论：v4 的焦点环比 V3 好得多（7.73 vs 1.92）；v4 文本侧比 V3 多出 `muted on hover/active/bg`、占位符这几处；控件边框两边一样不够 3:1，不是换肤引入的新问题。

### Q3 暗色与主色预设

- v4 原型**没有暗色**（`prototype.html` 无 `.dark`、无 `prefers-color-scheme`，只有 860/1100 的 `@media` 宽度断点）。
- `theme.css` `:root` 共 64 个自定义属性：47 个颜色类（含 `--shadow-pop` / `--shadow-overlay`）+ 17 个 `--admin-*` 尺寸。`.dark` 重写同样 47 个。全局换肤要写 94 个值；Studio 作用域则要写 `.studio-v4` 与 `.dark .studio-v4` 两份。
- Studio 作用域实际要重写的 47 个里：约 30 个 v4 有对应或可推出（背景/surface/墨/边/主色/ring/侧栏/状态三色），**17 个 v4 没定义**：`popover`×2、`accent`×3（含 `accent-muted`，Playground 头像紫淡底用它：`agentAiPreviewChat.tsx:326,1066`）、`secondary-foreground`、`info`×4、`chart-1..4`、`header-background`、两个 shadow。这 17 个要么沿用 V3（会混入紫/蓝），要么另外定值。
- 形态陷阱：`--ring`、全部 `*-muted`、`--header-background` 是**完整颜色**（`rgb(...)`，暗色带 alpha），不是 RGB 三元组（`theme.css:37,47,51,55,59,66,116…`）；覆盖时必须同形。`@theme inline` 把 `--color-*` 内联成 `rgb(var(--primary))`，所以在祖先上覆盖 `--primary` 对所有 `bg-primary` / `bg-admin-primary` 生效（`controls.ts:16` 主按钮即此写法）。
- `theme.css` 里有 **10 处字面色不受变量覆盖**：`:442`（overlay）、`:468`、`:476`（品牌块）、`:546`（工作面外框）、`:641`、`:653`（表格行线）、`:657`（表格 hover）、`:685`、`:753`、`:754`。Studio 里用到的主要是 `:546`、表格线与 hover。
- 若做暗色：把 v4 反相成 zinc 暗色（#09090b / #18181b / #fafafa …）试算，只有 `muted on active` 4.07 不过，`line-strong` 对 surface 1.70（非文本，同 V3）。结论：暗色可推，但这是新设计，v4 没有给值，**需要用户拍板**。V3 暗色现状全部通过（muted on nav-active 4.72）。
- 主色预设：类型 `PrimaryColor = 'blue' | 'purple' | 'green' | 'orange'`（`preferences.ts:20`），默认 `purple`（`:35`），列表 `:43`，`pickEnum` 校验（`:76`，非法值回落默认，所以删预设不会因 localStorage 旧值崩），`root.dataset.primaryColor`（`:115`）。`theme.css:150–188` 是 8 个块（4 色 × 亮/暗），只改 `--primary` / `--primary-foreground`。浅色值：blue 37 99 235、purple 93 80 199、green 22 163 74、orange 234 88 12。UI 入口 `header.tsx:269,340`（`AppearanceDrawer`），文案在 `layout.ts` ×3 语言。
- 关键机制：作用域 class 直接写在 Studio 根元素上的 `--primary`，**无条件压过** `html[data-primary-color]`（预设写在 `html` 上，子元素自己声明的变量永远赢继承值，与选择器权重无关）。所以 B 下 Studio 内预设不生效。但 Studio 顶栏账户菜单里的外观抽屉仍显示「主色」选项且改了没效果，这是误导 UI。
- 预设本身的可访问性：green / orange 白字按钮 3.30 / 3.56 本来就不过 AA。

### Q4 字体：IBM Plex vs 现状

- 现状：`font.css:7` 为 `Inter, 'Segoe UI', 'PingFang SC', 'Noto Sans SC', sans-serif`，但**仓库没有加载 Inter**（`package.json` 无字体依赖、无 `@font-face`）。实测 Windows 上渲染的是 Segoe UI（`metrics.json`：`Segoe UI Semibold (system)`），等宽是 Consolas（CodeMirror 栈 `ui-monospace, SFMono-Regular, Consolas, monospace`）。macOS 上推断会先落到 PingFang SC 的拉丁字形（未实测），Linux CI 又是另一套。
- 许可：IBM Plex 为 SIL OFL 1.1，可自托管、可随产物分发；需随字体保留许可证文本，不得单独售卖字体本身。
- 体积（Google Fonts 实测，woff2）：Plex Sans 可变字重（400–700）latin 30,964 B、latin-ext 13,160 B；Plex Mono latin 400 / 500 各约 13.4 KB、latin-ext 各约 6 KB。合计 latin 约 31 + 13（只 400）= 44 KB，带 500 约 58 KB；对照 Inter 可变 latin 85,164 B。没有 SC / TC 子集，也**不含 CJK**。
- CJK：Plex 只覆盖拉丁/西里尔/希腊/越南；中文一律落到栈里下一个字体。v4 原型的 `--sans` 栈（`"IBM Plex Sans", ui-sans-serif, system-ui, sans-serif`）和 `--mono` 栈（`"IBM Plex Mono", ui-monospace, Consolas, monospace`）都**没写中文兜底**；原型实测等宽区域的中文落到了 **NSimSun**（152 个节点，`metrics.json` `monoFonts`），很难看。引入 Plex 时要在栈尾补 `'PingFang SC','Noto Sans SC','Microsoft YaHei'`，等宽也要补。
- 宽度影响（Playwright canvas 实测，同字号）：Plex Sans 相对 Segoe UI 宽 **+1.0%～+2.6%**（600 字重 +1.7%～+3.2%），相对 Inter 窄 4.8%～6.5%；Plex Mono 12px 相对 Consolas 宽 **+9.1%**。`font-mono` 全仓 95 处、Studio 48 处（run id、模型名、hash、编辑器），这些单元格会整体变宽 9%。
- 对布局的触点：`text-[Npx]` 固定字号 + 固定行高的地方不变高；宽度敏感的是 390 顶栏（刀 16 时 390 宽已经压到溢出 27px 才收的）、Runs 卡片的 id 行、Versions 行内按钮组。`04` 里只有 3 处 `boundingBox/scrollWidth` 溢出检查，不覆盖全部。
- `font-display`：原型用 `display=swap`。自托管可选 `swap`（首屏回流，±2% 宽度）或 `optional`（零回流但首访可能不应用）。建议 latin woff2 在 `index.html` `preload`。
- 编辑器字体不在 `font.css`：`markdownPromptEditor.tsx:160` 起的 `EditorView.theme` 另写，换等宽字体要多改这一个文件（引用方仅 1 个：Prompt 面板）。
- 副作用收益：自托管 webfont 会让本地与 CI 截图字体一致（今天是 Segoe UI vs Linux 默认字体，两边截图不可比）。目前没有像素对比，所以这不是必需。

### Q5 影响面量化

计数口径：正则统计 token 类用法（`bg|text|border|ring|… -(admin-*|primary|muted-foreground|foreground|card|accent|danger|success|warning|info|border|input|sidebar|…)`），近似值。

| 区域 | 含 token 类的 tsx | 出现次数 |
|---|---|---|
| Studio 核心（`pages/agents` 去掉列表/创建/旧站点页 + `components/ai`，22 个 tsx） | 21 | 495 |
| `pages/agents` 非 Studio（列表、创建、旧页，12 个） | 9 | 192 |
| `layouts/` | 3 | 27 |
| `components/admin` + `components/page` | 18 | 90 |
| 其他页面（`pages/ai` 20、`users`/`roles` 各 3、`menus`/`permissions`/`operation`… ） | 35 | 628 |
| 全仓（110 个 tsx） | 86 | 1432 |

- Studio 字面色：**0 处** hex / rgb / hsl / oklch；`raw palette` 类（`bg-red-500` 之类）0 处。仅有 3 处 token 写法的任意值：`agentAiPreviewChat.tsx:326,1066`（`bg-[rgb(var(--accent-muted))]`）、`agentWorkspaceLayout.tsx:312`（`bg-[rgb(var(--border))]`）。`agentAiPreviewChart.tsx:28–31` 的图表兜底色（37 99 235 / 124 58 237 / 22 163 74 / 234 88 12）与 `theme.css:61–64`（93 80 199 / 80 66 176 / 40 116 78 / 234 88 12）已经漂移，兜底只在读不到变量时生效。
- 全仓字面色：`pages/login/loginPage.tsx`、`types/appearance.ts`（站点外观预览，不属后台皮肤）、`pages/apps/style/agentAppearancePreview.tsx` 有 8 处裸 palette 类。
- Studio 里 `text-primary` / `border-primary` / `bg-primary` 链接与强调（`agentAiPreviewChat`、`agentWorkspaceLayout` 等多处，未逐处计数）会随 `--primary` 变成墨黑，这是 v4 想要的，但「链接 = 墨黑」要目检。
- **作用域覆盖清单**（B）：`.studio-v4` 与 `.dark .studio-v4` 各重写 Q3 那 47 个里需要的部分（约 30 个有值 + 17 个待定）。字面色 10 处不覆盖，只能接受 V3 值或改 `theme.css` 把字面值换成变量（那就碰到了共享样式）。
- **对共享组件的泄漏**（按谁在作用域里渲染区分）：
  - 渲染在 Studio 树内、会被作用域覆盖（是期望）：`FormDialog`（23 个引用方，其中 `pages/agents`+`components/ai` 下 10，含列表/创建页）、`Spinner`（31，Studio 11）、`StatusTag`（25，Studio 7）、`ResourcePickerDrawer`（6，Studio 3）、`DataTable`（16，Studio 4）、`CopyableText`、`FilterTabs`。它们在 V3 页里仍是 V3 皮肤，因为作用域是祖先关系，不存在反向泄漏。
  - **逃出作用域**（portal 到 `document.body` 或根）：`UserMenu` 的退出确认 + `AppearanceDrawer`（`header.tsx`，刀 16 的 `createPortal`）、`DataTableRowActions` 的行菜单、`main.tsx:23` 的 `<Toaster/>`。这些在 Studio 里仍是 V3 紫皮肤。
  - 解法有两种：（a）作用域放 `html[data-skin]`，Studio 布局 `useEffect` 设/清（覆盖 portal，但切路由有一帧闪烁和清理时序风险）；（b）接受 portal 保持 V3，或在 `header.tsx` 的 portal 容器上手动加 scope class（多改 1 个共享文件）。
  - CodeMirror：浅色是默认主题，暗色是固定的 `oneDark`（`markdownPromptEditor.tsx:6,40`），不跟 token 走；`:188` 写的 `rgb(var(--warning-muted))` 无效（该变量本身就是 `rgb(...)`），属既有缺陷，只记录不修。
- **A/B/C 规模**（文件数 / 风险，不估时）：

| 方案 | 代码文件 | 文档 | 风险 |
|---|---|---|---|
| A 不换肤 | 0 | 0 | 无；差距 4 类 token 级 + 全部密度/结构级保留 |
| B 仅 Studio 作用域 | 2（`theme.css`、`agentWorkspaceLayout.tsx`）；加字体 +2（`font.css`、`markdownPromptEditor.tsx`）+ 字体文件/依赖；处理 portal +1（`header.tsx`） | 3（`DESIGN_SYSTEM.md`、`admin-web-design.mdc` 的「紫色只用于主按钮与焦点」例外、`CURRENT_STATE.md` 里「颜色/字体仍以 V3 token 为准」） | 中：portal 外泄、双皮肤并存、预设在 Studio 失效、17 个未定义 token |
| C 全局换肤 | `theme.css` 94 个值 + 8 个预设块 + 10 处字面色；若砍预设再加 `preferences.ts`、`adminPreferencesStore.ts`、`header.tsx`、`layout.ts`×3；字体 `font.css` | ≥5 | 高：86 个文件 / 1432 处 token 用法全部变色，需逐页目检（全部后台路由 × 亮/暗）；表格 hover/行线是字面色；v4 对表格、表单密集页没有设计；测试抓不到 |

### Q6 PNG 基线与 CI

- 全仓**没有**像素对比：`rg toHaveScreenshot|toMatchSnapshot|pixelmatch|snapshotDir|updateSnapshots` 在 `e2e/`、各 playwright 配置、`package.json`、`.github/` 均 0 命中。所有 PNG 都是「只产出、不比较」。
- 被提交进仓库的 11 张 `e2e/artifacts/*.png`（工作区开工时就已是 modified）由 `test:e2e:mock` 的 4 个 spec 写出：`04`（`agent-console-v2-mobile/desktop`、`studio-build-default`、`studio-build-capabilities-tools`）、`05`（`model-entries-{1440,1024,390}`）、`06`（`agent-config-pr4-models`）、`08`（`agent-debug-pr5-{390,1024,1440}`）。它们每次跑 mock E2E 都会被覆盖，所以在不同机器上 git 里常年是 modified。
- Gate 2：`playwright.gate2-shots.config.ts` 跑 `e2e/gate2-v3-shots.mock.spec.ts`，写到 `apps/admin-web/tmp/design-v3/after/`（`.gitignore` 的 `tmp/` 忽略，不进仓库）；CI 的 `Upload Gate 2 V3 artifacts` 步骤把它作为 artifact `admin-web-gate2-v3-shots` 上传，仅供人工看图。该 spec 把 localStorage 里 `primaryColor` 固定为 `'purple'`（`:118`），没有颜色/字体断言。
- P0 截图（`99-p0-screenshots.mock.spec.ts`）不在 CI 里，只在本地用 `playwright.p0-shots.config.ts` 跑。
- 「基线怎么更新」：不存在基线更新流程。换肤后要么重跑 `test:e2e:mock` 覆盖那 11 张并提交一次（只会让 Studio 相关的 `studio-build-*`、`agent-console-v2-*` 有实质变化，其余是机器噪声），要么不提交。
- 对 `.github/workflows` 的影响：无需修改——换肤文件全在 `apps/admin-web/**`，已在触发 paths 内；未引入新命令、新产物路径。唯一间接影响：自托管字体会改变 CI 上 Gate 2 artifact 里的字体渲染。

### Q7 渲染差距（实测）

方法：一次性 Playwright 脚本（`%TEMP%\v4-research\shots.mjs`，复用 `loginWithMocks` 的 mock API），Chromium，视口 1440×900 与 390×844；原型打开本地 `prototype.html`，当前页跑 `vite preview` + mock。截图只留路径：

- 原型：`%TEMP%\v4-research\shots\proto-{build,runs,versions}-{1440,390}.png`、`proto-default-overlay-390.png`
- 当前：`shots\cur-{build,runs,versions}-{1440,390}.png`、`cur-build-playground-{1440,390}.png`、`cur-versions-k14-revision-expanded-{1440,390}.png`（刀 14）、`cur-versions-k15-workingcopy-expanded-{1440,390}.png`（刀 15）
- 数值：`shots\metrics.json`

注意：**原型 390 宽不是响应式**（内容被裁切），所以没有 390 的 v4 规格可对照；390 的对比只能当「当前移动态是否会被换肤弄坏」的参考。

| # | 位置 | v4 | 当前 | 级别 |
|---|---|---|---|---|
| 1 | 顶栏 Publish | 墨黑底 #18181b 白字 | 紫 `rgb(93 80 199)`，32px 高 | token |
| 2 | 编辑器 Save / 发送钮 | 黑色圆角方钮；无 Save | 紫淡 disabled Save；紫淡发送钮 | token（Save 本身是结构） |
| 3 | 左栏背景与选中 | #f7f7f8 / 选中 #e4e4e7 | #fafafb（card-muted）/ 选中 `232 231 237`（偏紫 250°） | token（ΔE 1.8） |
| 4 | 左栏 agent 圆点 | 灰点，live 深灰 | 绿点（success） | token |
| 5 | Playground agent 头像 | 灰底字母「A」小圆 | `--accent-muted` 紫淡底 + `text-primary` 图标 | token |
| 6 | 状态 / 来源徽章 | `ok` 绿 tint、`error` 红 tint，11px，圆角 4 | `Preview` 蓝 info、`Active` 绿、`live` 灰描边 | token（圆角 4 违反 V3 圆角档，属 token 体系） |
| 7 | 字体 | IBM Plex Sans 13.5px / Plex Mono 12.5px | Segoe UI / Consolas，Studio 内 text-sm 13–14px | token（含字号档变化） |
| 8 | 焦点环 | #52525b 中性 | 紫 45% | token |
| 9 | 标题信息带 | h1 20px / 650 / -0.6 + 一行描述，tabs 上下 9/10px | 16px / 600 + `code` + Active 徽章 + 时间一行，tabs 34px 高 | 密度（也有结构成分） |
| 10 | 顶栏 | 44px：品牌 / 面包屑 / `Draft·v12` pill / 文字 Playground / Publish | 44px：同位置 + `Saved` pill + 边框图标按钮 + **账户菜单**（刀 16） | 结构（账户菜单 v4 没有） |
| 11 | Build 的 Model | 一个 39.6px select | 链摘要行（CLI / KEY 双链，可进 `?cap=models`） | 结构 |
| 12 | Build 的编辑器 | 行号灰、无工具栏，12.5px/20.6px | CodeMirror 13px/25px，带 Find / Save 工具栏 / 字数 / Advanced | 结构 + 密度 |
| 13 | Capabilities | Tools / Knowledge / Memory 三行 41px | Tools·Skills·MCP / Knowledge / Memory(Future) 三行 | 基本对齐（密度差 ≈ 4px） |
| 14 | Playground 头 | `Playground | Chat·Trace | Reset` | `Chat·This run | API key chip | New preview` + 运行摘要 + `View this run` | 结构 |
| 15 | Runs | 单列 3 张卡片：`#id` + ok/error + 右侧耗时/tok | 左列表 + 右侧详情两栏，列表里是来源徽章 + 时间 + title | 结构（v4 稿里没有详情面板） |
| 16 | Versions 行 | 3 行：`v12 Draft editing` / `v11 Published live` / `v10`，无按钮 | Working copy + `r2 live` + `r1`，行内 View / Restore / Set live + 虚线说明框 | 结构（功能比 v4 多） |
| 17 | Versions 展开（刀 14 / 15） | 无对应稿 | 快照摘要 + 红/绿 diff 块（`danger-muted` / `success-muted`）+ 对比切换 | 结构；仅 diff 块红绿色是 token 级 |
| 18 | 390 宽 | 原型被裁切（无规格） | 顶栏图标化、单列、Model 行不折行 | — |

结论：18 行里 token 级 8 行（1–8），属换肤范围；其余是密度或结构，换皮后差距仍在，需要另开密度/结构刀。

### 决策题（需用户拍板）

1. **换肤范围**
   - A 不换：成本 0，Studio 继续紫主色；与 v4 稿持续有 4 类色/字差距。
   - B 仅 Studio 作用域（推荐）：约 2–4 个代码文件 + 3 份文档；V3 其余页不动；代价是双皮肤并存，portal 弹层要另决（见题 6）。
   - C 全局：约 12–15 个文件 + ≥5 份文档，全站 86 个文件目检；与「V3 现行 SoT」冲突，需要先正式改 SoT。
2. **主色预设的去留**
   - 保留，Studio 内忽略预设：改动最小；Studio 账户菜单里的「主色」选项会无效，需要在 Studio 内隐藏或加说明（多 1 处文案）。
   - 全局下线预设（只留 purple 或中性）：删 `theme.css` 8 块 + `preferences.ts` / store / `header.tsx` / `layout.ts`×3，旧 localStorage 值靠 `pickEnum` 回落；属 C 级动作。
   - 新增第 5 个「中性（墨）」预设并作为 Studio 默认：多 2 个 `theme.css` 块，用户可切回彩色；但「Studio 主按钮 = 墨」不再是强制，而是偏好。
3. **是否引入 IBM Plex**
   - 不引入：零成本，Windows 仍 Segoe UI；v4 的字体观感差距保留。
   - 自托管 Plex Sans（latin）+ Plex Mono，仅 Studio：约 44–58 KB，改 `font.css`、`markdownPromptEditor.tsx`、可能加依赖/字体文件；必须补 CJK 兜底，390 顶栏要复测，等宽单元格 +9%。
   - 全局引入：同上，且影响所有表格列宽，需全站复测。
4. **暗色怎么处理**
   - 只做亮色，Studio 暗色沿用 V3 暗色值（作用域块只写 `:not(.dark)`）：最省，但暗色下 Studio 会残留紫主色，和亮色不一致。
   - 反相 zinc 暗色（本表已试算，`muted on active` 4.07 需微调）：多约 30 个暗色值，需看图验收；v4 无设计，等于新设计。
   - 暂时让 Studio 暗色回退成 V3 全套并禁用作用域：最安全，但「换肤」只在亮色成立。
5. **截图基线更新**
   - 不提交重生成的 PNG：零噪声；`e2e/artifacts` 与新皮肤不一致。
   - 换肤那一刀只提交 `studio-build-*` 与 `agent-console-v2-*` 4 张，其余不动：diff 可审，但另外 7 张继续「modified 常驻」。
   - 把 11 张全部重生成提交：仓库里的图一致，但会带入本机字体差异的噪声。
6. **逃出作用域的弹层**（`UserMenu` 弹层、行菜单、toast）
   - 接受保持 V3 皮肤：0 个额外文件。
   - 作用域上移到 `html[data-skin]`：覆盖全部 portal，需 Studio 布局设/清属性。
   - 在 `header.tsx` portal 容器上加 scope class：多改 1 个共享文件，toast 仍不覆盖。

### 拆刀顺序（仅建议，B 路线）

- **刀 17a 作用域 + 主色/中性色**：`theme.css` 加 `.studio-v4` / `.dark .studio-v4`（先只写 30 个有值的，其余沿用 V3 并目检），`agentWorkspaceLayout.tsx` 根元素加 class；同刀处理预设在 Studio 内的呈现（题 2）。验收：Q2 表里 8 个不过项在 Studio 内全部 ≥4.5（改值修正，不照抄原型）；`--ring` 在 Studio 内 ≥3:1；V3 其他页截图不变；亮/暗各看 Build / Runs / Versions（含刀 14/15 展开）1440 与 390；mock e2e 全绿。
- **刀 17b 弹层归属**：按题 6 的决定处理 `UserMenu` 弹层 / 行菜单 / toast。验收：Studio 内打开账户菜单、外观抽屉、退出确认，颜色与 Studio 一致（或明确保留 V3 并记录）。
- **刀 17c 字体（可选）**：自托管 Plex latin + Mono、补 CJK 兜底、`markdownPromptEditor.tsx` 同步；`index.html` preload。验收：390 顶栏无溢出（含 dirty）、Runs/Versions 行不新增折行、`font-mono` 单元格不破版、本地与 CI 截图字体一致。
- **刀 17d 密度/结构（另议，不属换肤）**：标题信息带、Playground 头、Runs 卡片密度；其中圆角 4/5、字号 13.5/12.5/11/10.5 要先改 V3 档位规则再动。
- 每刀同步文档：`DESIGN_SYSTEM.md`、`admin-web-design.mdc`（紫色/圆角例外）、`CURRENT_STATE.md`。

### 与指令不一致 / 数据缺口

- **ui-ux-pro-max 检索脚本未运行**：本机没有 `python` / `py`，只读了该 Skill 的 `SKILL.md` 规则表（对比度 4.5:1、非文本 3:1、灰字叠灰底反模式）用于判断；未执行 `--design-system`，未写任何文件。
- Q2 的 `--ok`/`--warn` 按「状态文字」口径算；原型实际不拿它们当文字用，所以这两项不是原型缺陷，只是**不能被当文字色引入 Studio**。
- Q5 的 token 类计数是正则近似；与调研中间稿的 27 文件 / 778 处口径不同（中间稿含共享组件），此处按上表口径重算。
- 原型 390 不是响应式，没有移动规格；Q7 的 390 只用于回归参考。
- Q7 的 Versions 展开态只截了「刀 14 修订展开」和「刀 15 工作副本展开」各一张，v4 对这两种状态没有稿，全部归结构级。
- 字体宽度用 Google Fonts 版 Plex/Inter 的 canvas 测量，Segoe UI / Consolas 取本机（Windows）系统字体；macOS / Linux 的基线不同。
- 开工时 `git status` 就有 11 张 `e2e/artifacts/*.png` 为 modified（非本任务所改，未恢复，也未触碰）；本任务新增的写入只有本节。
- 顺带发现但**未修**：`markdownPromptEditor.tsx:188` 的无效 `rgb(var(--warning-muted))`；`agentAiPreviewChart.tsx` 兜底色与 `theme.css` 漂移；`CURRENT_STATE` 里 Playground「约 340」与代码 368 不一致；暗色 `oneDark` 固定色板。

## 27. 刀 17a/17b 记录（Studio 亮色 token 级换肤 + 弹层归属）

决策（用户拍板，执行中未改）：范围 B（仅 Studio `/agent/:id/**`）；主色预设保留、Studio 亮色内忽略并在外观抽屉里加说明；不引入 IBM Plex（不动 `font.css`、`markdownPromptEditor.tsx`）；只做亮色，Studio 暗色保持 V3；截图 PNG 不提交；弹层归属在 `header.tsx` 的 portal 容器加 scope class，Toaster 与行菜单不处理。取值依据 §26 Q1/Q2/Q3/Q5。

### 落地

- `theme.css`：新增 `:root:not(.dark) .studio-skin-v4`（暗色确认为 `html.dark`，见 `preferences.ts` `applyPreferencesToDocument`）。覆盖 `--primary`（24 24 27）/`--primary-foreground`、`--foreground`、`--sidebar-foreground`（63 63 70）、`--muted-foreground`（82 82 91，zinc-600）、`--border`/`--input`（212 212 216）、`--border-subtle`（228 228 231）、`--navigation-active`/`--sidebar-accent`（228 228 231）、`--accent`/`--accent-muted`（244 244 245）、`--accent-foreground`（24 24 27）、`--ring`（`rgb(82 82 91)`，完整颜色）。完整取值与对比度表见 `DESIGN_SYSTEM.md` §2.1。不覆盖：状态色及其 muted、info、chart、popover*、secondary*、header-background、阴影、背景/卡片面。`theme.css` 已有的 10 处字面色未动。
- `agentWorkspaceLayout.tsx`：文件内常量 `STUDIO_SKIN_CLASS = 'studio-skin-v4'`（不导出，避免 `only-export-components`），挂在 Studio 根 div，并作为 `skinClassName` 传给 `UserMenu`。`unsavedDialog`（`useUnsavedChangesGuard` 的离开确认）原本在根 div 外，现挪进根 div 内（`FormDialog` 是 `fixed`，不影响布局），否则「放弃并离开」仍是紫。
- `header.tsx`：`UserMenu` 增可选 `skinClassName`；有值时 portal 内容包一层 `<div class="contents {skinClassName}">`，没有时不多包 DOM（全局 Header 渲染结构不变）。同一个值派生 `studioSkin` 传给 `AppearanceDrawer`，经 `PreferenceOptionGroup` 新增的可选 `hint` 在「主色」组下显示一行说明（`data-testid="appearance-primary-studio-note"`）；全局 Header 不显示。
- i18n：`layout.preferences.primaryColor.studioNote`（zh-CN / en-US / ja-JP）。
- e2e `04` 新增 8 例（英文断言，`getComputedStyle`；WCAG 比值函数写在 spec 内）：亮色 Publish 墨色且预设设为 green 后仍是墨色；green 预设下 Agents 列表主按钮是绿（预设在 Studio 外照常）；默认预设下 Agents 列表主按钮仍是 V3 紫 `rgb(93, 80, 199)`；暗色 Studio Publish 等于改动前 HEAD 的值 `rgb(151, 140, 232)`，且作用域元素上的 token 与 `html` 完全一致；4 个文字对比组合（选中左栏项上、hover 左栏项上、未选中 Tab、字段占位文字）≥4.5；Tab 聚焦 Publish 的 outline 色 `rgb(82, 82, 91)` 对顶栏底 ≥3；Studio 的账户菜单 / 退出确认 / 外观抽屉为墨色，Agents 列表同样弹层仍为紫；外观抽屉在 Studio 内可见说明、在 Agents 列表里没有。原有 46 例断言未改。

### 验收

- [x] Studio 亮色主按钮、Tab 下划线、发送钮、用户气泡、弹层确认钮均为墨色；预设（green）在 Studio 亮色内不改变这些
- [x] Studio 暗色逐像素等同改动前（见下，含噪声说明）；非 Studio 页面等同改动前
- [x] 弹层归属：账户菜单、退出确认、外观抽屉、离开确认在 Studio 亮色内是墨色；Agents 列表同样弹层仍是紫
- [x] 文字对比度见 `DESIGN_SYSTEM.md` §2.1；焦点环 7.73:1
- [x] `pnpm run build`、本刀改动文件 eslint、`test:e2e:mock` 全量 54 例（46 原有 + 8 新增）通过

像素比较（一次性脚本与截图在 `%TEMP%\v4-17\`，不入库；1440×900 与 390×844 × 亮/暗，Agents 列表（含账户菜单、外观抽屉）、Prompt 模板、Studio Build / Runs / Versions（含刀 14 修订展开、刀 15 工作副本展开）/ 账户菜单 / 退出确认 / 外观抽屉）：渲染本身有与改动无关的抖动（基线对基线也不为 0：圆角四角几十像素、Agents 列表 390 宽的竖排「Active」文字、Playground 头部几块），所以对「改动前」「改动后」各截多次，取各对之间的最小差异像素数。

- 非 Studio（Agents 列表、Prompt 模板，亮 / 暗 × 1440 / 390）：最小差异 **0**（全部）。
- Studio 暗色（Build、Runs、Versions、k14、k15、账户菜单、退出确认，各 1440 / 390）：最小差异 **0**，只有 `studio-build-390-dark` 为 9 像素（落在基线对基线同样出现的角落抖动里）。
- Studio 暗色外观抽屉：**不为 0**（48,926 / 34,705 像素）——这是需求本身：抽屉在 Studio 内要多一行说明（暗色下同样显示，且文案写明暗色仍生效），内容整体下移一行。除这一行及其下移外无其它差异。
- Studio 亮色：按预期大幅变化（数万～十万像素量级）。

目检结论（逐张看过 1440 / 390 的 Build、Runs、Versions 及展开态）：

- `text-primary` 的链接与强调变成墨色后，与正文**仍能区分但变弱**：只靠字重 / 下划线 / 箭头 / 所处位置，不再有颜色提示。这是代价，不是缺陷。
- `Save` 禁用态（墨色 + opacity）是灰、dirty 态是黑，可区分；状态徽章与 diff 红 / 绿块沿用 V3 语义色，在中性灰界面里更突出，整体仍协调。

### 仍差 / 取舍

- 边框线：`--border`/`--input` 取 v4 `--line-strong`（212 212 216，对白 1.48）而不是 `--line`（228 228 231，1.27）：后者比 V3 的 1.31 还低，不满足「持平或更好」。代价是分割线比 v4 原型略重；`--border-subtle` 取 `--line`。
- `--muted-foreground` 取 zinc-600（82 82 91）比 v4 的 `#71717a` 深一档（zinc 色阶里只有这一档过 4.5），次级文字与正文的层次差比 v4 原型小。
- Playground composer 占位文字是浏览器默认色（随 `text-admin` 取约 54%），Studio 亮色 3.40:1（V3 约 3.5:1），不是 token，改它要动 `agentAiPreviewChat.tsx`（并会改变暗色渲染），不在本刀；e2e 的占位文字断言取的是 `adminFieldClass` 字段（Advanced 里的 Temperature）。
- 不在作用域内、仍是 V3 皮肤：`sonner` Toaster（Studio 里 Publish / Save / Versions 的 Restore 与 Set live / 配置页保存等一系列 `toast.*`，见 `agentWorkspaceLayout.tsx`、`agentAiPromptPanel.tsx`、`AgentStudioVersionsPane.tsx` 等）；`DataTableRowActions` 行菜单——Studio 内目前没有触发它的位置（仅 Agents 列表与平台「模型通道」页使用）。
- `theme.css` 的字面色（工作面外框 `rgb(222 223 228)`、表格行线 / hover 等）在 Studio 里仍是 V3 值；本刀没发现视觉上违和的位置，未动。
- 不改字体、圆角档、字号档；v4 稿的 4px / 5px 圆角、13.5 / 12.5 / 11px 字号没有引入。
- `chart-1..4` 与 `agentAiPreviewChart.tsx` 兜底色的既有漂移、§26 记的 4 个「顺带发现」问题均未处理。
- 本机 `vite preview` 有另一个进程（端口 4199）占着该项目的命令锁，`pnpm run test:e2e:mock` 的 `webServer` 起不来；验证时用 `%TEMP%` 下的配置副本（仅加 `--bypass-lock`、绝对 testDir）跑同一套 spec，仓库里的配置未改。

## 28. 刀 18 记录（Studio 亮色占位文字对比度 + 全局退出守卫）

基线 commit `0c55fd53`。不改 Java、不改文案（只复用 `common:unsavedChanges.*`，无新 i18n key）。

### 子任务 1：占位文字

- 在 Studio 路由全集（Build、config/models|prompt|knowledge|tools、Runs、Settings、Versions、Contents、Files、Theme；亮 / 暗各一遍）里枚举所有带 `placeholder` 的 `input`/`textarea`，读 `getComputedStyle(el, '::placeholder').color` 并按有效背景合成后算 WCAG 比值。结果：`adminFieldClass` 字段（Advanced 的 Temperature、模板名、Settings 的域名等）本就是 `placeholder:text-admin-muted`；只有 Playground composer 没有占位色类，走 Tailwind preflight 的 `currentColor` 50%。
- 改动：`theme.css` 在 `.studio-skin-v4` 块后追加 `:root:not(.dark) .studio-skin-v4 :is(input, textarea)::placeholder { color: rgb(var(--muted-foreground)); }`。无字面色，没动 `font.css`、`markdownPromptEditor.tsx`、`agentAiPreviewChat.tsx`。`--muted-foreground`（82 82 91）对白 7.73，不需要比正文更淡的专门取值。

| 位置（亮色 Studio） | 前景 on 背景 | 改前 | 改后 |
|---|---|---|---|
| Playground composer（11 个 Studio 页面里同一个元素） | 139 139 141 → 82 82 91，on 255 255 255 | 3.40 | 7.73 |
| Advanced 的 Temperature / 模板名 / Settings 域名 等 `adminFieldClass` 字段（8 处） | 82 82 91 on 255 255 255 | 7.73 | 7.73（未变） |
| Playground composer（暗色 Studio） | 130 132 137 on 24 26 33 | 4.64 | 4.64（未变，raw `oklab(0.946474 0.00051567 -0.00542253 / 0.5)`） |
| `adminFieldClass` 字段（暗色 Studio） | 148 150 162 on 24 26 33 | 5.91 | 5.91（未变） |
| CodeMirror `.cm-placeholder`（Instructions 清空后；**未处理**） | 136 136 136（#888）on 250 250 251 | 3.40 | 3.40 |
| 同上，暗色（**未处理**） | 136 136 136 on 42 49 61 | 3.69 | 3.69 |

枚举脚本（临时探针，已删）前后各跑一次：亮色 19 行里 11 行变化（全是 composer），暗色 19 行 0 行变化。

### 子任务 2：全局退出守卫

- `UserMenu`（`header.tsx`）：`unsavedDirty` 改为可选且无默认值；组件内用 `useSyncExternalStore(subscribeUnsavedDirty, getUnsavedDirtySnapshot, () => false)` 取 store 值，`unsavedDirty = prop ?? storeDirty`。其余（文案、对话框、按钮）不变。
- 引用方核对：`UserMenu` 只有两处引用。(1) `header.tsx:64` 全局 Header，`<UserMenu />` 不传 → 用 store 值；(2) `agentWorkspaceLayout.tsx:285`，传 `hasUnsaved`，而 `hasUnsaved` 就是 `useUnsavedChangesGuard()` 里同一个 store 的 `when` → 值恒等。两处不会同时存在：`layouts/index.tsx` 在 Studio 路径下不渲染 `<Header />`（`studio ? null : <Header />`）。不会双份对话框：退出确认只由 `UserMenu` 渲染；`useUnsavedChangesGuard` 的离开对话框只在 router blocker 触发时出现，而 blocker 对跳转 `/login` 一律放行。Studio 内多一个订阅（layout 与 `UserMenu` 各一个）是同一 store 的廉价监听。
- dirty store 登记核对：`useUnsavedDirtyKey` 只有 `agentAiPromptPanel`（`agent-prompt-{id}`）、`agentAiRuntimePanel`（skills / mcp）、`agentAiChainPresetSection`（chain）三处。非 Studio 路由里实际渲染这些面板的只有 `/ai/prompts`（`promptsPage.tsx` → `AgentAiPromptPanel`）；e2e 即用该页制造 dirty。`agentPages.tsx` 里的 `AgentPromptPage` / `AgentRuntimePage` 在 `adminRoutes.tsx` 没有被路由引用。
- 非 Studio 页面没有调用 `useUnsavedChangesGuard`：这些页面上 `UserMenu` 的退出确认是唯一拦截点；刷新 / 关页的 `beforeunload` 与路由内跳转拦截不会在该页生效。这是现状，本刀不扩。

### 测试（`e2e/04-agent-console-v2.mock.spec.ts`，未新建文件）

- 新增 6 例：Studio 亮色 composer 占位色 = `82,82,91`、对白 ≥4.5；Studio 暗色 composer 占位 raw 色与合成色等于改前基线；非 Studio（`/ai/prompts`）亮色占位仍是 V3 `105,107,118` 且不在 `.studio-skin-v4` 内；非 Studio 页有 dirty → 退出出现「Unsaved changes」，Keep editing 不登出且草稿还在；Discard and leave 登出到 `/login`；无 dirty 仍是普通退出确认且能登出。
- 红绿验证：把 `header.tsx` 的守卫改动暂时还原重建后，两个 dirty 用例失败、无 dirty 用例通过；composer 亮色用例的改前值即上表 3.40。
- 原有的「Advanced 字段占位 ≥4.5」断言未改，仅更新了其注释（composer 不再是「不在范围」）。

### 仍差 / 取舍

- CodeMirror 占位文字（#888，亮 3.40 / 暗 3.69）不达标；改它要动 `markdownPromptEditor.tsx` 的 `EditorView.theme`，按旧决定未动。
- 非 Studio 页面里没有登记进 dirty store 的草稿（例如各 `FormDialog` 表单、`/ai/*` 其它页面的行内编辑）退出时仍直接丢——本刀只核对了已登记的三处面板，未扩。
- 开工时 `git status` 已有 11 张 `e2e/artifacts/*.png` 为 modified，另有若干 `services/website-services/admin/src/test/**` 文件被其它进程修改；均非本任务所改，未触碰。

## 29. 刀 19 记录（Studio 17d：标题带 / Playground 头 / Runs 密度）

基线 commit `ab8b97bc`（刀 18 已提交）。只改结构与密度，不改 API / 类型 / i18n key（live chip 复用 `aiWorkspace.runMeta.bundleLive` 与 `studio.versions.workingCopyNeverPublished`；「新预览」图标按钮复用 `aiWorkspace.preview.conversation.new` 作 `aria-label`/`title`），无新档位。

### 现状 → 目标（截图在 `%TEMP%\k19-shots\`，不入库；`before-*` / `after-*`，亮暗各一套，`*-1440|1024|390.png`）

| 位置 | 现状 | 改动 |
|---|---|---|
| 标题带 `agentWorkspaceLayout` | 名称后跟「code · 状态 · 更新时间」一团；live 版本不可见；草稿态藏在顶栏；390 下 Tab 高约 30、宽 <44 | 一行：名称 · 状态 · live chip（`studio-live-chip`）· 草稿态；code/更新时间 ≥sm `ml-auto`；<sm Tab `min-h-11 min-w-11`。草稿态从顶栏移入带内（同一元素，仅换位置；顶栏 390 高仍 44，原用例通过） |
| Playground 头 | 文本按钮「New preview」挤占，模型行被截成 `API key openai:gp…`；用量行与「View this run」因 flex-wrap 掉成 3 行；<sm 触控 ~26/32 | 「新预览」图标化（w-8，<sm 44）；<sm 头高 48，Chat/This run 40 高、收起 44；用量 `flex-1` + 入口同排，<sm `min-h-11`；模型行加 `title` |
| Runs 卡片 / 详情 | 卡片 `px-3.5 py-3 gap-1.5` ≈ 64px、间距 8；归属行排在用量下面；助手气泡限 78% 宽把 5 行元信息挤窄；390 详情头里「#101 Preview」被「Open playground」压住 | 卡片 `px-3 py-2 gap-1` ≈ 54px、间距 6；归属 chip 与用量同行且在前；其余 skills / 模型 / 模式并成一个换行流；助手气泡在 Studio 下放宽到整列；详情头徽章组 `basis-24` 不够就整组换行；<sm 返回 / Open playground / 分页 `min-h-11` |

### 三断点检查（亮 + 暗，探针 + 04 spec 新例）

- 1440×900 / 1024×768 / 390×844：`documentElement.scrollWidth <= clientWidth`（三断点三视图均通过）。
- <sm 触控：标题带 4 个 Tab、Playground 头「新预览」「收起」、Runs 卡片、详情「Open playground」均 ≥44×44（spec 断言）。
- 键盘焦点：「This run」→ Tab → 「新预览」命中 `:focus-visible` 且有 outline / box-shadow（spec 断言）。

### 测试

`e2e/04-agent-console-v2.mock.spec.ts` 新增 1 例（`Studio 17d density …`，未新建文件）：live chip 文案、草稿态在带内不在顶栏、三断点无横向溢出、<sm 触控 ≥44、新预览有名称与焦点环、卡片高 ≤58、归属在用量前同行/上方、详情头无压盖。`pnpm run build` 通过；`pnpm run test:e2e:mock` 61 个全过；本次改动文件的 ESLint 剩余 5 条与 HEAD 逐条相同（`agentAiPreviewChat` 的 `react-hooks/set-state-in-effect`×2、`react-hooks/refs`×2，`agentAiRunMeta` 的 `react-refresh/only-export-components`），非本刀引入。

### 待决 / 未覆盖

- 顶栏（`header` 44 高）里的头像按钮来自共享 `UserMenu`（`header.tsx`，与全局 Header 共用），<sm 约 32px，未达 44；顶栏高度被刀 16 的用例钉在 44，不在本刀三处范围，未动。要达标需放宽顶栏高度或放大头像触控区，属于改全局壳层的决定。
- 390 下 Playground 头的模型行仍会被截断（`API key openai:gpt…`，已加 `title`）：控件占满 44px 触控后水平空间不够，要完整展示需要把模型行折到第二行（头高再 +16）或隐藏模式 chip。
- 其它仍使用 `rounded-sm` / `rounded`（4px）的存量元素（如左栏、Tab 以外的零散 chip）未在本刀处理，只顺手改了本刀触到的几处。

## 30. 刀 20 记录（Studio 收尾债：头像触控区 / CodeMirror 占位对比度 / 无效颜色 / 文档漂移）

基线 `89202604`（刀 19 之后）。只做下面 4 件；§26「顺带发现」里的 Toaster / 行菜单 / `font.css` / 其它 4px 圆角 / 暗色 Studio 皮肤 / `agentAiPreviewChart.tsx` 兜底色 / Studio 外 dirty 登记均未碰。没有 API / 类型 / i18n 变化。

### 1. 头像触控区（`header.tsx` 的 `UserMenu` 触发钮）

- 做法：伪元素扩点击区，不放大按钮本体。触发钮加 `relative`，`max-sm:before:absolute max-sm:before:inset-x-0 max-sm:before:top-1/2 max-sm:before:h-11 max-sm:before:-translate-y-1/2`。选伪元素而不是 `min-h-11` + 负 margin，是因为本体带 hover 底和 `admin-focus-ring`（outline），放大本体会让它们跟着变大，等于改视觉；伪元素只参与命中。≥sm 不生效。
- 取舍：横向没扩（Studio compact 按钮 52 宽、全局 Header ≥120 宽，本来就 ≥44）。
- 引用方：`UserMenu` 两处（全局 `Header`、Studio 顶栏），都吃到这条。390 宽实测（`elementFromPoint` 逐像素扫按钮中心的命中范围）：

| 位置（390 宽） | 改前 按钮框 → 命中区 | 改后 按钮框 → 命中区 | 顶栏高 | 同排按钮 |
|---|---|---|---|---|
| Studio 顶栏 | 52×32 → 52×32 | 52×32 → 52×44 | 44 → 44 | Open playground（x 207）/ Publish（x 253，宽 62）位置、尺寸不变，中心点仍命中自己 |
| 全局 Header | 151×36 → ≥121×36（扫描上限 60/侧，非实际宽） | 151×36 → 宽不变 ×44 | 53 → 53（52 + 边框） | 只有汉堡 / 品牌，不变 |

- 按钮本体 28px 头像、32/36 高、hover 底、焦点环与改前一致；`docOverflow` 0。

### 2. CodeMirror 占位文字（`markdownPromptEditor.tsx`）

实际背景用浏览器合成（逐层沿祖先合成到不透明），不凭 token 猜：

- 亮色：`.cm-placeholder` 在活动行里，底是 `.cm-activeLine` 的 `--card-muted`（250 250 251；Studio 内也是它，作用域未覆盖 `--card-muted`）。
- 暗色：`oneDark` 把 `.cm-editor` 底定成 `#282c34`（40 44 52），本文件写的 `backgroundColor: transparent` 被它压过；活动行是 oneDark 的 `rgba(102,153,255,.043)`，叠出 ≈42 49 61。本文件的 `.cm-activeLine: card-muted` 在暗色同样被 oneDark 压过。原因：theme compartment 排在基础 `EditorView.theme` 之前，同权重下前者优先。

| 位置 | 前景 on 底 | 改前 | 改后 |
|---|---|---|---|
| 亮色，非 Studio（`/ai/prompts`） | #888 → `--muted-foreground` V3 105 107 118，on 250 250 251 | 3.40 | **5.08**（on 白 5.30） |
| 亮色，Studio | #888 → `--muted-foreground` Studio 82 82 91，on 250 250 251 | 3.40 | **7.41** |
| 暗色（Studio 与非 Studio 同） | #888 → `--sidebar-foreground` 196 198 208，on ≈42 49 61 | 3.69 | **7.68** |

- 非 Studio 亮色用现成的 `--muted-foreground` 就够（最坏底 5.08），所以没有换更深的 token。
- 暗色**不能**用 `--muted-foreground`（148 150 162）：对叠了活动行的底只有 **4.45**（对不叠的 `#282c34` 是 4.76），差 0.05。改取现成 token 里更亮的一档 `--sidebar-foreground`；没有写新字面色。放进 `buildThemeExtensions(isDark)` 的 dark 分支（`[oneDark, darkPlaceholderTheme]`），不新增 Compartment。其它编辑器行为不动。

### 3. 无效颜色（`markdownPromptEditor.tsx` 查找命中底色）

- 真实格式：`--warning-muted` 是**完整颜色**，不是 RGB 三元组：亮 `rgb(254 243 199)`、暗 `rgb(251 191 36 / 0.16)`（`theme.css` 55 / 133）。项目里其它引用：Tailwind `bg-warning-muted`（`--color-warning-muted: var(--warning-muted)`）与 `@utility bg-admin-warning-muted`（`background-color: var(--warning-muted)`），都是直接 `var(--warning-muted)`。`rgb(var(--warning-muted))` 展开成 `rgb(rgb(...))`，声明无效被浏览器丢弃。
- 改成 `backgroundColor: 'var(--warning-muted)'`（`.cm-searchMatch`）。同处的 `.cm-searchMatch-selected` 是 `rgb(var(--warning) / 0.35)`，`--warning` 是三元组，本来就有效，不动。
- 原来就是「没生效」：Instructions 里 Ctrl+F 搜 `a`，实测命中（非选中）的计算底色：

| 主题 | 改前 | 改后 | 变化 |
|---|---|---|---|
| 亮色 | `rgba(0,0,0,0)`（**没有任何底色**，只有选中那一处有 35% 棕） | `rgb(254, 243, 199)`（= `--warning-muted`） | **可见变化**：所有命中现在有一层米黄底；文字 `rgb(24 24 27)` 对它 15.9，可读 |
| 暗色 | `rgba(114,161,255,.35)` + 1px 蓝描边（oneDark 自带） | 同左，不变 | **无变化**：oneDark 在 compartment 里排在本文件主题之前，命中色（含选中）仍用它自己的蓝；本文件那条规则在暗色下依旧被压过。没有为此改优先级（超出本刀，且会改暗色编辑器观感） |

- 截图（一次性探针截的，不入库、已删）：改前亮色只有选中的那一处有棕色底；改后亮色所有命中有米黄底、选中为棕色；暗色是 oneDark 的蓝色命中，文字清晰。亮、暗均可读。

### 4. 文档漂移

- `CURRENT_STATE.md`：Playground「约 340」→「23rem = 368」（在「右栏 Playground（…，常驻挂载，窄屏为覆盖层）」处，措辞是「约 340」，所以 grep 数字 + 汉字不命中词组）。`agentWorkspaceLayout.tsx:279` 注释「避免 340 内 composer 过挤」→「试跑列 23rem（368），避免更窄时 composer 过挤」。§26 那句描述漂移的话是历史记录，未改。

### 测试

`e2e/04-agent-console-v2.mock.spec.ts` 新增 `Studio debt (knife 20)` 一组 6 例（未新建文件）：Studio / 全局 Header 各一例（390 宽：以按钮中心的 44×44 方框八个探测点都命中按钮；按钮框仍 32 / 36 高、头像 28；顶栏高 44 / 53；同排按钮中心仍命中自己）；占位对比度亮 / 暗各一例（Instructions 清空后读 `.cm-placeholder`，Studio 与 `/ai/prompts` 都算，≥4.5；暗色额外钉底色 42 49 61）；查找命中底色亮 / 暗各一例（亮色：非透明且等于 `var(--warning-muted)` 解析值；暗色：非透明）。

- 红绿：把 `header.tsx` 与 `markdownPromptEditor.tsx` 暂时还原，新用例 6 个里 **5 个失败**（Studio / 全局头像命中区；亮 / 暗占位 3.40 / 3.69；亮色命中底色透明），恢复后全过。暗色命中底色那例**不是**回归守卫（oneDark 的蓝色在改前改后都非透明），只防暗色被改成透明。亮色那例若只断言「非透明」也守不住：因此加了「等于 token」这一条。
- `pnpm run build` 通过；本次 4 个改动文件 eslint 0 条；全仓该规则的存量 5 条（`agentAiPreviewChat` 4、`agentAiRunMeta` 1）未变；`pnpm run test:e2e:mock` 67 个全过（61 原有 + 6 新增）。

### 仍差 / 未验证

- 暗色查找命中仍是 oneDark 的蓝，不是 `--warning-muted`（见上）；要让它生效得动 compartment 与基础主题的优先级。
- 暗色占位（196）与正文（236）的层次差小于亮色；`--muted-foreground` 差 0.05 才到 4.5，没有更暗的现成 token 可用。
- 亮色命中底 `254 243 199` 对页面底 `250 250 251` 只有约 1.1:1（非文本对比，装饰性命中色；文字对比 15.9），肉眼偏淡，没有为此换色。
- 390 Studio 顶栏的 Publish（32 高）、Open playground（32 高）等其它按钮 <sm 仍低于 44，不在本刀「头像」范围。
- 没验证：真机触控与非 Chromium 浏览器（伪元素命中是标准行为，但只在 Chromium 下测过）；`themeMode: system` 走系统暗色的路径；zh-CN / ja-JP 下的头像与占位（占位文案不变，颜色与语言无关）；暗色 Studio 的占位截图（只量了数值，未截图）。

## 31. 刀 21 记录（Versions 差异与摘要里把 id 解析成名称）

基线 `8e2f0f98`。只解析展示，不碰后端 / DTO / 契约；「任意两条修订互相对比」不在本刀；live / prev / working 对比切换、Publish / 恢复 / 设为线上的行为、顶栏按钮触控区均未改。没有新增 i18n key。

### 1. 字段 → 列表 → queryKey（全部复用，无新 key）

| 字段 | 名称来源 | queryKey | 启用权限 |
|---|---|---|---|
| `promptTemplateId` | `aiApi.listPromptTemplates` → `name` | `queryKeys.ai.promptTemplates`（复用） | `aiPromptRead` |
| `chainKeyEntryIds` | `aiApi.listModelEntries`（链条目 id 即模型条目 id，同 Build 面板 `entryById`） | `queryKeys.ai.modelEntries`（复用） | `aiModelRead` |
| `chainCliEntryIds` | 同上 | 同上 | 同上 |
| `knowledgeBaseIds` | `aiApi.listAllKnowledgeBases` → `name` | `queryKeys.ai.knowledgeBases`（复用） | `aiKbList` |

- 实现在 `AgentStudioVersionsPane.tsx` 的 `useSnapshotNames()`：三条 `useQuery` 并行，`enabled` 取各自权限，`staleTime` 60s；只被「修订详情」与「工作副本差异」两个展开面板调用，所以 Versions 列表打开时不发这三个请求。解析是 `Map<number, string>` 查表（`toNameMap` / `labelWithId` 在 `AgentStudioVersionDiff.ts`），没有 Helper / Manager。
- 展示文本 `{名称} #id`；查不到 / 无权限 / 列表请求失败 → `#id`，`title` 为 `#id`，不编名称。query 没有全局错误 toast，失败不弹提示、不挡差异。
- 对比仍按 id：`diffSet` 用 `String(id)` 集合，`reordered` 比 `join(',')`，格式化在 diff 之后；同名不同 id 算变更，名称相同的重排仍报 reordered。模板标量由 `diffTemplate` 按 id 判等，名称只用于展示。
- `describeChanges`（设为线上 / 恢复确认框的变化摘要）保持仅数量，仍吃 `NO_NAMES` 默认值。

### 2. 展示位置

`SnapshotSummary`（修订详情与工作副本两处，模板行 + 两条链 + 知识库）与 `DiffGroupView`（模板标量、三个集合的 added / removed chip）。差异里模板空值仍是 `EMPTY_VALUE`。

### 3. 顺带改动

`e2e/mockApi.ts` 的 `load-template` 读请求体 `templateId`（缺省仍为 11，既有用例不变），原来无论请求哪个模板都固定返回 11，造不出「模板 id 变化」的修订。

### 测试

`e2e/04-agent-console-v2.mock.spec.ts` 新增 `Versions name resolution (knife 21)` 7 例（未新建文件）：四字段名称 + `#id` 且确认框仍为数量；同名不同 id 仍为变更、同名重排仍 reordered；模板 / 条目 / 知识库列表各自 500 时仅该字段降级为 `#id`、其它字段保留名称、差异头可见、`[data-sonner-toast]` 为 0；列表中不存在的 id 显示 `#id`；懒加载与并行（打开列表 0/0/0，首次展开 1/1/1 且起始时间差 <500ms，再展开另一修订仍 1/1/1）。刀 14 / 15 原有用例断言未改。

- 红绿：把 `labelWithId` 临时强制成只返回 `#id`，新 7 例全部在名称断言上失败；恢复后全过。
- `pnpm run build` 通过；本次改动文件 eslint 仅剩 `e2e/mockApi.ts` 的 `_snapshot` / `_schema` 两条（HEAD 同有）；`eslint src` 的 9 条 error 全在未改动文件，`agentAiPreviewChat` 4、`agentAiRunMeta` 1 与前刀登记一致，另 `agentAiPromptPanel` 1、`agentPages` 3 非本刀文件；`pnpm run test:e2e:mock` 74 个全过（67 + 7），无 flaky。

### 仍差 / 未验证

- 只支持「当前 live → 工作副本 / 前一修订」的对比，仍不做任意两条修订互比。
- 无对应权限的用户看到的是 `#id`（不会为解析名称去调无权接口）。
- 已删除的模板 / 条目 / 知识库显示 `#id`，不另标「已删除」。
- 没验证：真实后端下三个列表接口的权限 / 分页边界（`listAllKnowledgeBases` 的上限行为按现有接口不变）；zh-CN / ja-JP 文案下的长名称换行；窄屏 390 下很长名称在摘要行（`truncate` + `title`）与 diff chip 里的观感未截图确认。
