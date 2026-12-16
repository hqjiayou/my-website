---
artifact_type: IMPLEMENTATION_PLAN
status: SUPERSEDED
owner: admin-web / website-services（V4 收尾）
last_verified: 2026-12-16
source_of_truth: code（dev@3aceb9b）
---

# V4 收尾跟踪与改动方案（docs/v4-tracking.md）

> **已被 V5 取代（2026-12-16）**：后续设计工作见 [`v5-tracking.md`](./v5-tracking.md) 与 [`admin-web/design/v5/`](./admin-web/design/v5/README.md)。本文只作 V4 历史记录。

> **性质**：本文是 V4 收尾的**唯一跟踪源**（Q10 已拍板：不逐项开 Issue，以本文为准；`ROADMAP.md` 的 V4 行指向本文）。V4 已收尾，后续只在本文追加执行记录与状态。
> **验证基线**：`dev@3aceb9b`（2026-12-15 21:52 JST）。下面每条"证据"都已在该提交的代码里逐条核对（路径:行号）。
> **V4 是什么**：`docs/admin-web/design/v4/` 是 admin-web 的 **Agent Studio 视觉与信息架构设计**（不是 engine 架构）；已落地范围见 [`design/v4/IMPLEMENTATION.md`](./admin-web/design/v4/IMPLEMENTATION.md) 刀 1–21。

状态口径：**未开始 / 进行中 / 已完成 / 已关闭（须写原因）**。体量：**S** ≤1 人日，**M** 2–4 人日，**L** >1 周（含设计 / 评审）。"独立"＝不依赖其他条目即可单独交付、单独回滚。

## 0. 核对结论（与此前口头汇报的差异，先看这里）

逐项对照代码后，下面几条与此前"未完成项"清单**不一致**，以本文为准：

| 此前说法 | 代码实情 | 处理 |
|---|---|---|
| "全局 Header 的退出绕过未保存守卫" | **已修**：刀 18 子任务 2，`header.tsx:80-110` 的 `UserMenu` 订阅 `unsavedDirtyStore`，全局 Header 与 Studio 顶栏都会拦；e2e `04` 有用例。V4 文档 §25（刀 16）里那句是**当时口径** | FE-4c 记为 **已完成** |
| "Java 侧 Trace 落库未做" | **主体已做**：Preview 的 `DONE.trace` 写入 `agent_ai_message.agent_meta.trace`（嵌 JSON，无独立表），读回已通；见 `AdminAiConversationServiceImpl.java:126-165`、契约 `AGENT_TRACE_CONTRACT.md`。**没做的是**：ERROR 无 DONE 的轮、Portal 来源、跨轮聚合、节点 I/O | BE-1 拆为 1a–1d，整体 **进行中** |
| "Memory 后端未做" | **用户级记忆已做**（V26 `agent_user_memory`、Python 抽取、Java 列表/删除/清空接口、每 (agent,user) 保留 50 条）。**没做的是** Studio 层：按 Agent 的开关/策略、管理端查看与治理、纳入发布快照 | BE-2 拆为 2a–2d，整体 **进行中** |
| "两人同时发布无保护" | **部分有**：`AbstractAuditableEntity` 有 `@Version` 且 `OptimisticLockerInnerInterceptor` 已注册，`updateById==0→409`；**真正的缺口**是发布号竞争落到 `uk_agent_ai_published_revision_agent_no` 唯一约束 → `DuplicateKeyException` → 被 `GlobalExceptionHandler` 兜成 **500**；且没有"基于哪个 live 版本操作"的前置条件 | BE-3 拆为 3a–3d |
| "登录页和其他页有 82 行 hex" | **只有登录页有真 hex（41 行）**；其余命中是注释里的 `Issue #179` 之类，是我之前正则的误报 | FE-6a 只管登录页 |
| "Esc / 方向键导航缺失" | `DataTableRowActions`（`:98,:117`）和 `DataTableColumnMenu`（`:36`）**已有** Esc，行菜单也有方向键；**只有 `UserMenu` 下拉**（`header.tsx` 无 `onKeyDown`/Escape）缺 | FE-4b 缩小到 UserMenu |
| "暗色 / IBM Plex / 圆角字号 V4 稿已有" | **V4 原型没有暗色**（`prototype.html` 无 `.dark`、无 `prefers-color-scheme`）。IBM Plex、圆角 4/5/7、字号 13.5/12.5/11/10.5 在原型里有；但 §27 用户已拍板"本轮不引入 Plex、只做亮色" | FE-2a 需新设计；FE-2b 需重新确认；`design/v4/README.md` 里"V4 稿已有 Studio 暗色"的说法应更正（FE-DOC-1） |
| "CI 截图检查停在 V3" | 属实，且更弱：`gate2-v3-shots.mock.spec.ts`（392 行）**只截图上传 artifact，没有 `toHaveScreenshot` 像素比对**；V4 没有任何截图闸 | FE-5 如实写 |

## 1. 跟踪总表

| ID | 条目 | 状态 | 体量 | 独立 |
|---|---|---|---|---|
| **FE-1** | 非 Studio 页面迁移 V4（总项） | 已完成（batch 5）：壳与亮色 token 全站外推；越档字号随 FE-6b 归并 | L | 否 |
| FE-1a | 取得 V4 设计稿（按 4 种骨架出原型） | 已关闭（Q1 拍板：以 DESIGN_SYSTEM / admin-web-design.mdc / Studio V4 样式为设计源，不另出稿） | — | — |
| FE-1b | 全局壳（侧栏 / 顶栏 / 工作面） | 已完成（batch 5，208ef9ae）：顶栏 44、工作面贴边、V4 亮色 token 全站生效（主色预设仅暗色） | M | 否 |
| FE-1c | `/agent` 列表 + `/agent/create` | 已完成（batch 5）：随 FE-1b 换壳换色；逐页核对无 4px 圆角 / 任意值残留，无需改码 | M | 否 |
| FE-1d | 平台页（`/ai/*`、模型 API 等） | 已完成（batch 5）：4px 圆角落到 6（50093895、e2fa6923）；越档字号归并（9deda1b1） | L | 否 |
| FE-1e | 观测页（用量、会话、Harness Lab、运营文件） | 已完成（batch 5）：骨架圆角落到 6（44f236db）；越档字号归并（9deda1b1） | M | 否 |
| FE-1f | 系统页（用户 / 角色 / 权限 / 菜单） | 已完成（batch 5）：随 FE-1b 换壳换色；核对无 4px 圆角 / 任意值残留 | M | 否 |
| FE-1g | 登录页 | 已完成：按 V4 亮色重做（Q4 已拍板）——token / 字号档 / 表单控件 / 44px 目标 / 焦点环，i18n 保留，像素风海洋场景保留为品牌背景；鉴权与 API 不变（de52e81c） | S | 否 |
| **FE-2** | 视觉项未落地（总项） | 已完成 / 按拍板关闭 | L | 部分 |
| FE-2a | Studio 暗色 | 已关闭（Q2 拍板：只做亮色，暗色保持 V3） | — | — |
| FE-2b | IBM Plex 字体 | 已关闭（Q3 拍板：不引入，沿用设计文档字体） | — | — |
| FE-2c | 圆角 4/5/7 与字号 13.5/12.5/11/10.5 档 | 已完成（45ede028）：V4 档全站采用，`theme.css` token `rounded-v4-xs/sm/md`、`text-v4-2xs/xs/sm/base`，补 `text-v4-micro` 10 / `text-v4-title` 20 | M | 否 |
| FE-2d | sonner Toaster 的 V3 皮肤 | 已完成（batch 2，直推 dev） | S | **是** |
| FE-2e | `chart-1..4` 色漂移 | 已完成（batch 1 PR，待合并） | S | **是** |
| FE-2f | `DataTableRowActions` 的 V3 皮肤 | 已关闭 | — | — |
| **FE-3** | 完整 Trace 树 / Memory 面板（总项） | 已完成（3a–3e） | L | 部分 |
| FE-3a | 节点 I/O 正文 | 已完成（batch 4，直推 dev，1e74461a） | M | 否（依赖 BE-1d 与脱敏决策） |
| FE-3b | MODEL 等更多 span 类型 | 已完成（batch 5，5178963d）：pydantic-ai WrapperModel 逐次真实计时，`schemaVersion=2`，v1 仍可读 | M | 否（需改契约） |
| FE-3c | 跨轮 Trace 视图 | 已完成（batch 4，直推 dev） | M | 否（依赖 BE-1c） |
| FE-3d | Portal 用户侧 Trace | 已完成（batch 5，5f7c8225）：管理端会话页展示 Portal Trace（结构与耗时，无 I/O）；终端用户侧不展示 | M | 否（依赖 BE-1b + 产品决策） |
| FE-3e | Studio Memory 面板 | 已完成（batch 4，直推 dev，4fc4eef6） | M | 否（依赖 BE-2a/2b） |
| **FE-4** | 窄屏触控 / 键盘 / 退出守卫 / 草稿登记（总项） | 已完成（4a–4d） | M | 是 |
| FE-4a | 390px 触控区 <44px | 已完成：batch 1 命中区达标；Playground 头 <sm 折行（Q6，bd3d7f45） | S | **是** |
| FE-4b | UserMenu 下拉的 Esc / 方向键 | 已完成（batch 1 PR，待合并） | S | **是** |
| FE-4c | 退出绕过未保存守卫 | 已完成 | — | — |
| FE-4d | 非 Studio 草稿未登记 dirty store | 已完成（batch 2，按 Q9 默认：仅弹窗，无页面级 blocker） | M | **是** |
| **FE-5** | CI 截图闸仍 V3、无 V4 闸 | 已完成：FE-5a + FE-5b | M | **是** |
| FE-5a | 增加 Studio V4 截图矩阵（命名与产物） | 已完成（batch 1 PR，待合并） | S | **是** |
| FE-5b | 可选：像素基线 `toHaveScreenshot` | 已完成：7 张基线（登录 1440/390、Agents、Studio Build/Runs/Versions、Studio Build 390），字体随仓库注入、关动画、maxDiffPixelRatio 0.01；CI 在 Playwright 官方镜像中比对（e82a1adb） | M | 是 |
| **FE-6** | 硬编码色 / 越档字号 / 无 lint（总项） | 已完成 | M | 部分 |
| FE-6a | 登录页 41 行 hex + 19 处任意色值 | 已完成（batch 2，按 Q4 默认：只 token 化、视觉不变） | S | 是（与 FE-1g 取舍） |
| FE-6b | 35 处 `text-[Npx]` 越档 | 已完成（9deda1b1、2542732b、91ad4c90）：全部归并到 token，`off-scale-px` 基线降为 0 | M | 否 |
| FE-6c | 无 lint / 脚本强制 | 已完成（batch 1 PR，待合并） | S | **是** |
| FE-DOC-1 | 文档漂移订正（README "V4 稿已有暗色"、CURRENT_STATE 340/368 等） | 已完成：①②③ batch 1；④ ROADMAP 订正 f8fe897a | S | **是** |
| **BE-1** | Java 侧 Trace 落库 | 已完成（1a–1e） | M | 部分 |
| BE-1a | ERROR 无 DONE 的轮落库 | 已完成（batch 2） | M | **是** |
| BE-1b | Portal 来源的 Trace 落库/可见性 | 已完成（batch 5，be52a1aa）：Portal 落库结构与时钟，不含节点 I/O，仅管理端可见 | M | 否（产品决策） |
| BE-1c | 跨轮聚合读接口（必要时独立表） | 已完成（batch 4，只读接口、不建表，a15c483b） | M | 否 |
| BE-1d | span input/output 的采集、截断与脱敏 | 已完成（batch 4，按 Q7 默认，7402558f） | L | 否（Python + Java + 契约） |
| BE-1e | Preview DONE.trace 落库 + 读回 | 已完成 | — | — |
| **BE-2** | Memory 后端 | 已完成（2a–2e） | L | 部分 |
| BE-2a | 按 Agent 的记忆开关/策略（现为硬编码开启） | 已完成（batch 4，V81，d4501c8b） | M | 是 |
| BE-2b | 管理端查看与治理接口 + 权限种子 | 已完成（batch 4，按 Q8 默认只给计数，不加权限种子，ee1109b5） | M | 是（依赖 2a 的字段更好） |
| BE-2c | 纳入已发布快照（Runtime Bundle） | 已完成（batch 4，默认 ON 不写入 JSON、旧 hash 不变，0faedfce） | M | 否（依赖 2a；注意 hash 兼容） |
| BE-2d | 保留/脱敏/审计策略 | 已完成（batch 5，80d09aab）：V82 审计表 + 审计接口；记忆保留期可配，默认不自动删除 | S | 否 |
| BE-2e | 用户级记忆存取与注入 | 已完成 | — | — |
| **BE-3** | 并发发布保护（V78） | 已完成（3a–3d） | M | **是** |
| BE-3a | 发布号竞争：行锁 + `DuplicateKeyException→409` | 已完成（batch 1 PR，待合并） | S | **是** |
| BE-3b | 前置条件 `expectedLiveRevisionNo`（Publish / Set-live / Restore） | 已完成（batch 1 Publish/Set-live；batch 2 补 Restore 前置条件） | S | 是（与 3a 同刀更好） |
| BE-3c | 前端 409 提示与自动刷新 | 已完成（batch 2） | S | 否（依赖 3b） |
| BE-3d | PG 并发集成测试 | 已完成（batch 1 PR，待合并） | S | 是 |

