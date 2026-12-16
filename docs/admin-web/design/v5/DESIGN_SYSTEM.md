# admin-web 设计规范 V5

> 状态：**现行（2026-12-16 起取代 V4）**。总览与拍板见 [README.md](./README.md)。旧规范 [`docs/admin-web/DESIGN_SYSTEM.md`](../../DESIGN_SYSTEM.md) 记录 V3/V4 现状数值，迁移完成前作对照用。
> 数值来源：Linear 线上 CSS 变量（字号 11–24、字重 400/510/590、圆角 4/6/8/12、发丝线 #00000014、页内边距 24）；Langfuse 开源仓库（按钮 24/32/36、表头 40、radius 4/6/8）；按 CJK 取整。

## 1. 字体

| 用途 | 字体栈 |
|---|---|
| 正文 / UI | `"Inter Variable", Inter, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif` |
| 等宽（代码、ID、JSON） | `"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace` |

- Inter 以可变字体自托管（`@fontsource-variable/inter`）；数字列加 `tabular-nums`。
- 字重只用 **400 / 500 / 600**（Linear 的 510/590 在中文字体下无效，取整）；禁止 700。

### 字阶（px / 行高）

| token | 字号 | 行高 | 字重 | 用途 |
|---|---|---|---|---|
| `text-v5-label` | 11 | 16 | 500 | 标签、徽标、表头小字（最小字号，禁止 10） |
| `text-v5-sm` | 12 | 16 | 400 | 次要信息、元数据、帮助文字 |
| `text-v5-base` | 13 | 20 | 400 | 正文、表格、控件（默认） |
| `text-v5-section` | 15 | 22 | 600 | 区块标题（H2） |
| `text-v5-title` | 18 | 26 | 600 | 页标题（H1） |
| `text-v5-display` | 24 | 32 | 600 | 仅登录页与大空态 |

去掉 13.5 / 12.5 / 10.5 / 10 / 14 / 16 / 20。

## 2. 颜色（亮 / 暗）

主题切换：`<html class="dark" data-theme="dark">`；偏好 `system | light | dark`，默认 `system` 跟随 `prefers-color-scheme`，存 localStorage。

| token | 亮 | 暗 | 说明 |
|---|---|---|---|
| `--v5-bg` | #FFFFFF | #0F1011 | 内容区背景 |
| `--v5-bg-sidebar` | #F9F9FA | #141516 | 侧栏、次级面板 |
| `--v5-bg-elevated` | #FFFFFF | #1A1B1E | 浮层（菜单、弹窗、抽屉） |
| `--v5-bg-hover` | rgba(0,0,0,.04) | rgba(255,255,255,.05) | 悬停 |
| `--v5-bg-selected` | rgba(0,0,0,.06) | rgba(255,255,255,.08) | 选中行、导航当前项 |
| `--v5-text` | #1C1D1F | #E6E6E7 | 主文字 |
| `--v5-text-secondary` | #1C1D1F 60% | #E6E6E7 62% | 次文字 |
| `--v5-text-tertiary` | #1C1D1F 45% | #E6E6E7 45% | 三级、占位符 |
| `--v5-text-disabled` | #1C1D1F 30% | #E6E6E7 30% | 禁用 |
| `--v5-border` | rgba(0,0,0,.08) | rgba(255,255,255,.08) | 发丝线（默认分隔） |
| `--v5-border-strong` | rgba(0,0,0,.12) | rgba(255,255,255,.12) | 强调线、卡片 |
| `--v5-border-input` | rgba(0,0,0,.14) | rgba(255,255,255,.14) | 输入框 |
| `--v5-primary` | #1C1D1F | #E6E6E7 | 主按钮（中性墨色） |
| `--v5-primary-fg` | #FFFFFF | #0F1011 | 主按钮文字 |
| `--v5-accent` | #2F6FDF | #6B9BFF | 仅焦点环与链接 |
| `--v5-ring` | #2F6FDF 45% | #6B9BFF 50% | 焦点环 2px |
| `--v5-danger` | #C2362F | #F0716A | 危险 |
| `--v5-success` | #28744E | #4CC38A | 成功 |
| `--v5-warning` | #B4610E | #E8A23B | 警告 |
| `--v5-info` | #0369A1 | #5AB0E6 | 信息 |
| 状态底色 | 对应色 10% | 对应色 16% | Tag / 横幅背景 |

