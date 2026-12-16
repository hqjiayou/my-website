# admin-web Design v4 — Agent Studio（产品方向原型）

> **已被 V5 取代（2026-12-16）**：现行视觉权威见 [`../v5/README.md`](../v5/README.md)。本目录降为历史/参考，保留不删。


**地位（2026-12-14 起）：现行视觉权威。** 2026-12-14 用户决策：V4（本目录）升为现行视觉权威，[`../v3/`](../v3/README.md) 降为历史/参考（保留不删）。此前本文写「方向稿，不是现行视觉权威；代码侧 SoT 仍是 V3，直至用户明确切换」，即以本次用户明确切换为解除条件。

**权威范围（以代码为准，如实标注，不夸大）：**

- **已落地、以 V4 为准**：Agent Studio（`/agent/:数字id/**`）的壳层与结构（全屏三栏、顶栏 44、左栏 220、Playground 23rem=368、Build / Runs / Versions / Settings、标题信息带与密度，见 [`IMPLEMENTATION.md`](./IMPLEMENTATION.md) 刀 1–21）与 Studio **亮色** token 皮肤（[`../../DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) §2.1）。该范围内不要依据 V3 / V2 去「修复」Studio；与 `prototype.html` 的已记录差异（Playground 368 vs 340、取值经对比度修正而非照抄原型色）是有意取舍，见 IMPLEMENTATION §26/§27。
- **V4 稿已有、代码尚未落地**：IBM Plex 字体、圆角 4/5/7 与 13.5/12.5/11/10.5 字号档（IMPLEMENTATION §26/§27 明确未引入）。暂仍按 V3 数值；落地时以 V4 为准。
- **V4 稿没有的**：**暗色**。原型无 `.dark` 也无 `prefers-color-scheme`；Studio 暗色目前沿用 V3 值，需另行设计（见 `docs/v4-tracking.md` FE-2a）。
- **尚未迁移页面（暂按 V3 数值，迁移时以 V4 为准）**：全局壳（侧栏 220／折叠 64／顶栏 52／工作面 margin 8＋radius 9）、`/agent` 列表、`/agent/create`、平台 / 观测 / 系统各页、登录。V4 稿**只有** Agent Studio，没有这些页面类型的设计：迁移前须先补 V4 稿或由用户拍板，数值不得凭空猜。

| 产物 | 说明 |
|------|------|
| [`prototype.html`](./prototype.html) | Agent Studio 三栏工作台高保真原型（可点击） |
| [`IMPLEMENTATION.md`](./IMPLEMENTATION.md) | 现状差距、第一刀切片、验收项与拍板问题（确认前不改 `apps/admin-web`） |
| 本文 | 北极星、与 V3 本质差异、权威声明与范围（过审前约束为历史） |

## 北极星

要的不是更漂亮的管理后台，而是 **Agent Development Environment（Agent Studio）**：

- **Linear**：精密、克制、高密度、细分割线分层  
- **LobeHub**：能力组织在同一构建面（Model / Instructions / Capabilities）  
- **Langfuse**：Trace 执行分析，不是日志表  
- **IDE**：左资源 · 中构建 · 右同屏 Playground；Draft / Publish 版本心智  

核心一屏：**围绕当前 Agent**，不是围绕后台菜单。

## 与 V3（Gate1/2）的本质差异

| V3（历史） | v4 Studio（现行） |
|-----------|-----------|
| Admin 壳 + CRUD 列表 + Tabs 配置 | Agent 项目工作空间 |
| 配置拆成多表单 / 子导航 | 中栏统一 Build |
| 调试是独立页：聊天 + Inspector | 右栏同屏 Playground，可切 Trace |
| Runs = Conversations | Runs + Trace 树（完整 Trace 标未来态） |
| 保存配置 | Draft · 版本 · Publish |
| 用改良后台逼近工作台 | 直接按开发工具信息架构设计 |

## 原型怎么看

用浏览器打开 `prototype.html`：

1. 左栏切换 Agent / Workspace 资源  
2. 中栏 Build · Runs · Versions · Settings  
3. 右栏 Chat ↔ Trace；Runs 卡片或「View trace」进入执行树  
4. 顶栏可收起 Playground  

虚线「未来态」块：诚实标明当前契约未就绪的能力，**布局必须像开发者工具**，文案不得写成已上线。

## 明确不做（本阶段）

> 以下是方向稿阶段（过审前）的约束，保留为历史记录；验收项已确认并已按刀实施（见 `IMPLEMENTATION.md` §6 起），不再限制 `apps/admin-web` 的改动。

- 不改 `apps/admin-web`、CI、契约、后端  
- 不做 Gate3 按 V3 reference 的分批换皮  
- 不把 Conversations 假装成完整 Trace  

方向已认可为产品目标样子；**2026-12-14 用户明确切换：V4 为现行视觉权威（依据：用户决策；范围见文首），V3 降为历史/参考**。  
实施切片与验收见 [`IMPLEMENTATION.md`](./IMPLEMENTATION.md)（验收项已于其 §6 确认，实施记录至刀 21）。