## 2. 前端

### FE-1 非 Studio 页面迁移 V4

**核对**：`design/v4/README.md` 写明"V4 稿**只有** Agent Studio，没有这些页面类型的设计：迁移前须先补 V4 稿或由用户拍板，数值不得凭空猜"。代码现状：全局壳仍按 V3 数值 `theme.css:74-85`（侧栏 13.75rem、折叠 4rem、顶栏 3.25rem、工作面 margin 0.5rem / radius 9px）。未迁移页面行数（`apps/admin-web/src/pages/*`，不含测试）：

| 目录 | 内容 | 约行数 |
|---|---|---|
| `pages/agents/` 非 Studio 部分 | 列表 `agentsPage.tsx` 428、创建 `agentCreatePage / agentCreateDialog`、概览/访问/基础/文件 | 约 2k（总 13.2k 中的 Studio 外部分） |
| `pages/ai/` | 模型通道、模型 API、知识库、MCP、Prompt 模板、Skills、用量、会话、Harness Lab、设置 | 11.9k |
| `pages/users, roles, permissions, menus` | 系统页 | 3.2k |
| `pages/login/` | 登录（含像素风场景） | 0.7k |
| `pages/operation, dashboard, analytics, config, developer, system` | 运营文件 + 4 个占位页（各 44 行） | 0.5k |

**FE-1a 如何取得设计稿（提案）**——这是整个 FE-1 的前置，也是唯一不依赖别的条目的：

1. **按骨架出稿，不按页面出稿**。`DESIGN_SYSTEM.md §4` 已定四种骨架：列表 / 设置 / 详情·编辑 / 工作台。再加"全局壳"和"登录"，共 6 张稿即可覆盖约 30 个页面。
2. 方式（任选，由 owner 定，见开放问题 Q1）：
   - **A（推荐）AI 辅助出稿**：用仓库已装的 `ui-ux-pro-max`（新视觉方向）和 `impeccable`（视觉审查）技能，以 `prototype.html` 的 token 为输入，产出 `design/v4/prototype-shell-list.html`、`prototype-settings.html`、`prototype-detail.html`、`prototype-login.html`；owner 看截图拍板。注意 `AGENTS.md` 规定"已有页优先 `DESIGN_SYSTEM.md`，不 `impeccable init`"，所以只借技能做稿，不新建 `PRODUCT.md/DESIGN.md`。
   - **B** owner 提供外部稿（Figma / 截图），由 bot 转成 HTML 原型与 token 差异表。
   - **C** 不出新稿：把已落地 Studio 的壳（顶栏 44 / 左栏 220 / 标题带）**外推**到全局壳，owner 逐页验收。风险：违反"数值不得凭空猜"，需要 owner 明确授权。
3. 产出落点：`docs/admin-web/design/v4/` 下新原型 + 在 `IMPLEMENTATION.md` 增 §32 记录；**这一步不改 `apps/admin-web`**。
4. 验收：每张稿有 1440 / 1024 / 390 三个断点、亮色（暗色见 FE-2a）、对比度表（沿用 §26 Q2 的方法，值要过 AA）；owner 书面确认。

**FE-1b–1g 迁移顺序**（稿定后）：1b 全局壳 → 1c 列表/创建 → 1f 系统页（结构最规整、最适合验证骨架）→ 1d 平台页 → 1e 观测页 → 1g 登录。每刀沿用 Studio 的做法：`theme.css` 作用域/变量先行，e2e 用 `getComputedStyle` 断言 token，文档同步 `DESIGN_SYSTEM.md`、`admin-web-design.mdc`、`CURRENT_STATE.md`。全局壳换肤会影响全站 86 个含 token 类的 tsx（§26 Q5），必须先决定 FE-2a/2c。

**依赖/阻塞**：FE-1a 阻塞 1b–1g；1b 阻塞 1c–1f 的最终外观。**独立交付**：仅 1a。

---

### FE-2 视觉项未落地

**FE-2a Studio 暗色** — 状态：未开始；体量 M；独立：否。
- 证据：`theme.css:198` 的 `:root:not(.dark) .studio-skin-v4` 只覆盖亮色；暗色 `.dark:95` 沿用 V3 值（Studio 暗色仍是紫主色，e2e `04` 钉了 `rgb(151,140,232)`）。`design/v4/prototype.html` **无暗色**（grep `dark` 零命中）。
- 阻塞：**没有暗色设计稿**，等于新设计，需 owner 拍板（§26 决策题 4 的三个选项；见 Q2）。
- 方案（若选"反相 zinc"）：在 `theme.css` 增 `.dark .studio-skin-v4` 块，约 30 个变量；v4 没定义的 17 个 token（popover×2、accent×3、info×4、chart×4 等）逐个取值。起点（均需过对比度）：
  ```css
  .dark .studio-skin-v4 {
    --primary: 250 250 250;            /* 墨→亮 */
    --primary-foreground: 24 24 27;
    --foreground: 250 250 250;
    --muted-foreground: 161 161 170;   /* zinc-400，需实测 ≥4.5 */
    --border: 63 63 70;
    --ring: rgb(250 250 250 / 0.9);    /* 注意 --ring 是完整颜色不是三元组 */
  }
  ```
  同时删除 `e2e/04` 里"暗色 Studio Publish 等于改动前"的钉子并改为新值。
- 验证：`pnpm test:e2e:mock`；对暗色 Build / Runs / Versions / 账户菜单 / 外观抽屉截图（1440 / 390）目检；脚本计算 §26 Q2 的 24 个文本对比对。

**FE-2b IBM Plex** — 状态：未开始；体量 M；独立：是（但与 FE-2c 同看宽度）。
- 证据：`assets/styles/font.css:7` 字体栈为 `Inter, 'Segoe UI', 'PingFang SC', …`，仓库**没有加载 Inter**（无 `@font-face` / 依赖），实际渲染系统字体；`markdownPromptEditor.tsx` 的 `EditorView.theme` 另写等宽栈。
- 状态说明：§27 用户已拍板"本轮不引入 Plex"，但 README 仍把它列为"落地时以 V4 为准"，口径冲突 → **需 owner 重新确认是否仍要做**（Q3）。
- 方案（若做，仅 Studio）：自托管 `@fontsource/ibm-plex-sans`（400/500/600 latin）+ `@fontsource/ibm-plex-mono`（400/500），约 44–58KB woff2，OFL 许可证随包保留；`font.css` 增 Studio 作用域栈并**补 CJK 兜底**（Plex 不含 CJK，原型实测等宽区中文落到 NSimSun）：
  ```css
  .studio-skin-v4 {
    font-family: 'IBM Plex Sans', 'PingFang SC', 'Noto Sans SC', 'Microsoft YaHei', system-ui, sans-serif;
  }
  .studio-skin-v4 .font-mono {
    font-family: 'IBM Plex Mono', ui-monospace, Consolas, 'PingFang SC', 'Noto Sans SC', monospace;
  }
  ```
  `index.html` 对 latin 400 woff2 `preload`；`markdownPromptEditor.tsx:160` 起同步。
