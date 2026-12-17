---
artifact_type: IMPLEMENTATION_PLAN
status: CURRENT
owner: admin-web（V5）
last_verified: 2026-12-18
source_of_truth: code（dev）
---

# V5 跟踪（docs/v5-tracking.md）

> V5 设计规范见 [`admin-web/design/v5/`](./admin-web/design/v5/README.md)。本文是 V5 的唯一跟踪源，取代 [`v4-tracking.md`](./v4-tracking.md)（V4 已收尾，只作历史）。
> 状态口径：**未开始 / 进行中 / 已完成 / 已关闭（写原因）**。每完成一项在末尾"执行记录"追加提交号。

## 拍板（2026-12-16）
- 外壳合并，统一叫 Agent Studio；暗色本轮一起做；构建页改成 LobeHub 式文档配置页；字体 Inter + PingFang SC / Noto Sans SC，放弃 IBM Plex。
- 默认：Cmd-K 阶段 1 只做跳转；强调色沿用墨色 primary、蓝色只用于焦点和链接；默认控件高 28；V5 取代 V4。

## 阶段 0 止血（2–3 天）
- [x] 0.1 路由 errorElement + 内容区错误边界 + 中文 ErrorPage（e7250afd）
- [x] 0.2 知识空间页空数据崩溃（P0-1，e7250afd）
- [x] 0.3 中文 ErrorState：DataTable 错误态中文标题 + 可展开详情（P0-6）；AI 用量首次失败只出一个错误态（P1-7）（e7250afd）
- [x] 0.4 导航、面包屑、页头、错误态的英文汉化（P0-7、P1-11）——侧栏/顶栏菜单名与面包屑已完成（`33d84896`），品牌统一 Agent Studio（`1457557b`），运行时 StatusTag 本地化（`b2dfac6e`），阶段 4 Push A 清零 `zh-CN` 页内英文残留（`Skills` / `Provider 默认` / `Prompt` / `Candidate` / `Deferred` / `Playground` / `MCP Selection` / `permissions`），并由 `pnpm test:qa` 持续守门。
- [x] 0.5a 原生 select → 自定义 Select（1f5a2b33）；radio / checkbox（9876f441）；查找面板（b39de7fe）
- [x] 0.5b 剩余原生控件：number spinner 已去掉（1ba9b631）；复选框此前已用 .admin-check 自定义；~~剩余：AI 设置的 datetime-local 原生日期选择器~~ 已换成 DateTimePicker，时 / 分改 V5 Select（809cc4ef），第三轮复审实测页面内原生 select / datetime-local 为 0（scratch/v5/rereview3/report.md）
- [x] 0.6 手机表格：<640 最小宽 40rem + 横向滚动（P0-5，38afd2fa）；卡片模式留到 1.6 DataTable

## 阶段 1 规范 + 外壳（Linear，5–6 天）
- [x] 1.1 Inter 字体自托管（49443221）
- [x] 1.2 V5 token（亮/暗 --v5-* + Tailwind 映射；暗色语义值整体换 V5；沿用既有 system/light/dark 偏好并加 data-theme）（49443221）。亮色语义三元组仍是 FE-1b 墨色皮肤，逐页迁移时改用 v5 类
- [x] 1.3 token lint：test:design 新增 v5-off-scale-text/radius/size 与 off-scale-radius（49443221）
- [x] 1.4 合并外壳：品牌统一 Agent Studio、侧栏 220/52、28px 导航、发丝线、120/200ms、页面淡入（1457557b）；Studio 改用同一侧栏 + 44 顶栏，面包屑末级 Agent 名，Agent 列表为页内面板（≥xl 200 宽，<xl 抽屉），e2e `04 › Studio in the shared shell`；截图 `scratch/v5/compare/shell-studio-build-{1440,390}-{light,dark}-before-after.png`。~~仍缺：侧栏一级项高 33（应 28）~~ 已在第 5 项改为 28，第三轮复审实测侧栏链接 28
- [x] 1.5 Cmd-K 跳转（1c10f2af）；常用动作与其他快捷键留到以后
- [ ] 1.6 PageHeader / 列表模板（DataTable、Pagination、行操作）/ 设置模板（max-w 720）
- [ ] 1.7 迁移列表与设置各页（P1-2、P1-3、P1-4、P1-5、P1-6、P1-9、P1-12、P1-13、P1-14）
- [ ] 1.8 登录、403/404 套外壳（P2-1、P2-2）

