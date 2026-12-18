# admin-web 设计规范

> **V5（2026-12-16）**：现行视觉权威改为 [`design/v5/DESIGN_SYSTEM.md`](./design/v5/DESIGN_SYSTEM.md)（Linear 视觉 / Langfuse 工作台 / LobeHub Agent 配置，亮暗双主题，Inter）。下文为 V3/V4 现状数值，逐页迁移完成前作对照用；新增或改页按 V5。
>
> **HQ G3/G4 共用殼（2026-12-19，#299，覆盖下文冲突数值）**：单全局导航——侧栏 **220**（`--admin-sidebar-width`，折叠 52），不再并存第二 Agent 列表栏；Agent 切换走顶栏可搜索切换器（名称/code 搜索、状态与 Live 版本、切换保留子页与 query，无 `admin:agent:list` 不渲染）。顶栏 **48**（`--admin-header-height`），主 padding 24，控件主档 **32**（`--admin-control-height` / `h-v5-md`；密度 compact 28 / default 32 / comfortable 36），侧栏项 32。列表行高：DataTable `comfortable` **44**（G4-B 推广页：会话/Runs、文件、用户、角色、菜单）、`default` 36、`dense` 32；表头 32 吸顶；<640 卡片化（首列标题、其余标签:值、操作右上），整页不横向溢出，非卡片表才走横向滚动容器。Inbox 为 master-detail（左队列行 60 + 右证据面板、筛选段真过滤、J/K/Enter/A/R/X 键盘流、390 上下堆叠）。Agent 工作区单主工作面：页签 Build / Playground / Runs / Versions / Settings；Playground 为宽面页签（`?view=playground`，阅读宽约 720 + Inspector 340 可收起，<1440 overlay），探针为其内子页签（`?panel=probe`，容器上限 880），不另设路由；Build 文档流上限 880；Runs 全宽保留 Agent / 最近一轮状态 / 耗时 / 模型 / 来源 / 用户 / 时间列（状态/耗时/模型取最近一轮落库 agentMeta，缺失显示未知）。390 抽屉导航、触控 ≥44×44。


> 状态：**现行视觉权威＝V4（Agent Studio，2026-12-14 用户决策）；V3 降为历史/参考**。V4 见 [`design/v4/README.md`](./design/v4/README.md)（原型 `prototype.html`，实施记录 `IMPLEMENTATION.md`）；V3 见 [`design/v3/README.md`](./design/v3/README.md)（`reference.html` 保留不删）。切换前本文写「V3（2026-03-09）现行视觉权威」。  
> **V4 实际落地范围（以代码为准）**：Agent Studio（`/agent/:数字id/**`）的壳层与结构——`layouts/index.tsx` 对该路径隐藏全局侧栏/顶栏且工作面无 margin／圆角、顶栏 **44**、左栏 `--admin-sidebar-width`（**220**）、Playground **23rem = 368**、Build／Runs／Versions／Settings 结构与密度（IMPLEMENTATION 刀 1–21）——以及 Studio **亮色** token 皮肤（§2.1）。**V4 稿已有但未落地（仍按 V3 数值）**：IBM Plex 字体、圆角 4/5/7 与 13.5/12.5/11/10.5 字号档。**V4 稿没有暗色**：Studio 暗色沿用 V3 值，需另行设计。**尚未迁移**：全局壳（侧栏 220／折叠 64／顶栏 52／工作面 margin 8＋radius 9／内容 padding 24）、`/agent` 列表、`/agent/create`、平台／观测／系统页、登录。  
> **FE-1b（2026-12-16，owner 拍板以 Studio V4 样式为设计源、只做亮色、不引入 Plex）**：全局壳外推 Studio——顶栏 **44**、工作面贴边（`--admin-workspace-margin`／`--admin-workspace-radius` 为 0，仅左侧 1px `border-admin` 分隔），侧栏 220／折叠 64 不变；§2.1 的 V4 亮色 token 皮肤**全站亮色生效**（选择器 `:root:not(.dark)`，压过主色预设，预设只在暗色生效，外观抽屉在所有页面给说明）。暗色仍为 V3。页内结构（内容 padding、控件高、圆角／字阶）仍按下文数值，逐页迁移时核对。  
> **规则**：已落地范围以 V4 为准（实现偏了先修实现；不要依据 V3 或 V2 文档去「修复」Studio；与 `prototype.html` 的已记录差异是有意取舍）。尚未迁移页面暂按下文 V3 数值，迁移时以 V4 为准；V4 稿只有 Studio，没有列表／设置／平台页／全局壳的设计，迁移这些页面前须先补 V4 稿或由用户拍板，数值不得凭空猜。下文 §1／§3 圆角阶梯／§4–§6／§13 等具体数值是 V3 数值，与 V4 的关系待迁移时逐项核对（见 §1 后的提示）。  
> **历史**：V3 `reference.html`——可对照，**不得**再作新增/改页验收基准。V2 任务书与原型（`AGENT_CONSOLE_V2_*` 两份、`agent_admin_redesign_v2.html`）、`design-preview.html`、`UI_STYLE_AGENT.md` 已于 2026-12-14 移除，见 git 历史。  
> **权威分层**：视觉意图与验收：Studio 范围以 `design/v4/`（`prototype.html` ＋ `IMPLEMENTATION.md`）为准，未迁移页面暂以 V3 `reference.html` 数值为准；成文规格以本文为准；运行时 token／壳尺寸以 `theme.css`＋layouts 实现为准。**禁止**因实现漂移自动反向改写本规范——实现偏了先修实现；仅当产品明确改设计时，同步改设计稿 → 本文 → `theme.css`。业务契约／API／权限仍以代码＋CURRENT_STATE 为准。  
> **Rules 已同步（2026-12-14）**：`.cursor/rules/admin-web-design.mdc` 已随本次权威切换更新为 V4（Agent Studio 范围）现行、V3（未迁移页面）暂按其数值；与本文冲突时在交付说明里标明，不要把 Studio 已落地的 V4 实现改回 V3。  
> 任何会话新增或修改页面/元素前必须先读本文，并遵守 `.cursor/rules/admin-web-design.mdc` 的硬约束与自检清单。  
> Token 命名仍沿 shadcn 语义；未迁移页面尺寸暂按 V3 数值（非 Ant 默认 200–256／64 顶栏）。