- 风险：`font-mono` 全仓 95 处（Studio 48 处），Plex Mono 比 Consolas 宽约 9%，390 顶栏会再次溢出（刀 16 曾溢出 27px）。
- 验证：e2e `04` 的 390 顶栏溢出断言（含 dirty 态）；Runs / Versions 行不新增折行；自托管后本地与 CI 截图字体一致。

**FE-2c 圆角 4/5/7、字号 13.5/12.5/11/10.5 档** — 状态：未开始；体量 M；独立：否。
- 证据：原型 `border-radius`：4px×4、5px×2、6px×9、7px×2、8px×2；字号 11.5/12/12.5/13/11/10.5/… 并存。当前规范 `DESIGN_SYSTEM.md` / `admin-web-design.mdc` 的阶梯是圆角 6/8/9/10/12/16、字阶 10/12/14/16/20/24，与 V4 档位**冲突**；`pages/agents` 里仍有 `rounded-sm`（4px）5 处（agentWorkspaceLayout×2、AgentConfigLayout、agentAiPreviewCards、agentAiDebugInspector 各 1）。
- 阻塞：必须**先改规范**（DESIGN_SYSTEM §3/§13 + mdc），否则 FE-6c 的 lint 会与 V4 打架。
- 方案：在 `theme.css` 的 `@theme` 增加 Studio 专用 token（不覆盖全局 `--radius`）：
  ```css
  @theme inline {
    --radius-studio-xs: 4px;  --radius-studio-sm: 5px;  --radius-studio-md: 7px;
    --text-studio-2xs: 10.5px; --text-studio-xs: 11px;
    --text-studio-sm: 12.5px;  --text-studio-base: 13.5px;
  }
  ```
  Studio 组件把 `text-[13px]` 之类改成 `text-studio-base`（与 FE-6b 同批）。
- 验证：e2e `04` 增 `getComputedStyle` 断言；对 prototype.html 做并排截图。

**FE-2d sonner Toaster** — 状态：**已完成（batch 2）**；体量 S；独立：**是**。
- **实施记录（batch 2）**：新增 `router/studioPath.ts`（`isAgentStudioPath`，布局与 Toaster 共用）与 `components/admin/appToaster.tsx`（Studio 路由下 Toaster 加 `studio-skin-v4`）；`theme.css` 用 `:root:not(.dark) [data-sonner-toaster].studio-skin-v4` 覆写 sonner 的 `--normal-bg/-border/-text` 与阴影（实测：sonner 的 className 落在 toaster 容器上，变量可继承）。仅浅色，暗色随 Q2。e2e 断言 Studio 内 toast 底/边/字色为 V4 值、非 Studio 页无作用域类。
- 证据：`src/main.tsx:23` `<Toaster position="top-right" />` 渲染在 body 下，`.studio-skin-v4` 作用域盖不到；Studio 里 Publish / Save / Restore / Set live 都用 `toast.*`（`agentWorkspaceLayout.tsx`、`agentAiPromptPanel.tsx`、`AgentStudioVersionsPane.tsx` 等）。§27 记"Toaster 不处理"是**当时取舍**。
- 方案：新增 `components/admin/appToaster.tsx`，用路由匹配给 Toaster 挂作用域类（sonner 的 `className` 落在 toaster 容器上，toast 继承 CSS 变量；**实施时需实测变量继承**）：
  ```tsx
  import { useMatch } from 'react-router-dom'
  import { Toaster } from 'sonner'
  import { ROUTES } from '@/router/config/routePaths'

  export function AppToaster() {
    const inStudio = useMatch({ path: ROUTES.apps.agentDetailPattern + '/*' })
    return <Toaster position="top-right" className={inStudio ? 'studio-skin-v4' : undefined} />
  }
  ```
  `main.tsx` 把 `<Toaster …/>` 换成 `<AppToaster />`。若变量不继承，则在 `theme.css` 里补 `:root:not(.dark) .studio-skin-v4 [data-sonner-toast]` 显式取值。
- 验证：e2e `04` 在 Studio 内触发 Publish 成功 toast，断言背景/边框 computed 值；非 Studio 页 toast 不变。

**FE-2e chart-1..4 色漂移** — 状态：未开始；体量 S；独立：**是**。
- **实施记录（batch 1）**：新增 `pages/agents/chartPalette.ts`（兜底色板单一出处，对齐 theme.css `:root`），`agentAiPreviewChart.tsx` 改用它；因 admin-web 无 vitest，改用 `scripts/check-chart-palette.ts`（`pnpm test:chart-palette`，已接 CI）逐项断言与 `:root` 一致。
- 证据（已核对）：`agentAiPreviewChart.tsx:11-20` 兜底色 `37 99 235 / 124 58 237 / 22 163 74 / 234 88 12`；`theme.css:61-64` 浅色 `93 80 199 / 80 66 176 / 40 116 78 / 234 88 12`，深色 `:139-142` `151 140 232 / 167 139 250 / 74 222 128 / 251 146 60`。仅 chart-4 一致。兜底只在读不到变量时用，但注释写"回退 theme.css 浅色档原值"，**事实与注释不符**。
- 方案：把 `COLOR_FALLBACKS` 的 chart-1..4 改成 `theme.css` 浅色值；并加一个轻量单测，读取 `theme.css` 文本解析 `:root` 的 `--chart-N` 与兜底表比对，防再次漂移：
  ```ts
  // src/pages/agents/agentAiPreviewChart.test.ts（新增）
  import { readFileSync } from 'node:fs'
  it('chart fallbacks equal theme.css :root', () => {
    const css = readFileSync('src/assets/styles/theme.css', 'utf8')
    for (const n of [1, 2, 3, 4]) {
      const m = css.match(new RegExp('--chart-' + n + ':\\s*([0-9 ]+);'))
      expect(COLOR_FALLBACKS['--chart-' + n]).toBe(m![1].trim())
    }
  })
  ```
  （`COLOR_FALLBACKS` 需导出；Studio 亮色内 chart 是否改 v4 色，另见 §26"17 个 v4 未定义 token"，本条不扩。）
- 验证：`pnpm lint && pnpm build`、单测通过、图表卡目检。

**FE-2f `DataTableRowActions` 的 V3 皮肤** — 状态：**已关闭**。原因：核对引用方 `agentsPage.tsx`、`modelChannelsPane.tsx`、`modelChannelKeyPane.tsx`，**都不在 Studio 内**（Studio 内无触发位置，与 §27 一致）；随 FE-1c/1d 迁移全局页时自然换肤，无需单独条目。

---

### FE-3 完整 Trace 树与 Memory 面板

**现状**：契约 `AGENT_TRACE_CONTRACT.md` 只产 `AGENT` 根 + 真实 `TOOL` 两种 span（`types/ai.ts:992-1024`），`input/output` 恒 `null`；Playground 有 spans 才画轻量树；Studio Build 里"记忆"行是未来态占位（`AgentStudioBuildPane.tsx:282-284`，文案 `studio.build.capabilities.memoryFuture`）。

| ID | 做什么 | 依赖 / 阻塞 | 体量 |
|---|---|---|---|
| FE-3a | 节点 I/O 正文：树节点展开显示 `input/output`（截断、折叠、复制） | BE-1d（Python 采集 + 脱敏 + Java 体积上限）；契约形状已预留，**不必升 schemaVersion** | M |
| FE-3b | 增加 `MODEL`（LLM 调用）span 与 token/耗时 | **已完成（batch 5）**：`TimedModel` 包裹运行模型，request / request_stream 逐次记录真实起止；不记模型 I/O；`schemaVersion=2` | M |
| FE-3c | 跨轮 Trace：Runs 卡点开看整段会话的多轮树 | BE-1c 聚合读接口；`Conversations 冒充 Trace` 仍禁止 | M |
| FE-3d | Portal 用户侧 Trace | **已完成（batch 5，Q5）**：只在管理端会话页可见；Portal SSE 白名单仍剥 `trace` | M |
| FE-3e | Studio Memory 面板（替换"未来态"占位） | BE-2a/2b；占位行改成真实计数 + 开关 + 查看入口 | M |

方案要点：
- 树视图沿用 `agentAiDebugInspector.tsx`（704 行）里已有的轻量树，抽出 `<TraceTree spans>` 组件供 Playground 与 Runs 复用，避免两份。
- FE-3a 的 I/O 展示一律走"服务端已截断 + 前端只渲染文本"，不在前端做脱敏。
- FE-3e 的 Memory 面板按 Studio 现有 Capabilities 同屏面板模式（见 IMPLEMENTATION §9/§11）做，不新增路由。
- 验证：`e2e/04` 增"有 spans 展开 I/O"、"无 I/O 显示诚实空态"两例；契约变更必须同步 `AGENT_TRACE_CONTRACT.md` 与 Python `tests/test_trace_contract.py`、Java `AgentTraceWireTest`。

---

### FE-4 窄屏触控 / 键盘 / 守卫 / 草稿

**FE-4a 390px 触控 <44px** — 状态：进行中（头像、Tab 已达标）；S；独立：是。
- **实施记录（batch 1）**：Publish / Playground 按钮在 <sm 用伪元素把命中区扩到 44（Playground 仅图标，两侧各扩 4px），本体 32 高与顶栏 44 不变；e2e 断言 44x44 方框五点命中。**未做**：Playground 头 <sm 折行模型行（需 +16 高，等 Q6）。
- 已完成证据：头像 `header.tsx:~177` `max-sm:before:h-11` 伪元素扩命中（刀 20）；Studio Tab `agentWorkspaceLayout.tsx:402-403` `min-h/min-w 11`。
- 未完成：顶栏 Publish（`:253-262`）与 Open playground（`:240-247`）都用 `adminSecondaryButtonSmClass`（sm 档 28–32 高），<sm 仍 <44；390 下 Playground 头模型行被截断（`title` 补了但没折行）。
- 方案：沿用头像的"伪元素扩命中区"，不改视觉高度（顶栏高度被刀 16 用例钉在 44）：
  ```tsx
  className={cn(adminSecondaryButtonSmClass,
    'relative max-sm:before:absolute max-sm:before:inset-x-0 max-sm:before:top-1/2 max-sm:before:h-11 max-sm:before:-translate-y-1/2')}
  ```
  模型行折行：Playground 头 <sm 时 `flex-wrap`，模型 chip 单独一行（头高 +16，需 owner 接受，Q6）。