## 阶段 2 工作台（Langfuse，4–6 天）
- [ ] 2.1 运行 / 对话记录：表格 + 分面筛选 + 时间范围 + 预设视图——进行中：平台对话记录与 Studio 运行记录都已改为 V5 DataTable（行 36，<640 卡片），Agent / 页码 / 选中会话 / 详情视图进 URL（`?agent=&page=&id=&view=`）；面包屑末级由「工作台」改为「对话记录」。**阻塞（后端）：分面筛选 `source` / `user` 与时间范围 `timeRange` 需要 `listConversations` 支持参数，目前只收 pageNum / pageSize；不在前端按当前页假筛选。预设视图依赖筛选参数，暂不做。**
- [x] 2.2 SidePeek 详情 + J/K 翻条——平台对话记录与 Studio 运行记录已完成：行点击 / Enter 打开右侧 560 SidePeek（复用 FormDialog placement=end，390 下占满宽），Esc 关闭，焦点回到最后查看的那一行；打开时 J / K 翻条（当前页内、首尾不循环、输入框内不响应）。Studio 运行记录已迁移（同一面板；中栏窄，表里只留会话 / 来源 / 最后消息，用户与创建时间在 SidePeek 头；详情里「打开试跑」先关 SidePeek 再开 Playground）。证据：e2e 19「Studio Runs」2 条 + 04 / 08 改写为按行定位；截图 `scratch/v5/compare/p2-studio-runs-{1440,390}-{light,dark}-after.png`
- [x] 2.3 Trace 树（耗时条）+ Preview/JSON —— 对话记录 SidePeek 的 Trace 页：`AiTraceSpanTree waterfall` 按 startedAt 偏移、durationMs/总时长 画耗时条，无时钟的 span 显示「—」不编造；预览 / JSON 切换同步到 `?trace=json`。证据：e2e 19「trace tab」用例；截图 `/workspace/scratch/v5/compare/p2-trace-{1440,390}-{light,dark}-after.png`（before 无：809cc4ef 时详情不支持 URL 直达 Trace 页）。限制：mock 的 span 多无 startedAt，条从 0 起；Studio Runs 右栏同样受益但未单独截图
- [x] 2.4 AI 用量仪表盘（数据分析页除外）—— `/ai/usage` 改为 Langfuse 式：4 个 KPI（总调用+日均 / 合计 tokens+输入输出 / 平均每次 tokens（只除以 tokens 已知的调用）/ tokens 未知调用+占比）、按日堆叠柱状图（Tokens / 调用 / 表格 三态）、用量分布（按智能体 / 按模型入口，占比条）、近期明细；source / days / trend / by 全部写 URL（replace）；空窗口显示空态而不是 0 图。图表色：亮色 `--chart-1` 由旧紫色主色 93 80 199 改为 V5 蓝 47 111 223（chartPalette 兜底同步，test:chart-palette 守护），系列用 chart-1 / chart-3 / chart-4。mock：`mockAiUsage`（确定性，结束日 2026-11-09，按来源缩放）。证据：e2e 20（4 条）；截图 `scratch/v5/compare/p2-usage-{1440,390}-{light,dark}-after.png`。未做：数据分析页 `/analytics` 仍是 EmptyModulePage——没有后端接口，不造假数据；`p2-analytics-*-after.png` 与 before 相同
- [x] 2.5 Harness Lab 实验对比表——V5 DataTable（行 36，<640 卡片）：评测页签一列一个指标（通过率 / 拒答正确率 / 检索命中 / 引用精度 / 关键词覆盖 / 题数），差值相对「同模型上一份评测」（百分点，正差 success、负差 danger、零差 tertiary），任一侧缺值只显示值、缺值为「—」不计差；rescore 只显示拒答正确率；三臂实验页签一列一臂，差值相对 baseline 臂（列表 headline 没有基线字段，按臂名 baseline 认定——详情里的 comparison.baseline_arm 才是权威）。页签 / 子类 / 模型 / 搜索 / 选中报告写 URL（`?tab=&kind=&model=&q=&report=`，replace），详情改右侧 560 SidePeek（Esc 关闭清掉 report）。空 / 筛选空 / 错误走 DataTable 共享态（ErrorState 带重试）。mock：评测 3、rescore 1、三臂实验 1、run 1（不进页签）。证据：e2e `21-v5-harness-lab` 5 条（评测对比与差值、缺引用精度为「—」、rescore、三臂差值、URL 刷新还原、390 卡片 + 全宽 SidePeek、错误态与筛选空态）；截图 `scratch/v5/compare/p2-harness-lab-{1440,390}-{light,dark}-after.png`。限制：差值基线由前端按清单推断（同模型上一份），不是后端给的 baseline 字段