## 0. 设计定调

四个关键词：**克制、扁平、数据优先、低对比分隔**。

- 色彩克制：界面以中性灰阶为骨；**紫色只用于主按钮与焦点环**，导航/表行选中用中性浅底（`--navigation-active`），不作装饰色块。状态色只表达状态。
- 扁平：内容卡片只用 1px 边框、不用阴影；阴影只属于浮层，按 §2 的两级阶梯取用。禁止渐变大阴影装饰堆叠。
- 数据优先：表格与表单是主角，密度三档服务于「一屏看多少数据」，不是装饰性留白。
- 质感来源：统一的 Lucide 线性图标体系、150–250ms 的微交互、状态的可视化——丰富来自信息层次，不来自装饰堆叠。

## 1. 参考对照（V3 数值；尚未迁移页面现行）

| 项目 | 历史（v2） | **V3 数值（未迁移页面现行）** | token |
|---|---|---|---|
| 侧栏展开 | 224 | **220** | `--admin-sidebar-width` |
| 侧栏折叠 | 64 | **64** | `--admin-sidebar-collapsed-width` |
| 顶栏高 | 56 | **52** | `--admin-header-height` |
| 工作面 margin | — | **8**（左贴侧栏为 0） | `--admin-workspace-margin` |
| 工作面圆角 | — | **9** | `--admin-workspace-radius` |
| 内容 padding | 24/28/16 | **24**（default；comfortable 28／compact 16） | `--admin-page-padding` |
| 配置子导航 | — | **190** | `--admin-config-subnav-width` |
| 模型通道栏 | — | **245** | `--admin-model-channels-width` |
| Inspector | — | **320**（窄屏可收） | `--admin-inspector-width` |
| 内容最大宽 | 数据页铺满 | **数据页铺满**；设置/表单 1200；文档 880 | `.admin-content-*` |
| 控件高（主档） | 32/36/40 | **密度三档**（default ≈34） | `--admin-control-height` |
| 圆角 | 6/8/10/12/16 | **6/8/9（工作面）/10/12/16** | `--admin-radius-*` |
| 间距基准 | 4px | **4px 阶梯**（§3） | — |
| 导航选中 | 主色浅底+指示条 | **中性灰浅底**（无左指示条） | `--navigation-active` |

> **与 V4 的关系（2026-12-14）**：上表是 V3 数值，仅用于尚未迁移的页面。已能从代码读出的 V4 Studio 对应值：全局侧栏／顶栏不渲染，工作面 margin／radius 为 0（`layouts/index.tsx`）；顶栏 44（`agentWorkspaceLayout.tsx` `h-11`）；左栏 `--admin-sidebar-width`＝220；Playground 23rem＝368；Studio 配置子导航改为横滑分段、Inspector 收入 Playground 右栏（IMPLEMENTATION §7/§8），不再占用 190／320 独立栏。其余项（内容 padding、控件高、圆角档〔含 V3 的 9 工作面圆角〕、字阶、模型通道 245）**以 `design/v4/` 为准，本节数值待迁移核对**；V4 稿中的圆角 4/5/7、字号 13.5/12.5/11/10.5 与 IBM Plex 字体尚未在代码落地，也不得在未迁移页面提前套用。同样适用于 §3 圆角阶梯、§4、§5、§6、§13。

## 2. 颜色 Token 体系

V3 浅色语义（与 `theme.css` / reference 对齐；RGB 三元组制式不变）：