- 验证：e2e `04` 增 390 视口下用 `boundingBox` + 伪元素 `getComputedStyle(el,'::before').height` 断言 ≥44；顶栏不溢出。

**FE-4b UserMenu 下拉键盘支持** — 未开始；S；独立：是。
- **实施记录（batch 1）**：新增 `hooks/useMenuKeyboard.ts`（聚焦首项、↑↓ 循环、Home/End、Esc 还焦点、Tab 关闭），`UserMenu` 接入并补 `aria-haspopup`/`role="menu"`/`menuitem`；e2e 键盘用例。**与方案差异**：未改 `DataTableRowActions` 去复用该 hook（避免无关回归）。
- 证据：`header.tsx` 无 `onKeyDown`/Escape；下拉用 `mousedown` 外点关闭；对比 `DataTableRowActions.tsx:98,117` 已实现 Esc + `[role="menuitem"]` 方向键。
- 方案：复用 `tableHelpers.ts:22` 的 `[role="menuitem"]` 选择器与 `DataTableRowActions` 的键盘逻辑，抽成 `hooks/useMenuKeyboard.ts`（Esc 关闭并还焦点到触发钮；↑/↓/Home/End 移动；Tab 关闭）；下拉容器加 `role="menu"`、项加 `role="menuitem"`、触发钮加 `aria-haspopup="menu"`。
- 验证：e2e 增键盘用例（Tab 到头像→Enter→↓→Esc，断言焦点回触发钮）；`pnpm lint`。

**FE-4c 退出绕过守卫** — 状态：**已完成**。证据：`header.tsx:80-110` `useSyncExternalStore(subscribeUnsavedDirty…)`，`unsavedDirty = prop ?? storeDirty`；全局 Header 不传 prop 即走 store；e2e `04` 覆盖。残留（by design，不做）：401/会话过期跳登录页一律放行（`useUnsavedChangesGuard.tsx` "401 / 主动登出进登录页不得被草稿永久卡住"）。

**FE-4d 非 Studio 草稿未登记 dirty store** — **已完成（batch 2，Q9 取默认：只做弹窗关闭确认，不挂页面级 blocker）**；M；独立：是。
- **实施记录（batch 2）**：`FormDialog` 增可选 `dirty`：有草稿时按实例 key 登记 dirty store（Studio 离开守卫 / 退出登录确认可见），遮罩 / Esc / 右上角关闭先弹 `common.unsavedChanges` 确认；保存成功与显式"取消"按钮仍直接关。新增 `hooks/useDraftDirty`（打开时快照、结构比较）。已接入：Prompt 模板、链模板、菜单、模型通道（API Key 通道 / 模型条目 / 未归属模型）。e2e（`09`）覆盖未改直接关、Esc/遮罩弹确认、改回原值不拦。**未做**：页面级长表单（settings / mcpServers / knowledgeBases / userEdit）与全局 blocker——属 Q9 的另一选项；其余 FormDialog 调用方（多为删除确认或无本地草稿）未接。
- 证据：`useUnsavedDirtyKey` 只有 3 处引用（`agentAiPromptPanel`、`agentAiRuntimePanel`、`agentAiChainPresetSection`）；非 Studio 页面**不调用** `useUnsavedChangesGuard`，所以 `beforeunload` 和路由内跳转都不拦；`FormDialog` 有 28 个使用文件，表单草稿关闭即丢。
- 方案：分两层。①在 `FormDialog` 增可选 `dirty?: boolean` + 关闭时确认（复用 `common.unsavedChanges` 文案）；②对**页面级**长表单（`settingsPage.tsx` 651 行、`mcpServersPage.tsx` 1003 行、`knowledgeBasesPage.tsx` 1062 行、`promptTemplatesPage.tsx`、`userEditPage.tsx`）登记 `useUnsavedDirtyKey`，并在 `layouts/index.tsx` 的非 Studio 分支挂一次 `useUnsavedChangesGuard()`（现仅 Studio 布局调用）：
  ```tsx
  // FormDialog 调用方
  const dirty = !isEqual(form, initialForm)
  <FormDialog dirty={dirty} … />
  // 页面级
  useUnsavedDirtyKey('settings-form', dirty)
  ```
- 风险：全局挂 blocker 会让所有页面"有 dirty 才拦"，行为只在 dirty 时变化；需复查 401/登录例外仍有效。
- 验证：e2e 增：在 Prompt 模板编辑弹窗改字段→点遮罩/Esc→出现确认；在 settings 改字段→点侧栏链接→出现拦截；保存后不再拦。

---

### FE-5 CI 截图闸

- 证据：`.github/workflows/admin-web-ci.yml` 末段 `Gate 2 V3 screenshot matrix` → `pnpm test:e2e:gate2-shots`（`playwright.gate2-shots.config.ts` → `e2e/gate2-v3-shots.mock.spec.ts`，392 行，矩阵：浅 1440 / 深 1440 / 浅 1024 / 浅 390）→ 上传 `admin-web-gate2-v3-shots` artifact（保留 14 天）。全仓**无 `toHaveScreenshot`**；`e2e/artifacts/` 下 11 张 PNG 被 spec 写回、已入库，常驻"modified"噪声（§26 记过）。
- **FE-5a（S，独立）**：新增 `e2e/studio-v4-shots.mock.spec.ts` + `playwright.studio-v4-shots.config.ts`（拷贝 gate2 配置，改 `outputDir: tmp/design-v4`、`testMatch`），矩阵：Studio Build / Runs / Versions（含修订展开）/ 账户菜单 / 外观抽屉 × 浅 1440 / 浅 390 / 深 1440（深色沿用 V3 值，FE-2a 落地后再换）；每张旁写 `*.meta.json`（commit / viewport / theme / locale，沿用 gate2 约定）。CI 增一步并上传 `admin-web-studio-v4-shots`：
  - **实施记录（batch 1）**：`e2e/studio-v4-shots.mock.spec.ts` + `playwright.studio-v4-shots.config.ts`，`pnpm test:e2e:studio-v4-shots`，Build/Runs/Versions(+展开)/账户菜单/外观抽屉 × 浅 1440 / 浅 390 / 深 1440，每张 `*.meta.json`；CI 已增步并上传 `admin-web-studio-v4-shots`。只截图不做像素比对。
  ```yaml
      - name: Studio V4 screenshot matrix
        run: pnpm test:e2e:studio-v4-shots
      - name: Upload Studio V4 artifacts
        if: always()
        uses: actions/upload-artifact@v7
        with:
          name: admin-web-studio-v4-shots
          path: apps/admin-web/tmp/design-v4/
          if-no-files-found: warn
          retention-days: 14
  ```
  `package.json` 加 `"test:e2e:studio-v4-shots"`。**gate2 步骤保留**（非 Studio 页仍是 V3），待 FE-1 迁完再改名/下线。
- **FE-5b（M，可选）**：真像素基线 `toHaveScreenshot`。前提：字体一致（FE-2b 自托管后才可信，否则本地 Segoe UI 与 CI Linux 默认字体不可比）；基线 PNG 只能由 CI 容器生成并提交；用 `maxDiffPixelRatio: 0.01` 容抖动（§27 实测基线对基线也有角落抖动）。建议等 FE-2b 决定后再做。
- 验证：本地 `pnpm build && pnpm test:e2e:studio-v4-shots` 产出 artifact；CI 跑绿；故意改一个 token 确认截图变化（人工看图，直到 5b）。
- 注意：改 `.github/workflows/*` 属于需 owner 同意的变更。

---

### FE-6 硬编码色 / 越档字号 / 无强制

**FE-6a 登录页** — **已完成（batch 2，Q4 取默认：单做 token 化、视觉不变；FE-1g 重做时再定配色）**；S；独立：是。
- **实施记录（batch 2）**：`loginPage.tsx` 全部 hex / `bg-[#…]` / 白色与暗角 rgba 改 `rgb(var(--login-*))`，`theme.css` 新增 50 个 `--login-*`。**与方案差异**：场景现状不随主题变化，为保持视觉不变只在 `:root` 定义，未写占位深色值（深色专用值待 owner 看图）。海草 `PixelSeaweed` 原把 hex 拼进 className（无 `bg-`）从未生效，按"视觉不变"移除死字符串（要上色属视觉变更）。截图对比浅 1440 / 浅 390 / 深 1440：逐像素最大通道差 1/255（渐变取整），无可见差异。FE-6c 基线 hex 67 → 0。
- 证据（已核对）：`pages/login/loginPage.tsx` 有 41 行真 hex（如 `:192` `linear-gradient(… #dff6ff … #5ec0e8)`、`:198` `bg-[#ffe566]`、`:201` `boxShadow: '12px 0 0 #ffe566, …'`）+ 19 处 `bg-[#…]/text-[#…]` 任意色值；全仓其余文件**零**真 hex 色、零 Tailwind 原生色类。
- 方案：不改视觉，把场景色抽成 `theme.css` 的 `--login-*` 变量（浅/深成对，规范要求），组件里改 `bg-[rgb(var(--login-sun))]` 与 `style={{ background: 'var(--login-sky)' }}`：
  ```css
  :root { --login-sky-top: 223 246 255; --login-sky-bottom: 94 192 232; --login-sun: 255 229 102; }
  .dark { --login-sky-top: 30 41 59;    --login-sky-bottom: 15 23 42;    --login-sun: 250 204 21; }
  ```
  （深色值为占位，需 owner 看图定。）
