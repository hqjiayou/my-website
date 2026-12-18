# V6 跟踪（值班台 × 墨与脉搏 × 设计内核）

> 2026-12-18 立项。V5 收官后，kou 批准三份 V6 方向提案并要求深入功能模块/元素层级；
> 三份深度规格（值班台模块、设计内核工程、全站综合）在项目档案
> `v6-deep1/2/3-*-2026-12-18.md`，本文是实施跟踪源。
> 三条系统法则：**颜色主权**（chrome chroma=0，彩色只属 Agent/状态）、
> **值班台关系**（落点=处置队列，系统推送人判断）、**设计内核**（规格即编译器，漂移即构建失败）。
> 分支：`v6`（自 dev 切出）；每切片以 build/lint/test:design/test:qa/mock e2e + CI 为完成定义。

## 阶段与切片状态

| 阶段 | 切片 | 状态 |
|---|---|---|
| S0 内核地基 | tokens 内核化：`design/kernel/tokens.json` 单源生成 theme.css 三标记区 / tokens.ts / DESIGN_SYSTEM 色板表 / 合法名清单；对比度断言（24 格）；漂移检查并入 test:design（CI 无 workflow 变更） | ✅ 6642897e |
| S1 身份样张+外壳 | AgentSpine/AgentPulse（12 环 OKLCH 身份色、状态覆写、reduced-motion）；Agent 列表书脊+脉搏+自述行；侧栏「需要你」入口+徽标（P0+P1） | ✅ 本批 |
| S2 值班台核心 | 收件箱 v0（失败运行 P0 扇出 / 经验待审 P1 / 评测退化 P2，键盘流 J/K/A/R/X/Enter、undo、部分失败、60s 轮询）；自述 v0（模板引擎+证据链）；落点偏好 landing（默认 inbox，可切回 agents） | ✅ 本批 |
| S2 | 意图命令层 v1（白名单：改 temperature/暂停恢复/发布/批准驳回经验/查失败运行/重新嵌入/切链预设+跳转；diff 预览+undo+不可逆确认+审计 localStorage+顶栏 P0 红点） | ✅ 本批 |
| S2 | 探针台 v0（右栏探针/試聊頁籤默認試聊（b651fd90）、逐題預覽 SSE、拒答詞表判定+人工標記、退化對照、publish bar 退化確認；探針集 localStorage，G10 後端正解） | ✅ 本批 |
| S2/S3 | 状态感知导航完整版（Agent 置顶区+自述截断+顶栏 P0 红点） | ✅ |
| S2/S3 | 分面契约 #295 全链（后端四参+前端 chip 由契约生成，backend=ready） | ✅ 3e75950b |
| S2/S3 | 信任梯度 #296 全链（V83 tool_permission_modes 三态、bundle 携带、运行时不静默放行、技能 chip 三段切换） | ✅ 193f76da |
| S3 | 值班台后端批 G1/G3/G5（聚合端点替代扇出、处置/审计落库 V84，前端后端优先降级扇出） | ✅ 182230eb |
| S3 | 探针台后端化 G10（agent_probe V85 整表替换）+ NL 改配置 G11（复用意图白名单） | ✅ 8b5aae6c |
| S3 | durationMs 分布统计端点（P90 介入门槛判定，G8 前置） | ✅ |
| S4 | 纸/墨 OKLCH 全色迁移+身份色相断言+灯下模式 v0（意图面板触发） | ✅ ebe0e5ac |
| S4 | 颜色主权 chroma lint（chrome 色度为 0 进 design check）+ 双体字 serif token 落自述面 | ✅ 0354582f |
| S3 工作台深水 | 回放 scrubber+快照（摘录版）；durationMs 分布统计决定介入做不做；墨线图用量页+异常卡 | ⏳ |
| S4 全站对齐 | Design API CLI（tokens/archetype/scaffold/check 四命令，check 并入 test:design CI 硬门）+ registry 26 路由登记（逃生口 11 带 reason，D2 下架後）+ rules.json | ✅ 本批 |
| S4 全站对齐 | 保留微调 14 页逐页对齐；页面 schema+渲染器首批；灯下其余三触发点 | ⏳ |
| S5 收官 | 占位页下架 D2（analytics/params/system/developer，菜单 V76 已退役）；/ai/prompts 合并試做後撤回（存量對比度測試承重，071a82f7） | ✅ 31a15dcc |
| S5 收官 | 证据矩阵生成；双端 tokens（portal 去留未定）；旧别名删除 | ⏳ |

## 后端缺口（deep1 G1–G14 摘要）

前端可先行 8 个（v0 替代已用）；必须等后端 6 个：单工具暂停（#296 字段）、
span 事件流、运行控制、#296 信任全链、#295 分面、批准挂起。
L 级全部设前置门槛（如介入先看 durationMs P90<10s 则只做回放）。

## 待 kou 裁决（deep3 D1–D10，未决前不擅自执行破坏性项）

- D1 三条系统法则整体接受（已按接受推进 S0–S2 首批）
- D2 占位页删除——**已执行**（31a15dcc，四頁下架；数据分析未并用量）
- D3 落点改收件箱（已实施，可切回；两周使用证伪）
- D4 Agent 列表行高 48 vs 卡片模式（现行：自述行自然撑高，待样张判断）
- D5 身份色哈希+手动改色 12 环（哈希已实施，手动改色待后端偏好字段）
- D6 灯下模式触发点与幅度（未实施）
- D7 宋體文稿声部（S4，先验字体包体积）
- D8 活 Trace 介入（先统计 P90）
- D9 渲染器覆盖范围（只列表/记录/设置形狀）
- D10 六阶段顺序（按此推进）

## 验收证据

- S0：theme.css diff 仅标记+注释迁移（零渲染变化）；tertiary 改回 0.45 被对比度门槛拦截
  （2.84<4.5）；手改生成物被漂移检查拦截；build/lint/test:design/test:qa 全过。
- S1+S2 首批：mock e2e `24-v6-inbox` 4/4（落点/键盘批准/徽标清零、P0 卡+X 忽略+undo、
  P2 退化卡不入徽标、列表书脊/脉搏/自述行）；全量 mock e2e 回归见提交记录。
- 教训沿用 V5：本地全绿不算完成，push 后 CI 绿才算；visual 基线因列表行变化需以 CI 快照再生。

## 2026-12-18 獨立深查與修復批

kou 不信任自報，派 3 子 agent 深查（前端/後端/證據）。結論：骨架真、CI 綠真，但 #296 安全宣稱三條繞過（全 OFF 回落進程默認、自選繞過、hash 不穩定）、處置表唯一鍵衝突、不可逆繞確認框、探針同步靜默丟數據等實錘。修復批：blockedSkillIds 下發執行層雙路排除＋顯式空集＋fail-closed＋normalize 保序/codec 排序＋V86 部分唯一索引與觸發器＋FieldStrategy.ALWAYS＋前端 H1–H3/M1–M3＋後端單測。合 dev 前 dispatch backend-ci。
