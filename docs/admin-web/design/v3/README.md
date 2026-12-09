# admin-web 视觉 V3

**现行视觉权威（唯一）**：同目录 [`reference.html`](./reference.html)。

| 产物 | 地位 |
|------|------|
| `design/v3/reference.html` | **现行** HQ Console 视觉基准（布局尺寸、色、密度、四试点页构图） |
| `docs/admin-web/DESIGN_SYSTEM.md` | 成文规范：尺寸 / token / 组件规格／四类骨架；数值对齐 V3 reference。实现漂移先修实现，禁止自动反向改规范；仅改设计时 reference → DESIGN_SYSTEM → theme 同步 |
| `.cursor/rules/admin-web-design.mdc` | 执行硬约束与自检清单（指向本文与 DESIGN_SYSTEM） |
| `design-preview.html`、旧 v2 HTML / UI_STYLE 纠偏稿 | **历史**；可对照，不得再当新增/改页验收基准 |

壳层关键数值（证据见 `reference.html` CSS）：侧栏 220／折叠 64／顶栏 52／工作面 margin 8＋radius 9／内容 padding 24／配置子导航 190／模型通道 245／Inspector 320。页底 `#F7F7F8`；导航选中中性灰；紫仅主按钮与焦点环。

## Gate 3 分批迁移（UI 基础建设已关闭）

Gate 2.1 通过后**不再**开无边界 UI 重构；按已确认 V3 规范分批换皮入座（四类骨架见 `DESIGN_SYSTEM.md` §4）。每批：对齐 token／滚动所有权／共享组件 → mock 冒烟 → 必要时补截图；禁止换框架、禁止扩业务范围。

| 批次 | 范围 | 骨架 |
|------|------|------|
| G3-A | Agent 概览、配置（模型链／知识／Skills·MCP）、Runs、Agent 设置 | 工作台／详情·编辑／设置 |
| G3-B | 平台列表：知识空间、Prompt 模板、MCP、Skills、运行设置 | 列表／设置 |
| G3-C | 观测：AI 用量、Harness Lab；系统：用户／角色／菜单 | 列表／详情 |
| G3-D | 登录与全局壳边角（外观抽屉、403/404、空模块占位） | 特例／设置 |

验收仍以 `reference.html` 为准；实现漂移先修实现。CI：`admin-web-ci` 的 `test:prompt-workspace`＋`test:e2e:gate2-shots`（artifact `admin-web-gate2-v3-shots`）保持为试点回归闸门。