| 语义 | 浅色 | 用途 |
|---|---|---|
| 页底 / workspace-background | 247 247 248（#F7F7F8） | 壳外灰底 |
| 工作面 / card | 255 255 255 | 白连续工作面 |
| 正文 | 36 37 43（#24252B） | `--foreground` |
| 次文 | 105 107 118（#696B76） | `--muted-foreground` |
| 边框 | 224 225 230 / 233 233 237 | `--border` / `--border-subtle` |
| 主色 | 93 80 199（#5D50C7） | **仅**主按钮、链接强调 |
| 焦点环 | #6959DB ≈45% | `--ring` |
| 导航选中 | 232 231 237（#E8E7ED） | `--navigation-active`／`--sidebar-accent`（中性，非紫） |

**表面与文字**：`--background`、`--foreground`、`--card`、`--card-muted`、`--border`、`--border-subtle`、`--muted-foreground`、`--workspace-background`、`--workspace-surface`。  
**补齐**：`--popover`／`--secondary`／`--accent`／`--input`／`--ring`；`--sidebar`／`--sidebar-foreground`／`--sidebar-accent`；`--navigation-active`（侧栏与二级导航选中）。

**状态色**（各含 base / foreground / muted；浅深成对）：`--danger`、`--success`、`--warning`、`--info`。状态标签＝muted 底 + 深一档字 + 同色点；**禁止**直接写 rose/emerald/amber 原生类。对比：正文 ≥4.5、大字/图标 ≥3.0。

**深色**：`.dark` 与浅色**同结构**成对给出（含 `--ring`、`--navigation-active`、`--border-subtle`、workspace 面）。主色预设（蓝/紫/绿/橙）各自有深色提亮档；紫预设默认与 V3 主色一致。

**图表色**：`--chart-1..4`，禁止各页自选图表配色。

**阴影阶梯（两级，仅浮层）**：`--shadow-pop`、`--shadow-overlay`。内容卡片默认无阴影；禁止装饰性大阴影/渐变堆叠。

**桥接**：`@theme inline` + `.bg-admin-*`；页面**禁止任意值色与 hex**（图表 SVG 引 chart 变量除外）。**例外**：登录页 `loginPage.tsx` 装饰层可用字面 hex，仅限该文件装饰，表单与全站其余维持 hex 归零。

### 2.1 Studio 亮色皮肤（v4 token）

范围：起初**仅** Agent Studio（`/agent/:id/**`）、**仅亮色**；**FE-1b 起扩到全站亮色**（同一 token 块加 `:root:not(.dark)` 选择器，下文"其余页面仍是 V3"的说法以本句为准）。其余页面与全部暗色仍是上文 V3。实现是 `theme.css` 里的作用域块 `:root:not(.dark) .studio-skin-v4`，类由 `agentWorkspaceLayout.tsx` 挂在 Studio 根；`UserMenu`（退出确认、外观抽屉 portal 到 `document.body`）经 `skinClassName` 在 portal 容器上补挂同一类（`display: contents`，不影响定位）。全局 Header 不传该参数，DOM 结构不变。依据与取舍见 `design/v4/IMPLEMENTATION.md` §26/§27。

**行为**

- 暗色（`html.dark`）下选择器不匹配，该类不产生任何覆盖：Studio 暗色逐像素等同 V3。
- 主色预设（蓝/紫/绿/橙）在 Studio 亮色内**不生效**：作用域元素上直接声明的 `--primary` 压过 `html[data-primary-color]` 的继承值。外观抽屉在 Studio 内于「主色」下多一行说明；全局 Header 的抽屉不显示。预设在 Studio 暗色与所有非 Studio 页面照常生效。
- 不覆盖：`--background`、`--card`、`--card-muted`、`--workspace-*`、状态色 `--success/--warning/--danger` 及其 `-muted`/`-emphasis`（V3 当文字都过 AA，v4 的 `--ok`/`--warn` 不过）、`--info`、`--chart-1..4`、`--popover*`、`--secondary*`、`--header-background`、阴影（均为中性或语义色，沿用 V3 不会混入紫色）。
- 不改字体、圆角档、字号档；`theme.css` 里的字面色（工作面外框、表格行线/hover 等）不随作用域变化。
- 不在作用域内：`sonner` Toaster、`DataTableRowActions` 行菜单，仍是 V3 皮肤。

**覆盖的 token（形态与 `:root` 一致：`--ring` 为完整颜色，其余 RGB 三元组）**

| token | V3 | Studio 亮色 | 来源 |
|---|---|---|---|
| `--primary` / `--primary-foreground` | 93 80 199 / 255 255 255 | 24 24 27 / 255 255 255 | v4 `--ink` |
| `--foreground` | 36 37 43 | 24 24 27 | v4 `--ink` |
| `--sidebar-foreground` | 85 87 98 | 63 63 70 | v4 `--ink-2` |
| `--muted-foreground` | 105 107 118 | 82 82 91（zinc-600） | v4 `#71717a` 压在 hover/active 上不过 AA，取 zinc 上一档 |
| `--border` / `--input` | 224 225 230 / 222 223 229 | 212 212 216 / 212 212 216 | v4 `--line-strong` |
| `--border-subtle` | 233 233 237 | 228 228 231 | v4 `--line` |
| `--navigation-active` / `--sidebar-accent` | 232 231 237（偏紫） | 228 228 231（中性） | v4 `--active` |
| `--accent` / `--accent-muted` | 240 238 249（紫） | 244 244 245 | v4 `--hover`；Playground 头像用 `accent-muted` |
| `--accent-foreground` | 93 80 199 | 24 24 27 | 中性化 |
| `--ring` | `rgb(105 89 219 / 0.45)` | `rgb(82 82 91)` | v4 `--focus` |