- 验证：登录页亮/暗 1440/390 前后截图像素差应为 0（亮色）；`rg '#[0-9a-fA-F]{6}\b' src/pages/login` 零命中；e2e `01` 登录路径通过。

**FE-6b 35 处 `text-[Npx]`** — 未开始；M；独立：否（依赖 FE-2c）。
- 证据（已核对，合计 35）：`13px×12`、`11px×11`、`10px×6`、`19px×3`、`10.5px×3`。现行字阶 10/12/14/16/20/24：**仅 10px（6 处）在阶内，越档 29 处**；若 FE-2c 采纳 V4 档（13.5/12.5/11/10.5），则 11px 与 10.5px（14 处）转为阶内，13px（12 处）、19px（3 处）仍越档。分布：`agentAiPromptPanel` 5、`modelChannelOauthPane` 4、`AgentStudioVersionsPane` 4、`modelChannelKeyPane` 2、`embeddingRegistrationCard` 2、`agentWorkspaceLayout` 2、`agentOverviewPage` 2、`agentAiPreviewChat` 2、其余各 1。
- 方案：FE-2c 定档后，按 token 替换（见 FE-2c 的 `--text-studio-*` 或归并到 12/14）；一次一个文件夹，截图对比。
- 验证：`rg -c 'text-\[[0-9.]+px\]' src` 降为 0（或仅剩白名单）；FE-6c 的脚本绿。

**FE-6c 无 lint 强制** — 未开始；S；独立：**是**。
- **实施记录（batch 1）**：`scripts/check-design-tokens.mjs` + `scripts/design-token-baseline.json`（`pnpm test:design`，已接 CI）。**与方案差异**：本轮只实现 hex 与任意 `text-[Npx]` 两条规则（基线 hex 67 全在登录页、字号 35），未含「Tailwind 原生色类 / 任意值色」两条——待 FE-6a/6b 后再加。
- 证据：`eslint.config.js` 仅 `js.recommended + tseslint.recommended + react-hooks + react-refresh`，无任何颜色/字号规则；强制全靠 `.mdc` 与人工。
- 方案：仓库已有 `scripts/check-*.mjs` 约定（CI 里 `pnpm test:*` 逐个跑），沿用而不引入 ESLint 插件。新增 `scripts/check-design-tokens.mjs`，扫描 `src/**/*.{ts,tsx}`（跳过测试与注释行），规则：①真 hex（引号内 `#xxxxxx` 或 `-[#…]`）②Tailwind 原生色类 ③任意色值 `(bg|text|border|ring|fill|stroke)-\[(#|rgb|hsl|oklch)` ④越档 `text-\[Npx\]`。采用**棘轮**：基线文件 `scripts/design-token-baseline.json` 记录现有每文件命中数，**只允许减少**；登录页（FE-6a 前）与 FE-6b 的 35 处先进基线：
  ```js
  // scripts/check-design-tokens.mjs（骨架）
  const RULES = [
    ['hex', /['"\x60(:,\s]#[0-9a-fA-F]{6}\b/g],
    ['raw-palette', /\b(bg|text|border|ring|fill|stroke)-(slate|gray|zinc|neutral|red|rose|amber|green|emerald|blue|indigo|violet|purple|sky)-\d{2,3}\b/g],
    ['arbitrary-color', /\b(bg|text|border|ring|fill|stroke)-\[(#|rgb|hsl|oklch)[^\]]*\]/g],
    ['off-scale-px', /\btext-\[[0-9.]+px\]/g],
  ]
  // 对比 baseline：命中数 > 基线 → 退出码 1，并打印文件:行
  ```
  `package.json` 加 `"test:design": "node scripts/check-design-tokens.mjs"`；CI 在 `check route permissions` 之后加一步。
- 验证：先在干净 dev 上跑应零新增；在某文件故意加 `text-[#333]` 应失败；基线文件随 FE-6a/6b 逐步下调。

**FE-DOC-1 文档漂移订正**（S，独立）：①`design/v4/README.md` "V4 稿已有……Studio 暗色"改为"V4 稿无暗色；暗色需另行设计"；②`admin-web/CURRENT_STATE.md` 与 `README.md` 里 Playground "约 340" 与代码 368 不一致（§26 已记）；③`docs/website-services/AGENT.md` 仅 23 行且标题仍是 "SITE"（建议重写或并入 `CURRENT_STATE`）；④`ROADMAP.md` `last_verified: 2026-12-01` 已落后于 #294 / V79。验证：文档互链检查（`docs/README.md` 索引）。
- **实施记录（batch 1）**：①已改（README、CURRENT_STATE、DESIGN_SYSTEM 三处）；②复核发现 CURRENT_STATE 已写 23rem=368，无需改；③`AGENT.md` 已按 agent-app 现有 6 个 Controller 重写；④`ROADMAP.md` **未动**（未逐行复核其条目，不宜只改 last_verified）。

## 3. 后端

> 下一个可用 Flyway 版本：**V81**（`infra/src/main/resources/db/migration` 当前最高 `V80__refresh_agent_comments_and_triggers.sql`）。多条同时落地时按合入顺序顺延 V82、V83……；⚠ H2 测试镜像（`admin/src/test/resources/rbac/*h2*.sql`、`EntityTableColumnConsistencyTest`）需同步（历史上多次因此红灯，见 git 历史 `H2 镜像补 V61`）。RBAC 种子数有断言（权限集数目），新增权限码要同步 `AdminRbacSeedVerifyPgTest` 与相关期望。

### BE-1 Java 侧 Trace 落库

**已完成（BE-1e）**：Preview 流式 `DONE.trace` → `AdminAiPreviewServiceImpl.java:~591` `recordPreviewExchange` → `AdminAiConversationServiceImpl.java:126-165` 先落 ASSISTANT 再回填 `trace.conversationId / assistantMessageId`，写入 `agent_ai_message.agent_meta`（TEXT，V21）；读回 `GET …/messages`；测试 `AdminAiManagementMvcTest`、`AgentTraceWireTest`。

**BE-1a ERROR 无 DONE 的轮落库** — **已完成（batch 2）**；M；独立：是。
- **实施记录（batch 2）**：在流转发回调里遇到 `ERROR`（且无 DONE）时解析 `trace`，**只信** `status` ∈ error/cancelled/interrupted 且 `rootSpanId` 在 `spans` 中的树；可信则复用 `recordPreviewExchange` 落 USER + 空 content 的 ASSISTANT（`agent_meta.trace` 为失败树、usage 归零、不记账），并在转发 ERROR **之前**发 `CONVERSATION`（前端读到 ERROR 即停止读流）。**与方案差异**：未新增 `recordPreviewFailure`，复用现有方法；无迁移（`content` 为 `TEXT NOT NULL` 无 CHECK，空串合法）。落库异常只告警不影响 ERROR 透传。前端：会话面板与试聊恢复消息显示"本轮失败"，续聊 history 剔除失败轮（含其 USER）。契约 `AGENT_TRACE_CONTRACT` / `ADMIN_API_CONTRACT` 已同步。MVC 两例（落库 / 无 trace、completed、根 span 缺失均不落）。
- 证据：`AdminAiPreviewServiceImpl.java:~588` 只在 `StringUtils.hasText(doneReply)` 时落库，注释明写"失败/无 DONE 不落库、不发 CONVERSATION"；契约明说 ERROR 可带 `status=error` 同形 trace，但**不落**。
- 方案：流转发 lambda 里增加 `errorTrace` 捕获（`"ERROR".equals(event)` 时解析 `trace`，**只信真实根 / 已发生 TOOL**，ADR-0004）；流结束若 `doneReply` 为空且 `errorTrace != null`，调用新增 `AdminAiConversationService.recordPreviewFailure(agentId, conversationId, userMessage, runMeta)`：插入 USER 消息 + 一条 `ROLE_ASSISTANT` 消息，`content=""`，`agent_meta` 带 `trace.status="error"`。
  - 约束：先查 `agent_ai_message.content` 是否 NOT NULL / 有 CHECK；若有，需 **V81** 放宽或用占位文本（但占位会污染历史展示——更倾向放宽）。
  - Preview 的 `history` 由前端持有并回传（见 `AdminAiPreviewDtos` 注释），所以空 ASSISTANT 行**不会污染模型上下文**；但 Runs 列表/Conversations 读侧要把 `trace.status=error` 的助手行渲染成"失败轮"而不是空气泡。
- 验证：新增 `AdminAiManagementMvcTest` 用例（ERROR 事件带 trace → 落库 1 条 USER + 1 条 `agent_meta.trace.status=error`；无 trace 的 ERROR 仍不落）；e2e `04` 增 Runs 展示失败轮。

**BE-1b Portal 来源 Trace** — **已完成（batch 5，Q5 拍板）**：落库只留结构与时钟（`AgentRunMeta.withPortalTrace()` → `AgentTrace.withoutIo()`），管理端会话页可见，终端用户不可见；M；独立：否（产品决策 Q5）。
- 证据：契约"Portal 站点 SSE 白名单不转发 `trace`，Portal 落库剥掉 `trace`"；`AgentAiConversationServiceImpl.java:~835` 传 `runMeta.trace()` 前已剥除。
- 方案（推荐）：**落库但不下发给终端用户**：Portal 落库保留 `trace`，SSE 白名单仍不转发；管理端 `AdminAiConversationController`（平台"会话"页）读 `source=PORTAL` 会话时可见 Trace，权限沿用 `admin:ai-conversation:list`（现有权限码，见 `admin/src/main` 引用）。风险：Portal 流量大，`agent_meta` 体积增长，需配 BE-1d 的体积上限与保留期（见 Q5/Q7）。
- 验证：Portal 对话后 DB 中 `agent_meta.trace` 存在；Portal 接口响应与 SSE **不含** `trace`（回归断言）；管理端会话详情可读。