## 阶段 3 Agent 配置（LobeHub，4–6 天）
- [x] 3.1 构建页改文档式 Profile（名称 → 模型胶囊 → 能力 chip → Prompt 正文）——Push A（`6bb13025`）+ Push B 已落：分区标题 15px（`text-v5-section`）；Prompt 编辑器文档式无代码行号、自适应 `12rem–60vh`、工具栏去常驻禁用保存按钮、新增「展开编辑」880px 抽屉（`?prompt=editor`）；Temperature 移出折叠「高级」到常驻参数行（紧凑 `inputMode=decimal` + 滑块）；高级区桌面 200px 左标签列（§11.8）；底部统一 52px `SettingsSaveBar`；LobeHub 能力 chip 直显绑定技能 / MCP / 知识空间名称（超出 `+N`）；Prompt 下方（Build 与展开抽屉内）展示已绑能力条并检测提示词中提及但未绑定的技能（带「去绑定」直达）；单抽屉内顶部 tab 切换视图不叠抽屉；工具抽屉统一单条 `SettingsSaveBar`、共用中文 `ErrorState`、空技能说明 + 选择 CTA、28px/6px 控件与 2 列运行限额、390 手机 ≥44px 点击区。证据：e2e `22-v5-studio-build` 7 条；截图 `/workspace/scratch/v5/compare/p3-{build,tools-drawer}-{1440,390}-{light,dark}-after.png`。
- [x] 3.2 ModelPicker 模型胶囊（带厂商图标）——新增可复用 `ModelPicker` / `ModelPickerCapsule` / `ModelProviderIcon`（`components/admin/ModelPicker.tsx`，厂商推断在 `utils/modelSpec.ts`，覆盖 OpenAI / Anthropic / Google / DeepSeek / xAI / Qwen 与通用兜底，纯 `currentColor` 亮暗适配）；Build 模型区展示带厂商图标的胶囊 + 28px/6px 可搜索模型目录弹层（支持 Esc / 上下方向键 / Enter 及直达模型链抽屉）。证据：e2e `22-v5-studio-build`；截图 `/workspace/scratch/v5/compare/p3-build-{1440,390}-{light,dark}-after.png`。
- [x] 3.3 CapabilityChip + ResourcePicker（Skills / Connectors / 知识 / 文件 / 记忆）——抽离共用 `CapabilityChip` / `CapabilityChipGroup`（`components/admin/CapabilityChip.tsx`，统一 6px 圆角、图标、状态点与 `+N` 溢出），统一用于 Build 工具/技能/MCP、知识与关联文档数（后端无独立 Agent 文件绑定接口，文档归属知识空间，诚实汇总文档数）、记忆行及 Prompt 下方已绑能力条；`ResourcePickerDrawer` 补共用中文 `ErrorState` 与 `rounded-v5-md`（无原生控件）。证据：e2e `22-v5-studio-build`；截图 `/workspace/scratch/v5/compare/p3-build-{1440,390}-{light,dark}-after.png`。
- [ ] 3.4 工具三态权限（运行 / 需批准 / 关闭）——**暂缓（阻塞于后端）**：只读核查 `src/types/ai.ts`（`AiAgentPromptConfig` / `AiAgentRuntimeSnapshot` / `AiMcpSelection`）确认尚无三态权限字段，待后端接口与 Flyway 迁移落地后再接，不做前端假持久化。
- [x] 3.5 工具抽屉密度与 StatusTag 中文化（P1-8）——工具抽屉统一单条保存栏、探测 MCP 按钮 28px/6px、运行限额改为 2 列防换行、运行时 StatusTag（READY/LIVE/CONFIGURED/BLOCKED/DISABLED/UNKNOWN/EMPTY/ERROR）全部本地化中文并补绿态 tone；证据：e2e `22-v5-studio-build` 与 `p3-tools-drawer-{1440,390}-{light,dark}-after.png`。

## 阶段 4 验收 + 暗色 QA（4–5 天）
- [ ] 4.1 重跑审查截图脚本（亮 + 暗，1440 + 390）逐页对照
- [ ] 4.2 更新像素基线
- [x] 4.3 CI 断言：原生控件 = 0、英文残留 = 0——静态脚本 `scripts/check-v5-qa.mjs`（`pnpm test:qa`，已接入 `verify.sh`）断言原生 `<select>` = 0、`datetime-local` = 0、`number` spinner 清除规则存在、`zh-CN` 16 个语言包禁用英文 UI 残留 = 0；运行期 e2e `e2e/23-v5-qa-assertions.mock.spec.ts` 巡检 20 个核心路由断言 DOM 原生控件 = 0、console/page error = 0 及 `zh-CN` 实渲染无英文残留。
- [ ] 4.4 暗色逐页核对对比度

## 逐页验收清单（V5）

> 只有在**真实截图或 e2e 运行**里对照 [`DESIGN_SYSTEM.md`](./admin-web/design/v5/DESIGN_SYSTEM.md) 核过才打勾（☑），并在"证据"列写截图路径或 e2e 用例名。
> 列含义：**布局**＝§4 尺寸、页头/工具栏/内容区位置；**元素样式**＝§1–§3、§5、§7 的字号/颜色/圆角/阴影/图标；**交互**＝§11.1–§11.3、§11.10 的状态、键盘、加载/空/错误、动效；**逻辑**＝§11.4–§11.9 的确认、反馈、未保存守卫、URL 同步、表单校验、抽屉/弹窗/页面选择；**亮色 / 暗色**＝两套主题各看一遍。