**对比度（WCAG 2.x，Studio 亮色实测值，e2e 04 对其中关键组合断言）**

| 前景 / 背景 | 比值 | 门槛 |
|---|---|---|
| `--muted-foreground` 82 82 91 on `--background` 247 247 248 | 7.22 | ≥4.5 |
| 同上 on `--card` 255 255 255 | 7.73 | ≥4.5 |
| 同上 on `--card-muted` 250 250 251 | 7.41 | ≥4.5 |
| 同上 on hover（`sidebar-accent` 55% 叠在 card-muted 上，238 238 240） | 6.67 | ≥4.5 |
| 同上 on active（228 228 231） | 6.09 | ≥4.5 |
| Playground composer 占位文字 82 82 91 on 白（刀 18；此前浏览器默认色 139 139 141） | 7.73（此前 3.40） | ≥4.5 |
| `--sidebar-foreground` 63 63 70 on card-muted / hover / active | 10.01 / 9.01 / 8.23 | ≥4.5 |
| `--foreground` 24 24 27 on 白 / on active | 17.72 / 13.96 | ≥4.5 |
| `--primary-foreground` 白 on `--primary` 24 24 27 | 17.72 | ≥4.5 |
| `--ring` 82 82 91 on 白 / background / active | 7.73 / 7.22 / 6.09 | ≥3（非文本） |
| `--border`/`--input` 212 212 216 on 白（V3 224 225 230 为 1.31） | 1.48 | 装饰线/控件边，**不要求 3:1**，只要不低于 V3 |
| `--border-subtle` 228 228 231 on 白（V3 为 1.21） | 1.27 | 同上 |

对照：v4 原值 `#71717a` 在 background / hover / active（均按 v4 值）上为 4.51 / 4.17 / 3.81；V3 的 105 107 118 在 V3 的 hover / active（232 231 237）上为 4.64 / 4.31（active 本就不过）。

**占位文字（刀 18）**：Studio 亮色内所有 `input`/`textarea` 的 `::placeholder` 统一取 `--muted-foreground`（`theme.css` 作用域块后的一条规则 `:root:not(.dark) .studio-skin-v4 :is(input, textarea)::placeholder`）。`adminFieldClass` 字段本就是 `placeholder:text-admin-muted`，取值不变（7.73）；只有 Playground composer（assistant-ui 的 textarea，无占位色类，走 Tailwind preflight 的 currentColor 50%）由 3.40 变为 7.73。Studio 暗色与非 Studio 页面不在作用域内，渲染不变（暗色 composer 占位 130 132 137 on 24 26 33 = 4.64，e2e 有基线断言）。CodeMirror 的占位（`.cm-placeholder`，Instructions 编辑器清空时出现）不在本规则范围，由 `markdownPromptEditor.tsx` 的 `EditorView.theme` 自管（刀 20）：原为固定 #888（亮 3.40 / 暗 3.69）；现亮色取 `--muted-foreground`（非 Studio 105 107 118 对 250 250 251 = 5.08；Studio 82 82 91 = 7.41），暗色取 `--sidebar-foreground`（196 198 208 对 oneDark 底叠活动行 ≈42 49 61 = 7.68，`--muted-foreground` 在该底只有 4.45 故不用）。暗色底是 oneDark 的固定色板，不跟 token 走，取值须按其实际底色算。

**<sm 触控（刀 20）**：顶栏 / 全局 Header 的账户头像按钮视觉不变，<sm 用 `max-sm:before:*` 伪元素把可点区扩到纵向 44（横向 Studio 52、全局 ≥120，已 ≥44）；不靠放大按钮本体，因此 hover 底、焦点环与顶栏 44 高都不受影响。

**Studio 结构与密度（刀 19）**：只用既有档位。标题带一行装下「名称 · 状态 · live 版本 · 草稿态」，meta（code / 更新时间）≥sm 靠右；Playground 头 36（<sm 折行为两行共 64：首行 48 放视图切换与按钮，模型行单独占第二行 16，Q6），新预览图标化；Runs 卡片 `px-3 py-2 gap-1`、卡片间距 6；元信息归属 chip（圆角 6、`font-mono` 12）与用量同行。<sm 的触控目标（标题带 Tab、Playground 头三个按钮、「查看本轮」、Runs 卡片/返回/打开 Playground/分页）统一 `min-h-11` / `min-w-11`；≥sm 保持紧凑。凡是触到的 `rounded`/`rounded-sm`（4px）顺手落到 `rounded-md`（6），未新增 4/5 圆角。详见 `design/v4/IMPLEMENTATION.md` §29。

**已知不由 token 管的项**：`Save` 禁用态靠 `opacity` 变灰，不是 token。

## 3. 间距阶梯