**BE-1c 跨轮聚合读接口** — 已完成（batch 4：按"先不建表"方案落地）；M；独立：否（FE-3c 的后端）。
- 现状：trace 嵌在每条 ASSISTANT 的 `agent_meta` 里，无独立表；契约禁止"Conversations 冒充 Trace"。
- 方案（先不建表）：新增只读 `GET /api/admin/agents/{agentId}/ai/conversations/{conversationId}/traces`，按 `message.id` 升序返回 `[{messageId, trace}]`（只含有 trace 的助手行），读权限与会话详情一致。仅当出现按 `traceId` / 时间 / 状态的**检索**需求或 `agent_meta` 过大时，再建表（**V82**，示例）：
  ```sql
  CREATE TABLE agent_ai_run_trace (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      agent_id BIGINT NOT NULL REFERENCES agent(id),
      conversation_id BIGINT,
      message_id BIGINT,
      trace_id VARCHAR(64) NOT NULL UNIQUE,
      source VARCHAR(16) NOT NULL,        -- ADMIN_PREVIEW / PORTAL
      status VARCHAR(16) NOT NULL,        -- completed / error / cancelled / interrupted
      started_at TIMESTAMPTZ NOT NULL,
      duration_ms INTEGER,
      trace_json JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_run_trace_agent_started ON agent_ai_run_trace (agent_id, started_at DESC);
  ```
  需配回填与双写期，**不建议现在做**。
- 验证：MVC 测试 + 空会话 / 无 trace 旧消息返回空数组。

**BE-1d span input/output 采集** — 已完成（batch 4，按 Q7 默认）；L；独立：否。
- 现状：`input/output` 形状已预留恒 `null`（`types/ai.ts:1001-1003`、契约"默认 null"）。
- 方案：Python `run_trace.py` 在 TOOL span 采集参数与结果摘要，**服务端截断**（建议 input/output 各 ≤2KB，整条 trace ≤64KB，超出写 `"…[truncated]"` 并在 `attributes.truncated=true`），**脱敏**（复用 `mcp_tools.py` 的内部凭据 denylist 思路；知识库检索结果只存 id + 摘要）；Java 侧写前再校验体积；契约更新 `I/O` 段。不升 schemaVersion（字段已存在）。
- 阻塞：数据治理决策（Q7：是否允许把用户消息内容的工具入参落库）。
- 验证：`tests/test_trace_contract.py` 增截断/脱敏用例；Java `AgentTraceWireTest` 增超长 I/O；e2e 展示截断标记。

### BE-2 Memory 后端

**已完成（BE-2e）**：`V26__site_user_memory.sql`（现表名 `agent_user_memory`）、`AgentUserMemoryServiceImpl`（`STORE_LIMIT=50`，内容 ≤500 字）、`AgentAiController:163-177` 的 `GET/DELETE /api/agent/{agentId}/ai/memories`（含清空）、`AgentAiServiceImpl:264` 每轮注入 `recentContents`、Python `agent/memory.py` 抽取（≤3 条×80 字、不抽凭据）、Portal `/memories` 页。

**缺口（Studio 层）**——核对发现：`AgentAiServiceImpl:~525` `memoryEnabled` 被**硬编码** `Boolean.TRUE`；抽取开关只有全局 env `agent_memory_extraction_enabled`（`api/internal.py:603`）；Admin Preview 不读不写记忆；管理端没有任何记忆接口；发布快照 `AgentRuntimeBundle`（`SCHEMA_VERSION=1`）不含记忆策略。

**BE-2a 按 Agent 的记忆开关/策略** — 已完成（batch 4）；M；独立：是。
- 方案：**V81** 给 `agent` 增列（工作副本字段，与 Prompt 等同级）：
  ```sql
  ALTER TABLE agent
      ADD COLUMN memory_mode VARCHAR(16) NOT NULL DEFAULT 'ON';  -- OFF / READ_ONLY / ON
  COMMENT ON COLUMN agent.memory_mode IS 'Agent 记忆策略：OFF 不注入不抽取；READ_ONLY 只注入；ON 注入+抽取';
  ALTER TABLE agent ADD CONSTRAINT ck_agent_memory_mode CHECK (memory_mode IN ('OFF','READ_ONLY','ON'));
  ```
  默认 `ON` 保持现行为（存量零变化）。Java：`AgentAiServiceImpl` 按 `memory_mode` 决定是否取 `recentContents`、传 `memoryEnabled` 与"本轮是否抽取"（需给 Python 请求增 `memoryExtractionEnabled` 字段，缺省沿用全局 env）；管理端：`PUT /api/admin/agents/{agentId}/ai/memory-policy`，body `{ "memoryMode": "OFF|READ_ONLY|ON" }`，权限 `admin:agent:update`（复用，不新增）；`GET` 并入现有 runtime/工作副本读取 DTO。
- 验证：MVC 测试三种模式；Python `test_*` 增"不抽取时 `extracted_memories=[]`"；存量迁移后 `memory_mode='ON'` 行为等价（`MigrationBackfillVerifyPgTest` 增断言）。

**BE-2b 管理端查看与治理** — 已完成（batch 4，按 Q8 默认）；M；独立：是。
- 方案：`GET /api/admin/agents/{agentId}/ai/memories?page=&size=&userId=`（分页，`PAGINATION_CONTRACT` 口径）返回 `id / userId / content(截断展示) / sourceConversationId / createdAt`；`DELETE …/memories/{memoryId}`；`DELETE …/memories?userId=`（按用户清空）。权限新增 `admin:ai-memory:list`、`admin:ai-memory:update`（沿用现有 `list/read/update` 命名，如 `admin:ai-conversation:list`、`admin:ai-model:update`） → **V81（或 V82）种子迁移**，参照 `V17/V18/V46` 的种子写法，并同步 RBAC 种子数断言与 H2 镜像。审计：删除写 `log.info` 含操作人（现有 `currentUserIdSupplier`）。
- 注意：用户记忆属个人数据，管理端默认只展示摘要，不提供导出；Q8。
- 验证：MVC 权限用例（无权限 403）；非本 agent 的 memoryId 返回 NOT_FOUND。

**BE-2c 纳入已发布快照** — 已完成（batch 4）；M；独立：否（依赖 2a）。
- ⚠ **hash 陷阱**：`AgentRuntimeBundleCodec.contentHash` 对规范化 JSON 取 SHA-256，**新增字段会让所有存量 agent 的"工作副本 vs live"判定变成"有未发布改动"**，并让"与 live 同 hash → 409"失效。方案：新增字段 `memoryMode` 在值为默认 `ON` 时**不写入规范 JSON**（缺省即默认），仅非默认才写；`SCHEMA_VERSION` 保持 1（向后兼容、读侧缺省为 ON）。必须有"存量 bundle 的 hash 不变"的单测。
- 验证：`AgentRuntimeBundleCodec` 单测（默认值 hash 与改动前逐字相同）；Publish → live 切换后 Portal 按 live 的 `memoryMode` 生效；Restore 把 `memoryMode` 回写工作副本。

**BE-2d 保留/脱敏/审计** — **已完成（batch 5，Q8 拍板）**：Flyway V82 `agent_memory_audit_log`（VIEW_SUMMARY / UPDATE_POLICY / RETENTION_PURGE，不记正文与终端用户标识）；`GET .../ai/memories/audit`（`admin:ai-prompt:read`）；`AGENT_MEMORY_RETENTION_DAYS` 默认 0＝不自动删除，>0 时定时软删除并审计条数。S；独立：否。以下为原记录：现状：每 (agent,user) 保留最近 50 条（应用层）、软删除、会话删除后 `source_conversation_id` 置空。待定：是否加 TTL（`created_at < now()-N` 清理任务）、是否记录删除审计表。需 Q8 决策，默认**不加**。

### BE-3 并发发布保护（V78）

**核对（读 `AdminAgentPublishedRevisionServiceImpl.java:70-123,:312`）**：
- `publish`：先 `requireAgent` 读 agent（带 `version`），`nextRevisionNo` = 读最大号 +1，再 `insert` 修订、`agentMapper.updateById`。两个并发请求都读到同一个最大号 → 第二个 `insert` 命中唯一约束 `uk_agent_ai_published_revision_agent_no`（V78）→ `DuplicateKeyException`。`GlobalExceptionHandler.java:59` 只处理 `BusinessException` 等，其余 `Exception` → **HTTP 500 `SYSTEM_ERROR`**，且错误是"事务已回滚"，数据不坏，但体验是 500。
- `setLive` / `restore`：靠 `AbstractAuditableEntity.@Version` + `OptimisticLockerInnerInterceptor`，`updateById==0→CONFLICT(409)`。能防"同时写"，但**防不了"基于过期视图操作"**：B 打开 Versions 页看到 live=r3，A 已发布 r4，B 点"设为 r2"成功（并不冲突），B 并不知道 live 刚被 A 改过。
- 不是问题的：数据一致性（唯一约束 + 事务兜底）、修订表 append-only 触发器。
- 旁注：agent 行的任何无关更新（改名等）也会 bump `version`，使并发中的 publish 误报 409，属可接受的保守行为。

**BE-3a 发布号竞争** — 未开始；S；独立：是。方案（无需迁移）：在 `publish` 开头对 agent 行加悲观锁串行化同 agent 的发布，并兜底映射唯一冲突：
- **实施记录（batch 1）**：`requireAgentForUpdate`（`FOR UPDATE`）用于 publish / setLive / restore；publish 插入的 `DuplicateKeyException` → `BusinessException(CONFLICT)`。
  ```java
  // AdminAgentPublishedRevisionServiceImpl（示意）
  private AdminAgentEntity requireAgentForUpdate(long agentId) {
      AdminAgentEntity agent = agentMapper.selectOne(
              new LambdaQueryWrapper<AdminAgentEntity>()
                      .eq(AdminAgentEntity::getId, agentId)
                      .last("FOR UPDATE"));
      if (agent == null) throw new BusinessException(ErrorCode.NOT_FOUND);
      return agent;
  }
  // publish / setLive / restore 第一行改用 requireAgentForUpdate
  // 兜底：insert 处
  try { revisionMapper.insert(row); }
  catch (DuplicateKeyException ex) { throw new BusinessException(ErrorCode.CONFLICT); }
  ```
  备选：`SELECT pg_advisory_xact_lock(agentId)`；H2 测试库不支持 `FOR UPDATE` 的差异需在 MVC 测试里用 mock，真并发走 3d 的 PG 测试。`@Transactional` 已在方法上（`:70` `:104`）。