| 页面 | 布局 | 元素样式 | 交互 | 逻辑 | 亮色 | 暗色 | 证据 |
|---|---|---|---|---|---|---|---|
| 登录 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| Agent 列表 | ☑ | ☑ | ☐ | ☑ | ☑ | ☑ | e2e `12 › agents`（状态筛选进 URL + 刷新保留、重置、行 36、Enter 进 Studio）、`04` 行内无「打开」按钮；截图 `scratch/v5/shots/p3-{light,dark}/{1440,390}-agents.png`；无关键词搜索（后端无此参数）；**阶段 1 审查（scratch/v5/review/phase1-review.md）回退：手机触控 <44、页头操作未收进「⋯」** |
| 新建 Agent | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| Studio 构建 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| Studio 运行记录 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| Studio 版本 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| Studio 设置 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| Agent 文件 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| 用户 | ☑ | ☑ | ☐ | ☐ | ☑ | ☑ | e2e `12-v5-list-template`（390 卡片、URL 同步/刷新、`/` 聚焦、Esc、筛选空态、错误态重试、批量栏+确认、行键盘 36px）；截图 `scratch/v5/compare/p1c-users-light-1440-before-after.png`、`p1c-users-1440-light-dark.png`；**阶段 1 审查（scratch/v5/review/phase1-review.md）回退：手机触控 <44、弹窗 Esc 不拦未保存、空态无新建按钮**；空态新建按钮已补（babf016c）；弹窗 Esc 守卫：独立复审时仍缺失，本次已补（新建 / 编辑 / 分配角色，e2e 16） |
| 角色 | ☑ | ☑ | ☐ | ☐ | ☑ | ☑ | e2e `12 › roles`（搜索进 URL + 刷新保留、内置角色不可选、批量停用先确认后生效）；截图 `scratch/v5/shots/p2-{light,dark}/{1440,390}-system-roles.png`；**阶段 1 审查（scratch/v5/review/phase1-review.md）回退：手机触控 <44、空态无新建按钮、弹窗 dirty 守卫**；空态新建按钮已补（babf016c）；弹窗 dirty 守卫：独立复审时仍缺失，本次已补（新建 / 编辑 / 分配菜单权限，e2e 16） |
| 菜单 | ☑ | ☑ | ☐ | ☑ | ☑ | ☑ | e2e `12 › menus`（树搜索保留祖先、URL 同步 + 刷新、有子菜单禁删并说明）；截图 `scratch/v5/shots/p2-{light,dark}/{1440,390}-system-menus.png`；编辑弹窗表单已迁 V5（FormField/v5 控件，f86cd6c5），树可折叠（e2e `12 › menus collapse`）；**阶段 1 审查（scratch/v5/review/phase1-review.md）回退：手机触控 <44** |
| 模型 API | ☑ | ☑ | ☑ | ☐ | ☑ | ☑ | 页头 V5；渠道 / Key / OAuth 账号 / OAuth 模型四张表均为 DataTable density=default（0939ee62）；渠道与 Key 表单、弹窗换 v5Controls；截图 `scratch/v5/shots/f1-{light,dark}/{1440,390}-ai-model-entries.png`；逻辑列未勾：表格筛选 / 搜索未进 URL、渠道表单无专门 e2e |
| 知识空间 | ☑ | ☐ | ☐ | ☑ | ☑ | ☑ | e2e `12 › knowledge spaces`（搜索进 URL `q` + 刷新保留、Esc 清空、页头操作区统一）；去掉侧栏重复新建按钮；截图 `scratch/v5/shots/p4-{light,dark}/{1440,390}-ai-kb.png`；统计卡与表单 V5（0939ee62），统计缺值显示「—」；截图 `scratch/v5/shots/f1-{light,dark}/{1440,390}-ai-kb.png`；**阶段 1 审查（scratch/v5/review/phase1-review.md）回退：错误态英文原文、左右面板圆角 12 / 旧边框、骨架与布局不符** |
| Prompt 模板 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| MCP | ☐ | ☐ | ☑ | ☑ | ☑ | ☑ | 设置模板（720 单列、吸底保存栏 + ⌘S、放弃更改、离开守卫）；e2e `13 › MCP registry`（改动出栏、放弃还原、⌘S 保存后刷新保留）；截图 `scratch/v5/compare/s1-ai-mcp-1440-{light,dark}-before-after.png`、`s1-ai-mcp-390-light-dark.png`；条目编辑器内表单仍是旧控件、列表在 720 下上下堆叠；阶段 1 审查回退项处理（审查第 3 项）：「新增服务器 / 导入 JSON」已移到页头右侧（e2e 13 断言页头 `mcp-add-server`、全页仅 1 个「Add server」），列表内按钮删除；条目编辑器控件、按钮、圆角、边框全部换 v5Controls / v5 token；主从窄栏内表单保持标签上置（`data-form-stacked`，不套 200 标签列）；截图 `scratch/v5/compare/item3-ai-mcp-{1440,390}-{light,dark}-before-after.png`。**仍开放：.admin-check 复选框（并入第 6 项统一处理）**；~~720 下列表与编辑器上下堆叠~~ 已过时：e04bb8d1 改为 flex-wrap 后 720 左右并排，独立复审实测确认 |
| Skills | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| 运行设置（AI 设置） | ☐ | ☑ | ☐ | ☑ | ☑ | ☑ | 设置模板 + SettingsSection 分区；运行配置 dirty 吸底保存栏、⌘S、放弃、离开确认；e2e `13 › AI settings`（720 宽、放弃还原、⌘S 保存后刷新保留、离开确认 继续编辑/放弃并离开）；截图 `scratch/v5/compare/s1-ai-settings-1440-{light,dark}-before-after.png`、`s1-ai-settings-390-light-dark.png`；经验沉淀 / 嵌入登记卡片内部仍旧样式；审查第 3 项已处理：保存栏 52（`h-13`，e2e 13 断言 52），`.admin-main` 有保存栏时 `scroll-padding-bottom: 68px`，聚焦字段不被遮挡；≥768 设置页 FormField 为左 200 标签列 + 16 间距（e2e 13 断言控件 x − 标签 x = 216、同行）；截图 `scratch/v5/compare/item3-ai-settings-{1440,390}-{light,dark}-before-after.png`。~~仍开放：经验沉淀页签高 44、分区报错英文~~ 已在第 6 项处理；经验沉淀「手动新建候选」左 200 标签列见 809cc4ef。~~独立复审（a0acd78e）：保存栏仍以 sticky 盖住「Gemini API key」一行~~ 已修复（ba29896e，保存栏移出滚动区），第三轮复审 3 尺寸 × 2 主题实测保存栏与控件相交 0 次 |
| AI 用量 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| 实验与评测 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| 系统设置 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| 参数配置 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| 数据分析 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| 开发者选项 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| 文件管理 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| 403 / 404 | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |
| Cmd-K | ☐ | ☐ | ☐ | ☐ | ☐ | ☐ | |