4px 基准，只许用阶梯值（Tailwind 默认刻度同源，成文约束用法）：

| 值 | 用途 |
|---|---|
| 4 | 图标与文字间、标签内、菜单 item 间 |
| 6 | 微间距：label 与字段间距（§8）、紧凑处小间隙 |
| 8 | 紧凑元素间（按钮组内、行内操作） |
| 10 | 微间距：分段控件按钮内边距等组件级取值 |
| 12 | 菜单 item 内、卡片内小区块 |
| 14 | 微间距：compact 档内容 padding（§4 的 14/20/28）、时间线条目纵距（§11） |
| 16 | 表单字段纵距、卡片间纵距、工具栏内分组 |
| 20 | default 内容 padding、卡片内 padding（中档） |
| 24 | comfortable 卡片 padding、分区之间 |
| 32 | 页面大分区之间 |
| 40/48 | 空状态上下留白、登录等特殊页 |

6/10/14 为微间距成员，与 Tailwind 分数刻度同源（gap-1.5＝6、gap-2.5＝10、gap-3.5＝14），2026-11-12 批次 C（#230）按代码既成事实补入，非放宽新规格。禁止 `p-[13px]`、`mt-[7px]` 之类阶梯外任意值出现在页面里（组件内部实现细节除外，但须回到阶梯值）。

**圆角阶梯**（V3；V4 稿另有 4/5/7，尚未落地，以 `design/v4/` 为准，待迁移核对）：6（sm 控件、分页、骨架）／8（图标钮等）／**9（工作面 shell，V3）**／10（组件级）／12（容器）／14（空状态图标盒）／16（大容器上限）。

## 4. 布局壳规格

（以下为 V3 数值，仅未迁移页面现行；V4 Studio 壳见 §1 后提示与 `design/v4/`，**本节数值待迁移核对**。）V3 证据：`design/v3/reference.html`（历史/参考；`.app` 220 栅格、`.work` margin 8＋radius 9、`.top` 52、`.split` 190、`.modelgrid` 245、`.debuggrid` Inspector 320）。

- **高度与滚动所有权**：外层 `h-dvh` + `overflow:hidden`；工作面 `.admin-workspace-shell` 锁高不外溢。**列表页**由 `.admin-main` 滚动；**编辑/调试**页根挂 `.admin-page-fill`（main 经 `:has` 改为不滚），可滚区挂 `.admin-pane-scroll`。禁止整页与内层双滚动条。
- 侧栏：展开 **220** / 折叠 **64**；底色 `--sidebar`；菜单区独立 `overflow-y-auto`。
- 顶栏：高 **52**，sticky，`--header-background`，border-b，z-20；桌面折叠钮在侧栏品牌区；列表首页顶栏不重复正文主标题（保留 Workspace 上下文）。
- 工作面：桌面 margin **8**（贴侧栏侧为 0）、radius **9**、1px 边；白连续面，不再套厚卡片外壳。
- 内容：padding 随密度（24／28／16）；数据页铺满；设置/表单 1200、文档 880。
- 面板宽：配置子导航 **190**（`--admin-config-subnav-width`）；模型通道 **245**（`--admin-model-channels-width`）；Inspector 默认 **320**（`--admin-inspector-width`）。
- 响应式：≥lg 侧栏常驻；<lg 抽屉化（遮罩 z-40、抽屉 z-50）。
- **z-index**：内容 0 / 顶栏 20 / 下拉 30 / 遮罩 40 / 抽屉与弹窗 50 / toast 70。禁止自创 z。

**页面骨架（四类，新增页面先对号入座；禁止页内再造同款壳）**：

| 骨架 | 构图 | 滚动 | 必用共享件 | 边界 |
|---|---|---|---|---|
| **1. 列表页** | `AdminPageHeader` → SearchToolbar/FilterTabs → DataTable（可加列显隐） | `.admin-main` | DataTable、StatusTag、CopyableText、controls | 不自绘表/空态；不套厚卡外壳 |
| **2. 设置页** | 限宽 1200；分区纵列；底/区末 FormActions 右对齐 | 通常 main 滚 | FormDialog／抽屉、controls、Alert | 分区用标准卡（border、无 shadow）；不另造设置壳 |
| **3. 详情/编辑页** | 页头（可选 breadcrumb）+ 分区编辑面 | 优先 `.admin-page-fill` + `.admin-pane-scroll` | AdminPageHeader、FormDialog、CopyableText | Prompt 等长编辑器属本类内部滚；不双滚动 |
| **4. 工作台页** | 左二级导航 **190** + 右内容；Debug＝聊天 + Inspector **320**；模型 API＝通道 **245** + 详情 | 内部分栏各自 `.admin-pane-scroll` | 壳 token、现有 Workspace/Config layout、Inspector | 二级导航与主侧栏同激活态；不页内重写侧栏选中色 |

Gate 2 标杆：列表＝`/agent`；编辑＝Prompt；工作台＝Debug／模型 API。Gate 3 迁移只换皮入座，不新开骨架品种。

## 5. 侧边栏规格