**BE-3b 前置条件** — **已完成（batch 1 + batch 2）**；S；独立：是。端点形状（向后兼容，字段可选）：
- **实施记录（batch 2）**：Restore 接受可选 body `{expectedLiveRevisionNo?, expectedWorkingCopyHash?}`，持锁后比较；live 不符 → 409 + `data.currentLiveRevisionNo`（与 publish/set-live 同形），工作副本哈希不符 → 409 + `data.currentWorkingCopyHash`（`AdminWorkingCopyConflictException`）。前端 Restore 只带 `expectedWorkingCopyHash`。`ADMIN_API_CONTRACT.md` 已更新；MVC 两例。
- **实施记录（batch 1）**：Publish 与 Set-live 请求体新增可选 `expectedLiveRevisionNo`（从未发布=0，缺省不校验，负数 400），不一致 → 409 + `data.currentLiveRevisionNo`（`AdminLiveRevisionConflictException` + 专用 handler，不改 common）。**未做**：Restore 的 `expectedWorkingCopyHash` 前置条件（Restore 只有 3a 的行锁）。无迁移。
  ```
  POST /api/admin/agents/{agentId}/ai/published-revisions
       body: { "note": "…", "expectedLiveRevisionNo": 3 }     // 缺省/null=不校验（旧客户端不变）
  POST …/published-revisions/{revisionNo}/set-live
       body: { "expectedLiveRevisionNo": 3 }
  POST …/published-revisions/{revisionNo}/restore            // 恢复到工作副本；前置条件取 expectedWorkingCopyHash（可选）
  409 body: { "code": "CONFLICT", "message": "…", "data": { "currentLiveRevisionNo": 4 } }
  ```
  `AdminAgentPublishRequest`（现仅 `note`，`AdminAgentPublishedRevisionDtos.java:13`）加 `Integer expectedLiveRevisionNo`；服务端在持锁后比较 `agent.getLiveRevisionNo()`（`null` 与"从未发布"用 `0` 表示）。**不新增列、不新增迁移**；也不复用 `agent.version`（V78 注释已明确不复用）。需同步 `ADMIN_API_CONTRACT.md:24` 与 `API_CHANGE_POLICY.md`（可选字段属兼容变更）。
- 验证：MVC：期望值不符 → 409 且 `data.currentLiveRevisionNo` 正确；缺省 → 行为同旧；符合 → 成功。

**BE-3c 前端 409 提示** — **已完成（batch 2）**；S；独立：否。
- **实施记录（batch 2）**：`ApiError` 带回 `data`；新增 `pages/agents/revisionConflict.ts` 区分旧 409（`data` 为空：无变更 / 已是线上）与新 409（`data.currentLiveRevisionNo` / `data.currentWorkingCopyHash`）。Publish 与 Set-live 发送 `expectedLiveRevisionNo`（取自页面已加载的 working-copy / revisions），过期 → 专用提示并 `invalidateQueries` 刷新 revisions 与工作副本。i18n zh/en/ja。e2e mock 两例。
- 原方案：现状：`AgentStudioVersionsPane.tsx:649-653` 把 409 一律显示"已是线上"（`studio.versions.setLiveAlready`），`agentWorkspaceLayout.tsx:132` 的 Publish 409 提示"无变更"。**两种 409 含义不同**，需用 `data.currentLiveRevisionNo` 区分："与 live 一致"（旧语义）vs "线上版本已变（现为 rN）"（新语义），后者提示并 `invalidateQueries` 刷新 revisions / working-copy-snapshot；API 层 `aiAgentRuntimeApi.ts:131,171` 把 `liveRevisionNo` 作为 `expectedLiveRevisionNo` 传入。i18n 增 zh/en/ja 三条。验证：e2e mock 构造 409 + data，断言文案与刷新。

**BE-3d PG 并发集成测试** — 未开始；S；独立：是。放在 `persistence-verify-pg` profile（CI `backend-ci.yml:60` 单独步骤，`AdminAgentPersistenceVerifyPgTest` 同风格）：两个线程用 `CountDownLatch` 同时 `publish` 同一 agent（内容不同需先改工作副本），断言：**一成功一 409、无 500、修订号连续、`live_revision_no` 等于较大者**；再测 `setLive` 与 `publish` 交叉。运行：`mvn -B -ntp -Ppersistence-verify-pg test`（工作目录 `services/website-services`）。
- **实施记录（batch 1）**：`AdminAgentPublishConcurrencyVerifyPgTest`（tag verifyPg）三例；变异验证：去掉 `FOR UPDATE` 后 2 例失败。本机无 Docker，是对本机 PG 17（`VERIFY_PG_*`）跑的，**CI 的 Testcontainers 路径未在本机验证**。

## 4. 建议优先级（独立、低风险优先，分 4 批）

**批 1 — 零决策、可立刻并行（均独立，S）**
1. **BE-3a + 3b + 3d**：并发发布保护（无迁移、向后兼容；3c 紧随）。
2. **FE-2e** chart 色漂移 + 单测。
3. **FE-6c** design-token 棘轮脚本（先把现状写进基线，阻止继续恶化）。
4. **FE-5a** Studio V4 截图矩阵。
5. **FE-4a** 390 触控区（头像/Tab 已做，补 Publish/Playground 按钮）、**FE-4b** UserMenu 键盘。
6. **FE-DOC-1** 文档漂移订正。

**批 2 — 只需 owner 回答一个小问题即可开工（M 以内）**
- **BE-3c**（接 3b）、**FE-2d** Toaster 作用域（Q 无，需实测）、**FE-4d** 非 Studio 草稿保护（Q9 范围）、**BE-1a** ERROR 轮落库（先查 `content` 约束）、**FE-6a** 登录页 token 化（Q4：是否与 FE-1g 合并）。

**批 3 — 设计先行（决定后续 L 级迁移）**
- **FE-1a** 出 V4 设计稿（Q1）→ 同时拍板 **FE-2a** 暗色（Q2）、**FE-2b** Plex（Q3）、**FE-2c** 圆角字号档 → 然后才有 **FE-1b…1g** 与 **FE-6b**；**FE-5b** 像素基线随 2b。

**批 4 — 新能力、跨 Java/Python/前端，需产品与数据治理决策**
- **BE-2a/2b → BE-2c → FE-3e**（Memory：开关→治理→进快照→面板）；**BE-1d → FE-3a**（节点 I/O）；**BE-1b → FE-3d**（Portal Trace）；**BE-1c → FE-3c**（跨轮）；**FE-3b**（MODEL span）。

### 4.1 batch 4 执行记录（2026-12-16，直推 dev，无 PR）

owner 未回答 Q5/Q7/Q8，按以下**保守默认**实施；owner 改主意时按条回滚或追加：

- **Q7（BE-1d / FE-3a）节点 I/O**：只在 `ADMIN_PREVIEW` 采集 TOOL 节点 I/O，Portal 恒不采；先按敏感键名脱敏为 `[redacted]`，再截断并追加 `…[truncated]`、标 `attributes.ioTruncated`。上限可配置：Python `AGENT_TRACE_IO_MAX_CHARS`（默认 2000，0 关闭）；Java 落库兜底 `AGENT_TRACE_IO_STORE_MAX_CHARS`（默认 4000）与整树预算 `AGENT_TRACE_IO_STORE_MAX_TOTAL_CHARS`（默认 64000，超出置 null 标 `ioDropped`）。知识检索输出不摘录（`outputOmitted`）。`schemaVersion` 仍为 1。**未做保留期**（90 天清理需另定）。
- **Q8（BE-2b）记忆治理**：管理端默认**不能读用户记忆正文**，只给 `{memoryMode, memoryCount, userCount, lastCreatedAt}`；不加删除/导出接口、不加新权限码与种子迁移（复用 `admin:ai-prompt:read/update`）；BE-2d（TTL / 删除审计）不做。文档未要求审计通道，故未建。
- **Q5（BE-1b / FE-3d）Portal Trace**：不在范围，未做；Portal SSE 仍剥 `trace`，Portal 落库仍不留 trace。
- **FE-3b（MODEL span）**：未做。契约禁止无证据的半真实 kind，需先拿到 pydantic-ai 逐次模型调用的真实计时证据，并升 `schemaVersion=2`（Python / Java / admin-web 三端同时改），超出本批保守范围。
- Flyway：本批只新增 **V81**（`agent.memory_mode`），未改既有迁移。
- 顺带修复：dev 上 admin-web 既有 7 个 lint 错误（c3d69b12，恢复 admin-web-ci 后续步骤）；agent-services-ci 既有红（`.env.example` 漏项、ruff import 排序、pip-audit 的 dnspython / OpenTelemetry 漏洞，7eb91bab、5c339722）。

### 4.2 batch 5 执行记录（2026-12-16，owner 拍板"按推荐来"，直推 dev，无 PR）