## 执行记录
- 2026-12-16 V5 规范与本跟踪文档落库（51603397）。
- 2026-12-16 阶段 1：49443221 token/Inter/暗色/lint；1457557b 品牌与侧栏外壳；1c10f2af Cmd-K。
- 2026-12-16 阶段 0：e7250afd 错误边界/知识空间/ErrorState/AI 用量；33d84896 菜单名本地化与面包屑；38afd2fa 手机表格；1ba9b631 数字输入 spinner。
- 2026-12-17 审查 #2/#29：字号收敛到 V5 字阶（11/12/13/15/18/24），text-xs/sm/base/lg/xl/2xl/3xl 与 text-v4-* 共 838 处、75 个文件迁移；test:design 新增 tw-default-text、v4-text 规则并扩展任意字号（px/rem/em），基线全 0；对比图 `scratch/v5/compare/font-studio-build-{1440,390}-{light,dark}-before-after.png`。字重 700 尚未清理。
- 2026-12-17 审查第 4 项（弹窗，§4/§5/§11.2/§11.4）：309f44cf 宽度档 480/640、遮罩亮 .32 / 暗 .56、非危险弹窗初始焦点进第一个可编辑字段（Esc / 关闭 / 点遮罩的未保存确认此前已有）；随后一提交：s 档也并入 480（规范只有 sm 480 / md 640，确认框原 400）、面板换 v5 token（bg-v5-elevated、border-v5-border、rounded-v5-lg 12、shadow-v5-pop）、`.admin-overlay` 直接用 `--v5-overlay`、页脚按钮统一 32 高 / 6 圆角（规范 §4 写的是「md 32：弹窗底部按钮」，与派单里的 28 不同，按规范做）、危险确认默认焦点改为「取消」（§11.4）。实测（新建用户弹窗）：宽 480、圆角 12、页脚 32/32、遮罩 rgba(0,0,0,.32)/.56、焦点 INPUT。截图 `scratch/v5/compare/item4-{users-create,prompt-templates-create}-{1440,390}-{light,dark}-before-after.png`、`item4-users-create-1440-{light,dark}-review-vs-after.png`。**仍开放：右侧抽屉（提示词模板等）宽 560 未对照规范；e2e 尚无弹窗尺寸 / 危险确认焦点的专门断言**
- 2026-12-17 弹窗页脚按钮高度复核：DESIGN_SYSTEM §4「控件高」表明确写「md 32：主 CTA、弹窗底部按钮」，sm 28 是默认控件；a1f1de44 的 32 按规范保留，未改回 28。
- 2026-12-17 审查第 5 项（移动端 §10，<640）：内容内边距 16（覆盖各密度）；输入框 / 原生 select / Select 触发器 44 高；按钮与页签视觉高不变，透明 ::before 把可点区扩到 44×44（与 FE-4a 顶栏、Studio 按钮同一做法）；AdminPageHeader 多个操作时只留主操作（最后一个），其余收进「⋯」（Esc 关闭并还焦点、点外部 / 点操作收起）；顶栏左右内边距 16；侧栏抽屉项与分组标题 44；桌面侧栏项改为固定 28（原 33，去掉 py-[7px]）；MCP 列表上移 / 下移在窄屏改横排。e2e `14-v5-mobile`（390：内边距 16、⋯ 折叠与 Esc 还焦点、按钮 44×44 命中、顶栏无上级面包屑；1440：操作内联、侧栏项 28）。截图 `scratch/v5/compare/item5-{system-users,system-roles,agents,ai-mcp,ai-kb}-390-{light,dark}-before-after.png`。**仍开放：知识空间页头不是 AdminPageHeader，390 下两个按钮未折叠；复选框（列表勾选、选择本页）可点区未扩到 44；手机表格卡片行内图标按钮的 44 扩展会与相邻按钮重叠（间距 8）**
- 2026-12-17 审查第 6 项（1/n）：知识空间列表错误态改用共享 `ErrorState`（中文标题「知识空间列表加载失败」+ 重试，英文原文 Internal Server Error 收进「查看详情」）；`.admin-check` 原生复选框（15 处：DataTable、列设置、ResourcePicker、外观抽屉、登录记住用户名、MCP 启用、渠道 / Key、嵌入登记、角色权限、用户角色、调试检查器）统一换成 V5 自定义复选 `admin-v4-checkbox`（14px、发丝边、选中主色底 + 白勾）；运行时面板与记忆设置的原生 radio 换 `admin-v4-radio`。e2e `15-v5-review-item6`（错误态标题 / 详情 / 重试；复选框 appearance none、14px）。
- 2026-12-18 审查第 6 项（2/n）：Prompt 模板更新时间缺失 / 无法解析时显示「—」（新增 `lib/formatDateTime.ts`，按界面语言格式化），不再出现 Invalid Date；用户、角色列表空态（非筛选导致）加主按钮「新建用户 / 新建角色」，按创建权限显示，点击打开新建弹窗。e2e `15-v5-review-item6`：Invalid Date 不出现；用户 / 角色空态按钮可见并可打开弹窗。截图 `scratch/v5/compare/item6-{prompt-templates,users-empty,roles-empty}-{1440,390}-{light,dark}-before-after.png`（before 为 4ede5d87）。
- 2026-12-18 审查第 6 项（3/n）模型 API：Key 渠道模型表原来模型名 + spec 上下两行，行高 60；改为同一行显示（名称 + 等宽 spec，不换行，列最小 224），行高 36。OAuth 账号表（37）与模型表（43）同样改为单行，均 36。左侧通道树原来名称 + 类型两行，改为单行 28（类型作次要文字同行，完整内容在 title）。URL 同步：`?tab=` 与 `?channel=` 早已同步，本次补 e2e 断言刷新后保留 `channel=11` 且行高 36。**仍开放：三层导航（页面 Tabs + 左侧按厂商分组的通道树 + 内容）未改结构，需要产品确认是否合并层级。**截图 `scratch/v5/compare/item6-models-{1440,390}-{light,dark}-before-after.png`。
- 2026-12-18 审查第 6 项（4/n）知识空间卡片：统计卡、左侧列表、右侧面板、失败区等容器由 rounded-xl（12）/ border-admin 改为 rounded-v5-md（8）/ border-v5-border-strong，底色 bg-v5-bg；内部小块 rounded-lg → rounded-v5-md；统计数字此前已是 18/600，无 700。页头操作原来被一层 div 包住，<640 无法收进「⋯」；改为 Fragment 后 390 下只留「新建知识空间」，「重新嵌入全部知识」进「⋯」（见 item6-kb-390 截图）。截图 `scratch/v5/compare/item6-kb-{1440,390}-{light,dark}-before-after.png`。
- 2026-12-18 审查第 6 项（5/n）经验沉淀：FilterTabs 新增 `size="sm"`（高 28），经验沉淀分区使用；列表与详情加载失败时，英文原文（如 mock: unhandled GET …）不再直接显示，新增 `ErrorDetailText`：本地化文案直接显示，原文收进「查看详情」；详情失败补中文标题「经验详情加载失败」（三语）。**未截到该分区的前后对比图**（设置页内部滚动，探针截图未滚到该分区），以代码与全量检查为证。
- 2026-12-18 第 5 项遗留（移动端）：<640 复选 / 单选可点区扩到 44×44（44 盒子 + content-box 裁切，视觉仍 14px，实测盒子 44×44、::before 14px）；按钮横向扩展限制为每侧最多 8，且含按钮的横向 flex 容器间距至少 16，相邻可点区相接不重叠；AdminPageHeader 摊平一层纯布局 div 包裹的操作；无说明的页头标题与右侧操作垂直居中（MCP 390 标题对齐）。抽屉宽度核对：DESIGN_SYSTEM §11.9 写明「抽屉 Drawer / SidePeek（560）」，现为 560，合规。截图 `scratch/v5/shots/m6-{light,dark}/390-*.png`。**仍开放：登录页复选框不在 .admin-main 内，390 可点区未扩。**
- 2026-12-18 MCP 720 布局：原 `@container/mcp` + `@[40rem]:grid-cols-[…]` 在 720 / 1040 宽下实测仍是单列（容器查询未生效，原因未查明）；改为 flex-wrap：列表 ≥sm 固定 192 宽在左，编辑器 flex-1 basis-320，放不下时换行堆叠；MCP 页 SettingsPage 放宽到 1040（`.admin-content-settings-wide`），<sm 仍上下堆叠。实测 1440 / 1024 / 768 左右并排，390 堆叠。e2e 13 MCP 宽度断言由 ≤720 改为 ≤1040。截图 `scratch/v5/compare/item6-mcp-{1440,390}-{light,dark}-before-after.png`、`scratch/v5/shots/mcp-layout-{1440,1024,768,390}.png`。
- 2026-12-18 粗体 700 清理：`rg` 检查 src 中 font-bold / font-extrabold / font-black / font-weight ≥700 为 0 处（此前迁移已消除），无需改动。
- 2026-12-18 DateTimePicker 键盘：日历网格支持 ←→ ±1 天、↑↓ ±1 周、Home/End 本周首尾、PageUp/PageDown 上 / 下月，焦点日跨月时切换视图，早于 min 的日期跳过；roving tabindex 只让焦点日进入 Tab 顺序，打开时焦点落在选中日 / 今天（此前中断时未推的改动，从 stash@{0} 恢复）。e2e `15-v5-review-item6` 新增方向键用例。verify full ALL_OK。
- 2026-12-18 e2e 补齐（从 stash@{0} 恢复）：`15-v5-review-item6` 新增三个用例——新建用户弹窗宽 480、遮罩 rgba(0,0,0,.32)、页脚按钮 32，Prompt 模板抽屉宽 560（§4 / §11.9）；批量删除危险确认默认焦点在「取消」且宽 480（§11.4）；模型「添加模型」表单宽为 V5 档（480/560/640）、初始焦点进第一个字段、有修改时 Esc 先确认再丢弃。三条均通过。
- 2026-12-18 独立复审（scratch/v5/rereview/report.md，对象 a0acd78e）P1 修复：
  - N1 弹窗未保存守卫：逐个核对全部 `<FormDialog>`。补上 dirty 的有：用户新建 / 编辑 / 分配角色，角色新建 / 编辑 / 分配菜单权限（表单嵌在弹窗里，新增 `hooks/useFormDialogDirty.ts`，子表单用 `useReportFormDialogDirty` 上报，按 react-hook-form isDirty 或勾选与初始值比较），新建 Agent，新建知识空间，MCP 导入 JSON，签发网关 Key，代理服务新建客户端 Key，知识文档编辑抽屉，知识文档上传。菜单新建 / 编辑、链预设、模型渠道 / Key、Prompt 模板抽屉原本已传 dirty，复查通过。ResourcePicker 抽屉自己在 requestClose 里处理 dirty。无需守卫：各类确认框、代理登录弹窗、维度变更确认。~~未处理：Studio 构建页能力抽屉~~ 已在 809cc4ef 补上（工具 / 技能 / MCP、模型链；记忆即时保存、知识走 ResourcePicker 自带守卫），第三轮复审确认。 上报用 layout effect 并同步写 ref，避免刚改完立刻按 Esc 时漏判（测试中出现过偶发）。e2e `16-v5-rereview-dirty`（10 条：输入 / 勾选后 Esc 出现「有未保存的修改」，继续编辑保留内容；未改动时 Esc 直接关闭）。
  - N4 保存栏遮挡：SettingsPage 改为占满内容区高度（admin-page-fill），正文在内部 `.admin-pane-scroll` 滚动，保存栏 portal 到滚动区外面的底部槽位，不再 sticky 浮在内容上；AI 设置与 MCP 共用。页头也放在滚动区外，页面根放开 overflow，避免裁掉页头按钮向上扩展的 44 可点区（否则 e2e 14 失败）。实测 1440×900、1440×600、390：Gemini API key 在保存栏上方完整可见，滚到底最后一个控件在保存栏上方。e2e `17-v5-rereview-savebar`（6 条）。截图 `scratch/v5/compare/r2-settings-savebar-{1440x900,1440x600,390x844}-{before,after}.png`、`r2-probe-*-bottom.png`。
  - verify full ALL_OK：mock e2e 129 通过（含新增 16 条），gate2 1/1，studio-v4 3/3，visual 5/5。