规则：状态色只表达状态（"就绪"用 success，不用 warning）；强调蓝不作装饰；去掉主色预设（紫色）与写死的 zinc-200。

## 3. 圆角

| token | 值 | 用途 |
|---|---|---|
| `rounded-v5-xs` | 4 | chip、复选框、Tag |
| `rounded-v5-sm` | 6 | 控件、按钮、输入框 |
| `rounded-v5-md` | 8 | 卡片、菜单、Popover |
| `rounded-v5-lg` | 12 | 弹窗、抽屉 |
| `rounded-full` | 999 | 仅头像、状态点 |

去掉 5 / 7 / 9 / 10 / 14 / 16。

## 4. 尺寸

### 控件高
| 档 | 高 | 水平内边距 | 用途 |
|---|---|---|---|
| xs | 24 | 8 | 行内、表格内操作、chip |
| sm（默认） | 28 | 10 | 按钮、输入框、Select、筛选 |
| md | 32 | 12 | 主 CTA、弹窗底部按钮 |
| 触控 | 44 | — | <640px 的主要可点区域 |
| icon | 24 / 28 | — | 图标按钮（与相邻控件同高） |

### 行高
列表行 36 · 紧凑表格 32 · 表头 32 · 侧栏项 28 · 菜单项 28。

### 布局
| 项 | 值 |
|---|---|
| 侧栏 | 220，折叠 52 |
| 顶栏 | 44 |
| 页头 | 52（标题 18 + 右侧操作） |
| 内容内边距 | 24（<640px 为 16） |
| 设置类页面 | max-w 720，居中，发丝线分区，左标签右控件 |
| Playground | 368 |
| 弹窗 | sm 480 / md 640 |
| 右侧滑出详情（SidePeek） | 560，可拉宽到 50% |

### 间距
4 的倍数：4 / 8 / 12 / 16 / 20 / 24 / 32 / 48。

## 5. 阴影与层级
- 卡片不加阴影，只用 `--v5-border-strong`。
- 浮层：亮 `0 4px 16px rgba(0,0,0,.08)` + 发丝线；暗 `0 4px 16px rgba(0,0,0,.4)` + 发丝线。
- 弹窗遮罩：亮 rgba(0,0,0,.32)，暗 rgba(0,0,0,.56)。

## 6. 动效
- 悬停、菜单展开：120ms ease-out。
- 抽屉、SidePeek：200ms cubic-bezier(.2,.8,.2,1)。
- 页面切换：100ms 淡入。
- `prefers-reduced-motion: reduce` 时全部 0ms。

## 7. 图标
Lucide，默认 16（行内 14），stroke 1.75；不使用 18 及以上（空态插图除外）。

## 8. 组件清单
AppShell/Sidebar、CommandMenu（Cmd-K）、PageHeader、Button（xs/sm/md/icon）、Input/Textarea、Select/Combobox、Checkbox/Radio/Switch、NumberInput、FilterBar（chip）、DataTable（行 36、悬停操作、分页、<640 卡片或横向滚动）、SidePeek、Tabs/Segmented、Dialog（sm/md）/ConfirmDialog、Drawer、Toast、EmptyState/ErrorState/Skeleton、StatusTag、TimeRangePicker、TraceTree、JsonViewer、ModelPicker、CapabilityChip + ResourcePicker、PermissionSegment（运行/需批准/关闭）、PromptEditor（含查找面板）。

## 9. 文案
- zh-CN 下导航、页头、错误态、按钮不得出现英文（专有名词 Agent、MCP、Prompt、Trace 除外）。
- 错误态固定中文标题 + 重试按钮；原始错误信息（HTTP 状态、路径）收进可展开的"详情"。

## 10. 响应式
- 断点：sm 640 / md 768 / lg 1024 / xl 1280。
- <640：表格横向滚动（或卡片列表）；页头操作收进"⋯"；内容内边距 16；触控目标 ≥ 44。