> V3 数值（未迁移页面）；Studio 不渲染全局侧栏，以 `design/v4/` 为准，**本节数值待迁移核对**。

- 品牌区：高与顶栏对齐（52）；logo 块 29、圆角 7、深底标「AC」；产品名约 13/600。
- 分组标题：11px、600、大写、tracking 0.06em、muted；组间距约 24，组内 gap 3。
- 菜单 item：高随密度（≈34 default），图标 16（Lucide），圆角 6，文字 14/500；hover＝中性选中色半透明；**激活态＝中性灰浅底 + 正文色加粗（无左指示条、无紫色浅底）**。折叠态只显图标。
- 工作台二级导航与主侧栏共用同一 item／激活态规格，禁止另写一套选中色。

## 6. 顶部 Navbar 规格

> 以 `layouts/components/header.tsx` 与 V3 `.top` 为准（V3 数值，仅未迁移页面；Studio 顶栏为 44 的自有顶栏，以 `design/v4/` 为准，**本节数值待迁移核对**）。

- 壳：高 **52**、sticky、`--header-background`、border-b、z-20。
- 左：<lg 抽屉菜单钮；≥lg 无折叠钮。其后为 Workspace 上下文 + 当前页标题（静态 nav 键优先、其次后端菜单标题）。
- 右：用户菜单（头像 + 名 + ChevronDown；含「外观设置」「退出登录」，退出二次确认）。密度在外观抽屉，不常驻顶栏。
- 外观抽屉：右出 560；主题／字号／密度／主色／侧栏折叠／语言／恢复默认。
- 图标钮：`.admin-icon-button`（32）；头像 28 圆。

> **非基线**：顶栏全局搜索、通知铃、深色快捷钮未立项。页内 `AdminPageHeader` breadcrumbs 属详情/编辑页元素，不在此列。

## 7. 控件规格

**尺寸三档**（高）：sm 28（行内操作、分页、标签旁按钮）／md 随密度（default ≈34）／lg 44（页面主 CTA、弹窗确认）。圆角：控件统一 **6**（`--admin-radius-sm`，对齐 V3 button）。

**按钮五类 × 状态矩阵**（底／字／边框取 token，禁止原生色）：

| 类 | 静止 | hover | active | disabled |
|---|---|---|---|---|
| primary | primary 底 + on-primary 字 | 底 92% | scale(.98) 按压 | 50–60% 透明、无指针 |
| secondary | card 底 + border + 主字 | card-muted 底 | 同 hover | 同上 |
| ghost | 透明 + 主字 | primary 7% 底 | card-muted 底 | 40% |
| danger | danger 底 + 白字（三档齐全） | 底 92% | scale(.98) | 60% |
| danger-ghost | 透明 + danger 字 + danger 35% 边 | danger 8% 底 | danger 浅底加深 | 40% |

- focus-visible 全类统一：2px `--ring` 外环 + 2px 偏移（终结逐处手写 ring 任意值）。
- loading：按钮内 spinner 16 替换图标、文字保留、禁点；提交中只禁提交钮，不整表单禁用，防闪烁。

**输入类**：输入框/选择器与 md 按钮同高同圆角；边框 `--input`（未启用时 border），focus＝主色边+ring；占位符 muted；禁用＝muted 底 + muted 字。
**开关/复选/单选**（标准件，禁止各页自写）：开关 36×20、圆点 16（带微阴影）、开态主色底、过渡 150ms；复选/单选 16 方/圆、选中主色底白勾；文字与控件间距 8，整行可点。
**密钥/代码字段**：等宽字体 13、脱敏显示（• 占位）、右侧附 secondary 复制钮（CopyableText 同款行为），明文只在用户主动显示/复制时出现。

## 8. 表单规范

- label 上置：12px/500、与字段间距 6；必填以 danger 色 `*` 后缀；帮助文字 12 muted 在字段下 4px；校验错误文字 12 danger 替换帮助位（错误位预留一行高，布局不跳动）。
- 字段纵距 16（comfortable 20）；双列只用于短字段（≥md 才分列，列距 16）。
- **浮层分工（v2 定案）**：字段多、带说明或分步的表单用**抽屉**（右出 560，结构：头 64 标题+关闭钮／内容滚动／底部操作条以 border-t 分隔、右对齐）；简单确认与短表单用**弹窗**（宽阶梯 S 400 / M 560 / L 720，标题 16/600，内容 padding 20，底部操作右对齐）。危险确认弹窗：左 40 圆角 10 的 danger 10% 底图标徽章，确认钮用 danger，文案必须写明操作对象名与不可恢复性。
- 提交反馈：成功 toast + 关浮层 + 列表刷新；失败保留输入、错误落字段或浮层顶部 alert 区（字段级优先）。

## 9. 表格规格（DataTable 定案）