- 2026-12-18 独立复审 P2 / P3 与 Studio 能力抽屉守卫：
  - N5 DateTimePicker 时 / 分：原生 `<select>` 换成 V5 Select（页面内原生 select 由 2 个变为 0 个）。顺带修了两处：Select 菜单 portal 到 body，点选项会被日期弹层当成「点到外面」而关掉弹层；弹窗 / 弹层的 Esc 在 document 捕获阶段处理，Select 收不到，菜单开着按 Esc 会连日期弹层一起关。现在 Select 打开时在 window 捕获阶段先拦 Esc，只关菜单。e2e 13 的时字段断言由 toHaveValue 改为 toHaveText（button 没有 value）。截图 `scratch/v5/compare/r2-datetime-picker-{before,after}.png`、`r2-datetime-hour-menu-after.png`。
  - 删除确认框页脚按钮：ConfirmDialog 页脚改用 `adminFormActionsClass`，按钮 28 → 32（§4）。实测 Cancel / Delete 均 32。截图 `r2-delete-confirm-{before,after}.png`。
  - Studio Build「指令」加载失败：英文 "Bad Gateway" 改为共用 ErrorState，原文只在「显示详情」里。截图 `r2-studio-prompt-error-{before,after}.png`。
  - N6 手机 <640 可点区：链接加 `.admin-touch-link`，用透明 ::before 扩到 44（AI 设置「前往」、Studio 设置 / 配置页链接与子页签、指令区「管理 Prompt 模板」、403 / 404「返回首页」）；配置子页签 nav 横向滚动会裁掉扩展，加 padding-block 8 / margin-block -8；登录「记住用户名」复选框 44×44 盒子（与列表复选框同一做法）。e2e 18 在 390 下对中心 ±21px 做命中测试。截图 `r2-mobile-{ai-settings,studio-config,404,login}-{before,after}.png`。
  - Studio 构建页能力抽屉：实测工具抽屉改 MCP 模式后显示「未保存」，但 Esc 直接关闭；模型抽屉同理。工具 / 技能 / MCP（agentAiRuntimePanel）与模型链（agentAiChainPresetSection）用 `useReportFormDialogDirty` 上报。记忆模式改动即保存，没有草稿；知识关联走 ResourcePickerDrawer 自带守卫。e2e 18：工具抽屉改动后 Esc 出确认、继续编辑保留抽屉；模型抽屉移除成员后 Esc 出确认；未改动 Esc 直接关。截图 `r2-studio-tools-drawer-esc-{before,after}.png`。
  - P3 空态说明：用户、角色空态补说明文字（zh / en / ja），有筛选时不显示。截图 `r2-empty-{users,roles}-{before,after}.png`。
  - P3 焦点环：原因是 v5 按钮的 `outline-none` 把 `--tw-outline-style` 设为 none，`focus-visible:outline-2` 仍不可见；改为 `not-focus-visible:outline-none` 后「新建用户」「刷新」等按钮键盘焦点可见。**颜色未完全按规范**：规范 §焦点写 `--v5-ring`（45% 透明），白底对比度约 1.9:1，低于 e2e 04 要求的 ≥3:1；按钮焦点环与其余 `.admin-focus-ring` 等仍用实色 `--ring`（#2f6fdf，同色相，约 4.7:1）。需决定是否改规范或放宽对比度要求。截图 `r2-focus-{new-user,search}-{before,after}.png`。
  - P3 经验沉淀「手动新建候选」：四个字段改用 FormField，≥768 套设置页左 200 标签列（e2e 18 断言控件 x − 标签 x = 216）。截图 `r2-lessons-manual-form-{before,after}.png`。
  - 新增 e2e `18-v5-rereview-p2p3`（11 条）。verify full ALL_OK：mock e2e 140 通过（129 + 11；提交说明里的 138 为计数笔误，第三轮复审 `--list` 确认 140），gate2 1/1，studio-v4 3/3，visual 5/5。
