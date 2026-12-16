---
artifact_type: IMPLEMENTATION_PLAN
status: CURRENT
owner: admin-web（V5）
last_verified: 2026-12-16
source_of_truth: code（dev）
---

# V5 跟踪（docs/v5-tracking.md）

> V5 设计规范见 [`admin-web/design/v5/`](./admin-web/design/v5/README.md)。本文是 V5 的唯一跟踪源，取代 [`v4-tracking.md`](./v4-tracking.md)（V4 已收尾，只作历史）。
> 状态口径：**未开始 / 进行中 / 已完成 / 已关闭（写原因）**。每完成一项在末尾"执行记录"追加提交号。

## 拍板（2026-12-16）
- 外壳合并，统一叫 Agent Studio；暗色本轮一起做；构建页改成 LobeHub 式文档配置页；字体 Inter + PingFang SC / Noto Sans SC，放弃 IBM Plex。
- 默认：Cmd-K 阶段 1 只做跳转；强调色沿用墨色 primary、蓝色只用于焦点和链接；默认控件高 28；V5 取代 V4。

## 阶段 0 止血（2–3 天）
- [ ] 0.1 路由 errorElement + 中文 ErrorPage（崩溃页不再出现 React Router 开发页）
- [ ] 0.2 知识空间页空数据崩溃（P0-1）
- [ ] 0.3 中文 ErrorState：列表/设置错误态不直接显示英文原文（P0-6），AI 用量合并为单个错误态（P1-7）
- [ ] 0.4 导航、面包屑、页头、错误态的英文汉化（P0-7、P1-11 局部）
- [x] 0.5a 原生 select → 自定义 Select（1f5a2b33）；radio / checkbox（9876f441）；查找面板（b39de7fe）
- [ ] 0.5b 剩余原生控件：number 输入 spinner、列显隐菜单 checkbox、登录"记住我"（P0-4、P2-1、P2-8）
- [ ] 0.6 手机表格：<640 横向滚动或卡片（P0-5）

## 阶段 1 规范 + 外壳（Linear，5–6 天）
- [ ] 1.1 Inter 字体自托管
- [ ] 1.2 V5 token（亮/暗 CSS 变量 + Tailwind 映射），主题切换（system/light/dark，localStorage）
- [ ] 1.3 token lint：字号 / 圆角 / 控件高只允许 V5 档
- [ ] 1.4 合并外壳：一个侧栏（220/52）、品牌 Agent Studio、中文分组
- [ ] 1.5 Cmd-K（跳转 + 常用动作）与快捷键
- [ ] 1.6 PageHeader / 列表模板（DataTable、Pagination、行操作）/ 设置模板（max-w 720）
- [ ] 1.7 迁移列表与设置各页（P1-2、P1-3、P1-4、P1-5、P1-6、P1-9、P1-12、P1-13、P1-14）
- [ ] 1.8 登录、403/404 套外壳（P2-1、P2-2）

## 阶段 2 工作台（Langfuse，4–6 天）
- [ ] 2.1 运行 / 对话记录：表格 + 分面筛选 + 时间范围 + 预设视图
- [ ] 2.2 SidePeek 详情 + J/K 翻条
- [ ] 2.3 Trace 树（耗时条）+ Preview/JSON
- [ ] 2.4 AI 用量 / 数据分析仪表盘
- [ ] 2.5 Harness Lab 实验对比表

## 阶段 3 Agent 配置（LobeHub，4–6 天）
- [ ] 3.1 构建页改文档式 Profile（名称 → 模型胶囊 → 能力 chip → Prompt 正文）
- [ ] 3.2 ModelPicker 模型胶囊（带厂商图标）
- [ ] 3.3 CapabilityChip + ResourcePicker（Skills / Connectors / 知识 / 文件 / 记忆）
- [ ] 3.4 工具三态权限（运行 / 需批准 / 关闭）——需后端改动与 Flyway 迁移
- [ ] 3.5 工具抽屉密度与 StatusTag 中文化（P1-8）

## 阶段 4 验收 + 暗色 QA（4–5 天）
- [ ] 4.1 重跑审查截图脚本（亮 + 暗，1440 + 390）逐页对照
- [ ] 4.2 更新像素基线
- [ ] 4.3 CI 断言：原生控件 = 0、zh-CN 英文残留 = 0
- [ ] 4.4 暗色逐页核对对比度

## 执行记录
- 2026-12-16 V5 规范与本跟踪文档落库。