owner 对开放问题的拍板（覆盖 `4.1 的保守默认）：

- **Q5（BE-1b / FE-3d）**：Portal 对话落库 Trace，**只留结构与时钟**，不含工具 / 模型 I/O；沿用现有 Trace 契约与上限；只在管理端会话页可见，终端用户不可见。提交 be52a1aa、5f7c8225。
- **FE-3b**：只在 Python 能真实测得逐次调用计时的地方加 MODEL span。实测可行（pydantic-ai `WrapperModel` 包住运行模型，`request` / `request_stream` 起止即真实计时，流式在流读完或出错时结束），故实施；Python / Java / admin-web 三端升 `schemaVersion=2`，v1 旧 Trace 仍可读（v1 中出现 MODEL 由读侧丢弃）。不记模型 I/O。提交 5178963d。
- **Q8 / BE-2d**：管理端记忆查看 / 操作写审计（V82）；记忆保留期可配，**默认不自动删除**。提交 80d09aab。
- **Q7 保留期**：Trace 节点 I/O 摘录默认保留 **30 天**（`AGENT_TRACE_IO_RETENTION_DAYS`，`<=0` 关闭）；定时任务只清摘录字段（input/output 置 null、标 `ioExpired`），Trace 保留。提交 36dee72b。
- **Q6（FE-4a）**：采纳文档推荐——<sm 时 Playground 头 `flex-wrap`、模型行单独一行，头高 +16（48 → 64）。提交 bd3d7f45。
- **Q1–Q3（FE-1 / FE-2a / FE-2b）**：非 Studio 页面以现有 `DESIGN_SYSTEM.md`、`.cursor/rules/admin-web-design.mdc` 与 Studio V4 样式为设计源（即 Q1 的 C：把 Studio 的壳与 token 外推），**只做亮色**（不做新暗色），字体沿用设计文档（不引入 IBM Plex）；逐页迁移、更新截图、token 棘轮保持 0 hex。

- **batch 3 页面迁移（FE-1，续于 batch 5）**：FE-1b 208ef9ae（全局壳 + 全站亮色 token）；FE-1d 50093895、e2fa6923；FE-1e 44f236db；FE-1c / FE-1f 核对后无需改码。截图只提交 FE-1b 的有意变更，其余重生成截图属渲染噪声已还原。hex 棘轮保持 0。**未做**：FE-6b 的 35 处越档 `text-[Npx]`（依赖 FE-2c 圆角 / 字号档决策，owner 未拍板）、登录页重设计。

- **FE-2c 拍板（按推荐执行）**：V4 圆角 / 字号档全站采用，均定义为 token。FE-6b 归并：10→`text-v4-micro`（10，不变）、10.5→`text-v4-2xs`（不变）、11→`text-v4-xs`（不变）、13→`text-v4-base`（13.5，+0.5）、19→`text-v4-title`（20，+1）。登录像素风场景保留；暗色保持现状；设计系统允许的 10 / 14 圆角不动。

**V4 收尾状态**：无开放项。原先的 4 条非阻塞尾项已于 2026-12-16 全部完成（owner："继续，都做"），见 §4.3。

### 4.3 收尾执行记录（2026-12-16，直推 dev，无 PR）

- **FE-DOC-1 ④**：ROADMAP 订正（last_verified、#110 / #127 / #153 已关、#152 仍开，新增 V4 / #148 / #294 行），f8fe897a。
- **Q4 / FE-1g**：登录页 V4 亮色重做，新增 `e2e/11-login-v4.mock.spec.ts`（墨色主按钮、≥44px 目标、焦点可见、校验、390 布局、登录请求体与跳转），de52e81c。
- **FE-5b**：像素基线 `pnpm test:e2e:visual`（`playwright.visual.config.ts`、`e2e/visual/`），CI 新增 `visual-baseline` job（`mcr.microsoft.com/playwright:v1.64.1-noble`，不走 apt）；主 job 浏览器安装加缓存，`--with-deps` 失败（packages.microsoft.com 403）时退回只装 Chromium，e82a1adb。升级 `@playwright/test` 时须同步镜像标签；有意改版时用 `--update-snapshots` 重生成并提交。
- **Q11 分支清理**：12 条旧 harness 远端分支先打带注释 tag `archive/<分支名>` 推到 origin，核对 origin 上 tag 指向同一 SHA 后才删除远端分支。`dependabot/*` 等其他分支未动。

| 分支 | 删除前 tip SHA | 归档 tag |
|------|----------------|----------|
| `feat/harness-lab-evals-api` | `ecd3c3b746f9c1181272eeab9bc8f30e510168cf` | `archive/feat/harness-lab-evals-api` |
| `feat/harness-lab-java-proxy` | `9dd592edfb9719ece3b7adc68d033b4967815f5a` | `archive/feat/harness-lab-java-proxy` |
| `feat/harness-lab-web` | `6382ab32e02cba25ea0d74c99e6459475772bb07` | `archive/feat/harness-lab-web` |
| `feat/harness2-global-budget` | `f433c6ddf658ac577ffa6535a5c39a8b35cef0fd` | `archive/feat/harness2-global-budget` |
| `feat/harness2-release-judge` | `31a88d182e0ca8f47e7c63b2f61a4e5d961ec4bb` | `archive/feat/harness2-release-judge` |
| `feat/harness2-three-arm-experiment` | `b22a51f68043da260d9a282cec49afa88e63e8b4` | `archive/feat/harness2-three-arm-experiment` |
| `fix/harness2-eval-release-gate` | `66855391558f63bfc65f2653a698fb01691b5bb9` | `archive/fix/harness2-eval-release-gate` |
| `fix/harness2-evidence-usage` | `35bbf7899115779ea2db9141a6906ca25237ba54` | `archive/fix/harness2-evidence-usage` |
| `fix/harness2-hardening` | `32bf6361be4bc22b74d112e38126a12e27c8e467` | `archive/fix/harness2-hardening` |
| `fix/harness2-identity-binding` | `4d998bdf2661e8020629a2a0e0668709d7e77c0f` | `archive/fix/harness2-identity-binding` |
| `fix/harness2-official-selection-reflect` | `18930b9f222bec07e687215dd8c67de47dcaa1ff` | `archive/fix/harness2-official-selection-reflect` |
| `fix/harness2-review-batch` | `471ec771d22d3c07086c82f10dd92f607b9206c4` | `archive/fix/harness2-review-batch` |

恢复某条分支（tag 是注释 tag，需取其指向的提交）：

```bash
git fetch origin tag archive/<分支名>
git push origin 'refs/tags/archive/<分支名>^{commit}:refs/heads/<分支名>'
```


## 5. 开放问题（需 owner 回答）

- **Q1（FE-1a）** **已拍板（batch 5）**：以 DESIGN_SYSTEM / admin-web-design.mdc / Studio V4 样式为设计源（C）。 V4 稿怎么来：A AI 辅助出 6 张骨架稿 / B 你提供外部稿 / C 把 Studio 的壳外推到全局壳？推荐 A。
- **Q2（FE-2a）** **已拍板（batch 5）**：只做亮色，不新做暗色。 Studio 暗色：①反相 zinc 新设计 ②继续沿用 V3 暗色（接受暗色仍是紫主色）③暂时禁用 Studio 皮肤的暗色分支。V4 原型无暗色稿。
- **Q3（FE-2b）** **已拍板（batch 5）**：不引入 IBM Plex，沿用设计文档字体。 IBM Plex：§27 你曾拍板"本轮不引入"，现在是否仍要做？做的话仅 Studio 还是全局？接受等宽单元格变宽约 9% 吗？
- **Q4（FE-6a / FE-1g）** **已拍板并完成**：按 V4 亮色重做，像素场景保留（de52e81c）。 登录页近期会按 V4 重做吗？会的话 FE-6a 并入 FE-1g，不单做。
- **Q5（BE-1b / FE-3d）** **已拍板并完成（batch 5）**：落库结构与时钟，仅管理端可见。（batch 4 暂按"不做"默认，见 §4.1）Portal 对话的 Trace：是否落库？是否让**终端用户**可见，还是只让管理端排障可见（推荐后者）？
- **Q6（FE-4a）** **已拍板并完成（batch 5）**：接受 +16px。 接受 390 下 Playground 头为容纳模型行而增高 16px 吗？
- **Q7（BE-1d）** **已拍板并完成（batch 5）**：摘录保留 30 天（可配），到期只清摘录。（batch 4 已按"仅 Preview + 脱敏 + 可配置截断"默认实施，保留期未定，见 §4.1）是否允许把工具入参/结果（可能含用户内容）落库？大小上限与保留期怎么定（提议每 span ≤2KB、整条 ≤64KB、保留 90 天）？
- **Q8（BE-2b/2d）** **已拍板并完成（batch 5）**：加审计；保留期可配，默认不自动删除；正文仍不可读。（batch 4 已按"只给计数、不加 TTL/审计"默认实施，见 §4.1）管理员能否查看终端用户的记忆全文？是否需要 TTL 与删除审计？
- **Q9（FE-4d）** 非 Studio 页面的草稿保护范围：只做 `FormDialog` 关闭确认，还是连页面级长表单一起做（会在全局挂 blocker）？
- **Q10（流程）** **已关闭**：本文入库并作为 V4 唯一跟踪源，不另开 Issue。 本文按仓库约定只是 DRAFT。是否把批 1–2 各条开成 GitHub Issue（#148 UoW-3/4、#294 已存在相关项，可挂靠）？本文要入库还是只作讨论稿？
- **Q11（分支）** **已关闭**：实为 12 条 harness 分支（第 13 条匹配是 dependabot 依赖分支，不在范围），已打 `archive/*` tag 后删除，见 §4.3。 14 条 12 月初的 `harness*` 远端分支与现 `dev` 历史**不共祖**（dev 已被压缩为 4 个提交）。它们是否已被 dev 吸收、可否清理？这决定 V4 收尾是否要为它们留 eval 通道。

## 6. 核对方法（可复现）

在 `/workspace/repos/my-website@3aceb9b` 只读执行（节选）：
- `rg -n "useUnsavedDirtyKey|useUnsavedChangesGuard" apps/admin-web/src` → FE-4c / 4d。
- `rg -o -n 'text-\[[0-9.]+px\]' apps/admin-web/src -g '*.tsx' | wc -l` → 35；按值分组 13/11/10/19/10.5 = 12/11/6/3/3。
- `rg -n "['\"(:,\s]#[0-9a-fA-F]{6}\b" apps/admin-web/src -g '*.tsx' | rg -v loginPage` → 非登录页零真 hex。
- `rg -n 'dark' docs/admin-web/design/v4/prototype.html` → 零命中（原型无暗色）。
- `rg -n 'recordPreviewExchange|hasText\(doneReply' services/website-services/admin/src/main` → BE-1a。
- `rg -n 'memoryEnabled' services/website-services/agent/agent-app/src/main` → `Boolean.TRUE` 硬编码。
- `rg -n 'DuplicateKey|@Version|OptimisticLocker' services/website-services` + `GlobalExceptionHandler.java:59` → BE-3。
- `ls services/website-services/infra/src/main/resources/db/migration | sort -V | tail -1` → V80（下一版 V81）。