- 2026-12-18 第三轮独立复审（scratch/v5/rereview3/report.md，对象 809cc4ef）：GO，0 P0 / 0 P1。收尾：焦点色统一——`--v5-ring` 由 45% / 50% 透明改为实色 #2F6FDF / #6B9BFF（白底约 4.7:1，深底约 7:1，满足 ≥3:1），按钮、Select 触发器、表格行、复选框及 `.admin-focus-ring` 等全部用 `--v5-ring`，DESIGN_SYSTEM.md 色板同步。上面各处过时备注已划掉并注明修复提交。
- 2026-12-18 阶段 2 开始。before 截图（809cc4ef，zh-CN，1440 / 390 × 亮 / 暗）：`scratch/v5/compare/p2-{conversations,conversations-detail,studio-runs,usage,harness-lab,analytics}-{1440,390}-{light,dark}-before.png`。发现：mock 后端没有 AI 用量数据，用量页在 mock 下只显示错误态，做 2.4 前要先补 mock；对话记录页面包屑末级显示「工作台」而页头是「对话记录」。
- 2026-12-18 阶段 2.1 / 2.2（1/n）：对话记录（平台 /ai/conversations 与 Studio 运行记录共用面板）的页码、选中会话、消息 / Trace 视图同步到 URL，刷新和分享链接可还原；平台页所选 Agent 进 `?agent=`，切换 Agent 清掉页码与选中项；新增 `useRecordStepper`，详情打开时 J / K 翻条。e2e `19-v5-workbench`（2 条：URL 同步 + 刷新还原；J / K 翻条且到尾不越界）。
- 2026-12-18 阶段 2.1 / 2.2（2/n）平台对话记录：列表改 V5 DataTable（会话 / 来源 / 用户 / 最后消息 / 创建时间，行 36，<640 卡片），详情改右侧 560 SidePeek（标题为会话名，副标题提示 J / K / Esc），关闭后焦点回到最后查看的行（DataTable 行加 `data-row-key`）；连按 J / K 不丢步（新位置先同步写 ref）；面包屑「工作台」→「对话记录」（`resolveNavTitleKey` 补静态映射）；空态补说明（三语）。e2e `19-v5-workbench` 5 条（行高 36 + 面包屑；Enter 打开 560、Esc 关闭焦点回行；URL 同步 + 刷新还原；J / K 首尾不越界、输入框内不响应、关闭回到最后一行；390 卡片 + 抽屉占满无横向溢出）；e2e 08 平台用例改为点行。
- 2026-12-18 05:16 c5155cd8 推送 2.3；随后 2.4 用量仪表盘 + mock + e2e 20；19 的 J/K 用例改为每次翻条后等标题落定再按键（此前两轮各重试过一次）。
- 2026-12-18 2.1 / 2.2（3/n）Studio 运行记录迁到 V5 DataTable + 560 SidePeek，删掉旧的双栏 run-card 布局；04「紧凑 run-card ≤58」改为「表行 36 / <640 卡片 ≥44」，08 / 04 由按钮定位改为按行定位；修复关闭 SidePeek 后焦点被 FormDialog 还给「打开时那一行」而不是 J / K 后最后看的那一行（改在提交后的 effect 里聚焦）。
- 2026-12-18 61ba16a3 推送 Studio 运行记录迁移；随后 2.5（1/n）Harness Lab mock 数据 + e2e 21。
- 2026-12-18 阶段 2 收尾：2.5 Harness Lab 对比表。阶段 2 现状——完成：2.2 / 2.3 / 2.4 / 2.5；2.1 表格 + URL + 面包屑完成（平台对话 + Studio 运行记录），**分面筛选 source / user / timeRange 与保存视图暂缓：listConversations 只接 pageNum / pageSize，等后端**；`/analytics` 仍是 EmptyModulePage（无后端接口，不造假数据）；模型三级导航仍待产品决策未动。可以进入阶段 2 独立评审。