- 容器：圆角 12、border、无 shadow；表头固定高 40（text-xs 大写、muted、card-muted 底）与行密度脱钩为有意决定。
- 行：高随密度 36/44/52；hover＝primary 4% 底；选中行 primary 8% 底 + 左列复选 16；行操作列右对齐、sm 档 ghost/danger-ghost、间距 4，超过 3 个收进「更多」下拉。
- 列：文字左、数字右（tabular-nums）、状态居中用 StatusTag、时间列等宽数字；**主体列推荐「图标块 34（圆角 9、chart 色底白字）+ 主文 14/500 + 副文 12 muted」双行结构**（账号/入口/用户类列表的标准形态）；用量类列用迷你条（宽 86、高 5、chart 色）；长文本截断 + title/展开，ID、URL、key 类字段用 CopyableText。
- 分页：右对齐，页码钮 28 方、圆角 6、hover primary 7% 底、当前页主色底白字；总数文案 12 muted 在左。
- 状态：加载＝骨架行（行高同密度档，3–5 行）；空＝组件内置空状态；错误＝内置错误态（danger 图标 + 重试）。页面禁止自绘表格或自写空状态。
- 组合方式：页面直接组合工具栏＋DataTable，不设组合壳（2026-11-12 批次 E #234 撤除零采用的 AdminDataTable 组合壳）。

## 10. 卡片与 Item 规格

- 标准卡：圆角 12、border、card 底、无阴影；padding 随密度 16/20/24；卡头＝16/600 标题（可带 18 图标）+ 右侧操作（sm 钮），卡头与内容间距 12；卡片纵距 16。
- 可点击卡（hoverable）：hover 时边框转 primary 35% + `--shadow-pop` + 上移 1px，过渡 180ms；不可点击的卡禁止加此态。
- 统计卡：标签 12 muted（右侧可挂状态标签）、数字 24/600 tabular-nums、环比行 12（涨 success 跌 danger，带 ▲▼）、**趋势型带 30px 高 sparkline（chart 色 2px 线，无轴）**；四列栅格（<1150px 转两列）。
- 列表 item（非表格场景）：行高最小 56，左图标/头像 34–36，主文 14/500 + 副文 12 muted，右状态或操作；分隔用 border，hover accent。
- 标签（StatusTag 定案）：高 22，圆角全 pill，字 12/500，底＝状态 muted-bg、字＝状态深一档、**前带 6px 同色状态点**；同一状态全站同色（状态→色映射表进附录，新增状态先登记）。
- **组链可视化（产品特色组件）**：按模式分行（行首 64 宽大写分组标），节点＝圆角 10 边框卡（名称 13/600 + 模型 12 muted），主用节点主色边 + 5% 底 + 「主用」标签，失效节点虚线边 + 55% 透明；节点间连线带触发条件小字（如「429/5xx 时」）。用于 AI 设置与代理页的链路呈现，禁止用纯文字描述代替。

## 11. 反馈与浮层

- 状态呼吸点：8px 状态色圆点 + 2s 扩散环动画，仅用于「服务运行中」类活状态，静止状态用普通状态点。
- 页内 Alert：圆角 12、状态 muted-bg + 状态色边 35%、图标 18、主文 14 + 副文 muted、右侧可带 sm 操作钮；与 toast 分工——toast 管操作结果，alert 管页面状态（过期、失败、公告）。
- Toast（sonner）：右上（2026-11-12 kou 拍板从上传规范，取代原右下定案），实现以 `main.tsx` 的 `<Toaster position="top-right" />` 为准——sonner 默认样式（宽约 356、默认图标与文案层级）、默认时长（4000ms）、可手动关闭、不启用 richColors（2026-11-12 批次 A #226 落地，批次 C #230 对齐本文）。以下三条原定案**未采用（从 sonner 预设行为）**，保留记录、不删史：左 3px 状态条 + 标题 14/600 + 副文 12 muted 的自定义排版；成功 3–3.6s / 失败 5s 的分类时长；同类连发合并计数。
- 抽屉/弹窗/遮罩：遮罩 slate-900/45%，抽屉动画 240ms ease-out，弹窗 180ms 缩放+上浮入场；Esc 与点遮罩关闭（危险确认弹窗除外，须显式选择）。
- 时间线（活动/审计呈现）：左 1px border 竖线 + 7px 圆点（重要事件主色边），事件主文 14、时间 11 muted，条目纵距 14。
- 空状态：52px 圆角 14 的 muted 图标盒（图标 24）+ 主文 14/500 + 副文 12 muted + 可选 sm 主按钮；用于空列表、搜索无结果、未配置三类场景，文案须给出下一步动作。
- 骨架屏：圆角 6、muted 10–18% 渐变扫光 1.4s，行高与真实内容同高，禁止用转圈代替内容区加载。
- 异常页：403（无权限）与 404（页面不存在）各有专属页，形态统一为圆形图标徽章＋标题＋说明＋「返回首页」主链接（与 ForbiddenPage 现行形态一致），禁止静默重定向或白屏代替。落点：403＝`ForbiddenPage`（PermissionGuard 触发）；404＝`NotFoundPage`（catch-all 渲染，不在布局壳内，页面自带全屏居中容器）。

## 12. 图标

