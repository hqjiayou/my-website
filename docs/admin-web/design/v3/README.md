# admin-web 视觉 V3

> **状态（2026-12-14 起）：历史 / 参考，不再是现行视觉权威。** 2026-12-14 用户决策：V4（[`../v4/README.md`](../v4/README.md)，Agent Studio）升为现行视觉权威，V3 降级；本目录与 `reference.html` 保留不删。  
> **仍有的用途**：尚未迁移到 V4 的页面（全局壳、`/agent` 列表、`/agent/create`、平台 / 观测 / 系统页、登录）暂按下文 V3 数值实现，迁移时以 V4 为准；已落地 V4 的 Agent Studio（`/agent/:数字id/**`）范围内**不得**再依据 V3 修改。落地范围的依据见 V4 README 与 `DESIGN_SYSTEM.md` 头部。  
> 下文以「现行」「唯一」「Gate 3」等口径写成的内容是 V3 时期的原文，保留为历史记录；Gate 3 分批迁移计划不再作为待办或验收依据。

**（历史）V3 时期的视觉权威（唯一）**：同目录 [`reference.html`](./reference.html)。

| 产物 | 地位 |
|------|------|
| `design/v3/reference.html` | **历史/参考**（原「现行」）HQ Console 视觉基准（布局尺寸、色、密度、四试点页构图）；未迁移页面暂按其数值 |
| `docs/admin-web/DESIGN_SYSTEM.md` | 成文规范：尺寸 / token / 组件规格／四类骨架；2026-12-14 起头部已改为 V4 现行，§1 等处数值仍是 V3（未迁移页面现行）。实现漂移先修实现，禁止自动反向改规范 |
| `.cursor/rules/admin-web-design.mdc` | 执行硬约束与自检清单（指向本文与 DESIGN_SYSTEM）；**已于 2026-12-14 随本次切换同步**：V4（Studio）现行、V3（未迁移页面）暂按其数值（含 Studio 亮色例外条款） |
| V2 任务书与原型、`design-preview.html`、`UI_STYLE_AGENT.md`（均已于 2026-12-14 移除，见 git 历史） | 已移除，不再作为任何验收基准 |

壳层关键数值（证据见 `reference.html` CSS）：侧栏 220／折叠 64／顶栏 52／工作面 margin 8＋radius 9／内容 padding 24／配置子导航 190／模型通道 245／Inspector 320。页底 `#F7F7F8`；导航选中中性灰；紫仅主按钮与焦点环。

## Gate 3 分批迁移（UI 基础建设已关闭）〔历史：2026-12-14 起不再作为待办或验收依据；下文「验收仍以 reference.html 为准」为 V3 时期口径〕

Gate 2.1 通过后**不再**开无边界 UI 重构；按已确认 V3 规范分批换皮入座（四类骨架见 `DESIGN_SYSTEM.md` §4）。每批：对齐 token／滚动所有权／共享组件 → mock 冒烟 → 必要时补截图；禁止换框架、禁止扩业务范围。

| 批次 | 范围 | 骨架 |
|------|------|------|
| G3-A | Agent 概览、配置（模型链／知识／Skills·MCP）、Runs、Agent 设置 | 工作台／详情·编辑／设置 |
| G3-B | 平台列表：知识空间、Prompt 模板、MCP、Skills、运行设置 | 列表／设置 |
| G3-C | 观测：AI 用量、Harness Lab；系统：用户／角色／菜单 | 列表／详情 |
| G3-D | 登录与全局壳边角（外观抽屉、403/404、空模块占位） | 特例／设置 |

验收仍以 `reference.html` 为准；实现漂移先修实现。CI：`admin-web-ci` 的 `test:prompt-workspace`＋`test:e2e:gate2-shots`（artifact `admin-web-gate2-v3-shots`）保持为试点回归闸门。
