# admin-web Design v5 — Agent Studio（Linear × Langfuse × LobeHub）

**地位（2026-12-16 起）：现行视觉权威，取代 V4。** [`../v4/`](../v4/README.md) 与 [`../v3/`](../v3/README.md) 降为历史/参考（保留不删）。成文规格见 [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md)；执行跟踪见 [`docs/v5-tracking.md`](../../../v5-tracking.md)。

## 为什么要 V5

V4 的"北极星"只写了三句口号（Linear / LobeHub / Langfuse），没有可度量的数值，而且只覆盖 Agent Studio；列表、设置、观测各页一直沿用 V3 数值，形成两套外壳、按钮高度 17 档、圆角 9 档、导航英文残留等问题（2026-12-16 UI 审查：P0 ×7、P1 ×14、P2 ×9）。V5 让三个参照**各管一个区域**，每个区域都给出数值，不再自由混合多个项目。

## 三个基准（各管一块，不混用）

| 基准 | 管什么 | 取什么 |
|---|---|---|
| **Linear** | 视觉与全局布局（全站） | 导航、字号层级、发丝线弱边界、紧凑控件、页面切换、页头右侧统一操作、Cmd-K |
| **Langfuse** | 工作台（运行记录、对话、Trace、用量、评测） | 表格 + 左侧分面筛选 + 时间范围 + 预设视图；右侧滑出详情；Trace 树 + Preview/JSON；J/K 翻条 |
| **LobeHub** | Agent 配置（Studio 构建页） | 文档式 Profile：名称 → 模型胶囊 → 能力 chip（Skills/Connectors/知识/文件/记忆）→ Prompt 正文；工具三态权限（运行/需批准/关闭） |

## 已拍板（2026-12-16，owner）

1. **外壳合并**：Console 与 Studio 合成一套外壳，统一品牌名 **Agent Studio**；平台页作为工作区级页面。
2. **暗色这一轮一起做**：token 按亮/暗双主题定义（DESIGN_SYSTEM §2），`.dark` 类切换，默认跟随系统，偏好存 localStorage。
3. **构建页**：照 LobeHub 改成**文档式配置页**；对话式 Agent Builder 以后再做。
4. **字体**：Inter + PingFang SC / Noto Sans SC；等宽 JetBrains Mono；**放弃 IBM Plex**。

默认取值（按提案建议执行，可随时改）：

5. Cmd-K 阶段 1 只做跳转与常用动作。
6. 强调色：沿用中性墨色 `--primary`；蓝色只用于焦点环与链接。
7. 默认控件高 **28**（xs 24 / 主 CTA 与弹窗 32 / 手机触控 44）。
8. V5 取代 V4，V4 降为历史文档。

## V5 相对 V4 保留 / 丢弃

**保留**：Studio 三栏 IDE 结构（左资源 · 中构建 · 右 Playground）、顶栏 44、侧栏 220、Playground 368、Draft / Publish 版本心智、V4 亮色对比度修正（FE-1b 的墨色主按钮）。

**丢弃**：13.5 / 12.5 / 10.5 / 10 字号档；4 / 5 / 7 圆角组合；IBM Plex 计划；Console 与 Studio 双外壳与双品牌；V3 遗留的顶栏 52、工作面 margin 8 + radius 9、控件 34、主色预设（紫色 #5D50C7）。

## 阶段

| 阶段 | 内容 | 工作量 |
|---|---|---|
| 0 止血 | 路由 errorElement + 中文 ErrorPage/ErrorState；知识空间崩溃；导航与错误态汉化；剩余原生控件；手机表格 | 2–3 天 |
| 1 规范 + 外壳（Linear） | V5 token（亮/暗）与 lint；Inter；合并外壳；Cmd-K；PageHeader / 列表 / 设置模板；迁移列表与设置页 | 5–6 天 |
| 2 工作台（Langfuse） | 运行/对话记录表格、筛选、侧滑详情；Trace 树与 I/O；用量仪表盘；Harness Lab 对比 | 4–6 天 |
| 3 Agent 配置（LobeHub） | 文档式 Profile；模型胶囊；能力 chip + 资源选择器；工具三态权限（需后端）；记忆与知识关联 | 4–6 天 |
| 4 验收 + 暗色 QA | 重跑审查截图；像素基线；CI 断言原生控件 = 0、英文残留 = 0；暗色逐页核对（+3 天） | 4–5 天 |

## 权威分层

视觉意图与验收以本目录为准；运行时 token 以 `apps/admin-web/src/assets/styles/theme.css` 为准。实现偏了先修实现；产品改设计时按"本目录 → theme.css → 页面"的顺序同步。业务契约、API、权限仍以代码与 CURRENT_STATE 为准。