- 只用 Lucide（SVG，stroke 2、圆头圆尾、currentColor）；**禁止用字符、emoji 或私有字体充当图标**。
- 尺寸阶梯：14（标签内/行内辅助）、16（按钮内、表单）、18（菜单、卡头）、20（顶栏、工具）、24（空状态、统计）。
- 语义唯一：同一含义全站同一图标（映射进附录：设置＝SlidersHorizontal、智能体＝Layers、API 管理／代理＝Zap、AI 用量＝BarChart3、知识库＝BookOpen 等，新增先登记）；状态图标才用状态色，其余随文字色。后端 `menu.icon` 字符串经 `utils/menu.ts` `ICON_MAP` 映射（`layers`／`zap`／`chart`）。

## 13. 字阶与动效

> **FE-2c（2026-12-16 拍板：V4 档全站采用）**：在 V3 阶梯之外增加 V4 档，全部为 `theme.css` `@theme inline` token：
> 圆角 `rounded-v4-xs` 4／`rounded-v4-sm` 5／`rounded-v4-md` 7（加 Studio 已用的 6 `rounded-md`）；
> 字号 `text-v4-2xs` 10.5／`text-v4-xs` 11／`text-v4-sm` 12.5／`text-v4-base` 13.5（只定字号，行高沿用继承值）。
> 另补 V3 档 token `text-v4-micro` 10、`text-v4-title` 20。**禁止** `text-[Npx]` 任意字号（FE-6b 后基线 0，棘轮 `test:design` 拦截新增）。
> 归并规则：10→`text-v4-micro`，10.5→`text-v4-2xs`，11→`text-v4-xs`，13→`text-v4-base`（与 Studio 方案一致），19→`text-v4-title`。


> V3 字阶；V4 稿的字号档（13.5/12.5/11/10.5）与 IBM Plex 尚未落地，现仍用本表。以 `design/v4/` 为准，**本节数值待迁移核对**。

| 号 | 用途 | 字重 | 行高 |
|---|---|---|---|
| 10 | kicker/眉题（大写宽距） | 600 | 1.2 |
| 12 | 辅助、标签、表头、分组标题 | 400/500 | 1.4 |
| 14 | 正文、控件、菜单 | 400/500 | 1.5 |
| 16 | 小节标题、卡头、弹窗标题 | 600 | 1.4 |
| 20 | 页标题（仅 AdminPageHeader） | 600 | 1.3 |
| 24 | 统计数字 | 600 | 1.2 |

字体栈与根字号偏好（14/16/18）保留现状；数字一律 tabular-nums。
**动效定案**：hover/状态色 150ms、卡片 hover 与浮层入场 180–200ms、抽屉与侧栏折叠 200–240ms ease-out、呼吸点 2s 循环；禁止 >300ms 的界面过渡与无意义入场动画。

## 14. 合规自检清单（新增/修改页面或元素后逐项过）

1. 颜色只用 token（无 hex、无原生色类、无任意值色）；选中态中性灰；紫仅主按钮/焦点；深色成对不露馅。
2. 元素先查组件：DataTable、FormDialog、StatusTag、AdminPageHeader、SearchToolbar/FilterTabs、CopyableText、controls——有现成不用现成＝不合规。
3. 尺寸：壳层走 V3 `--admin-*`；控件三档、间距阶梯、圆角含工作面 9、字阶六级；密度变量不写死。
4. 滚动所有权正确（列表 main 滚／编辑调试内部滚），无双滚动条。
5. 图标 Lucide、状态齐全（加载/空/错/禁用）、focus 环可见。
6. Studio 范围与 `design/v4/prototype.html`（及 `IMPLEMENTATION.md` 的已记录取舍）逐眼对照；未迁移页面与 V3 `reference.html`（历史/参考）同类元素对照；缺组件先开 Issue；新 token 先改 theme.css 与本文。

## 15. 权威与落地

- **视觉权威（意图与验收）**：**V4**——`docs/admin-web/design/v4/`（`README.md`、`prototype.html`、`IMPLEMENTATION.md`），2026-12-14 用户决策；已落地范围仅 Agent Studio（范围见文首）。尚未迁移页面暂按 V3 数值（`design/v3/reference.html`，已降为历史/参考，见同目录 `README.md`），迁移时以 V4 为准。
- **成文规格**：本文；**执行硬约束**：`.cursor/rules/admin-web-design.mdc`（已于 2026-12-14 同步本次权威切换：V4 Studio／V3 未迁移页面）。
- **实现正源（运行时）**：`apps/admin-web/src/assets/styles/theme.css` + `layouts/**`。
- **冲突处置**：实现 ≠ 设计稿（Studio 范围为 V4，未迁移页面为 V3 数值）→ **先改实现**对齐；不得用「代码已如此」自动改规范。仅设计决策变更时按设计稿 → 本文 → theme 顺序同步。业务／API／RBAC 冲突仍以代码与 CURRENT_STATE 为准。
- **历史**：V3 `reference.html`——不指导新实现。V2 任务书与原型、`design-preview.html`、`UI_STYLE_AGENT.md` 已于 2026-12-14 移除，见 git 历史。
- Portal 分册另行维护，与本册分开。
