# admin-web Design v4 — Agent Studio（产品方向原型）

**地位：方向稿 / 高保真构想，不是现行视觉权威。**  
现行代码侧 SoT 仍是 [`../v3/reference.html`](../v3/reference.html)。本目录过审前**不得**当作 Gate 验收或换皮依据。

| 产物 | 说明 |
|------|------|
| [`prototype.html`](./prototype.html) | Agent Studio 三栏工作台高保真原型（可点击） |
| [`IMPLEMENTATION.md`](./IMPLEMENTATION.md) | 现状差距、第一刀切片、验收项与拍板问题（确认前不改 `apps/admin-web`） |
| 本文 | 北极星、与 V3 本质差异、过审前约束 |

## 北极星

要的不是更漂亮的管理后台，而是 **Agent Development Environment（Agent Studio）**：

- **Linear**：精密、克制、高密度、细分割线分层  
- **LobeHub**：能力组织在同一构建面（Model / Instructions / Capabilities）  
- **Langfuse**：Trace 执行分析，不是日志表  
- **IDE**：左资源 · 中构建 · 右同屏 Playground；Draft / Publish 版本心智  

核心一屏：**围绕当前 Agent**，不是围绕后台菜单。

## 与 V3（Gate1/2）的本质差异

| V3 / 现行 | v4 Studio |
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

- 不改 `apps/admin-web`、CI、契约、后端  
- 不做 Gate3 按 V3 reference 的分批换皮  
- 不把 Conversations 假装成完整 Trace  

方向已认可为产品目标样子；**现行代码 SoT 仍为 V3**，直至用户明确切换。  
实施切片与验收见 [`IMPLEMENTATION.md`](./IMPLEMENTATION.md)：用户确认验收项前只改本目录，不改 `apps/admin-web`。
