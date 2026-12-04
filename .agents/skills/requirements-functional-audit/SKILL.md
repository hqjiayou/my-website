---
name: requirements-functional-audit
description: Audits requirement quality and requirement-to-code consistency for a change, module, or project area. Use when reviewing whether acceptance criteria, Issue UoW, CURRENT_STATE, or contracts match real implementation; when checking completeness, placeholders, fake wiring, over-implementation, state flows, frontend-backend closure, permissions, data consistency, edge cases, or verification evidence. Use from /review (change verify), /audit (area inventory), integration-reviewer, and area-reviewer. Do not use for style-only or readability-only reviews.
---

# Requirements & Functional Audit

本仓能力 Skill（非上游全量安装）。从 OpenSpec `verify-change` 的三维核验与 GitHub Spec Kit `analyze` 的交叉一致性检测抽取方法，接到现有 `/review`、`/audit`、`integration-reviewer`、`area-reviewer`。**不**引入 OpenSpec CLI、`.specify/`、平行 `SPEC.md` 树，也**不**安装完整 `code-review-and-quality` / `spec-driven-development` 工作流。

与 Rules / 契约 / `AGENTS.md` 冲突时以 Rules / 契约 / `AGENTS.md` 为准。

## 需求依据（本仓 SoT）

按可用程度取用，缺什么就标 **Not verified**，不要发明平行规格：

| 优先 | 来源 |
|------|------|
| 1 | 本次任务的验收项、GitHub Issue UoW、派工 brief |
| 2 | 代码 + DB/Flyway |
| 3 | 域 `CURRENT_STATE`、`docs/contracts/`、ADR |
| 4 | OpenAPI / 前端类型与 API 客户端 |

禁止把 git 历史中的旧 audit / archive / implementation-history 当作现行需求。

## 两种入口（同一套方法）

| 入口 | 范围 | 消费者 |
|------|------|--------|
| **变更核验** | 本次 diff / 声明改动集 ↔ 其验收项或 Issue | `/review`、`integration-reviewer` |
| **域审计** | 模块或功能链（可整仓分段）↔ 声明能力与契约 | `/audit`、`area-reviewer` 功能完善审查 |

域审计不局限于 git diff。整仓时按模块分段，一段结束后再问要不要下一段。

## A. 需求质量（改编自 Spec Kit analyze）

在对照代码之前，先建**需求清单**（稳定键：验收项原文、Issue 勾选项、CURRENT_STATE 声称能力、契约端点/字段）。

检测（高信号，合计不超过约 50 条；其余进溢出摘要）：

| 类别 | 查什么 |
|------|--------|
| 歧义 | 「更快 / 完善 / 支持 / 优化」等无度量词；未定义的「正确」 |
| 欠规格 | 有动词无对象或无成功条件；验收句无法用测试或一条请求证伪 |
| 重复 / 冲突 | 近义重复；同一概念多名；两条需求互相排斥 |
| 覆盖缺口 | 需求无对应实现入口或任务；有实现/任务却无任何需求依据（过度实现候选） |
| 边界空白 | 未写失败、无权限、空列表、并发/重试、幂等 |
| 宪章对齐 | 与 `project.mdc`、模块 Rules、ADR（尤其 ADR-0004/0005）MUST 冲突 → 一律按严重问题报 |

变更核验：若派工未给验收项，先向主会话索取；没有依据时 **Correctness / Completeness 标 Not verified**，仍可做模块边界与安全触达检查，但不得声称「需求已满足」。

## B. 实现核验三维（改编自 OpenSpec verify-change）

每维可标：通过 / 问题 / **Not verified**（缺证据）/ **Not applicable**。

### 1. Completeness（完整性）

- 需求清单中每条是否有真实入口（路由、API、菜单/权限、调用链）
- 分类沿用 area-reviewer：`已接上` / `占位` / `未做` / `既定不做`
- 占位与虚假实现（见下）不得标成已接上
- 「既定不做」必须有文档或测试锁住的依据

### 2. Correctness（正确性）

对每条 ADDED/MODIFIED 意义的需求（或验收项）：

- **需求 ↔ 代码映射**：指出实现路径；意图是否一致
- **业务状态流转**：写入点、读回点、失败是否回滚或明确错误；禁止只靠文件级可变变量冒充业务状态
- **前后端闭环**：Frontend 类型 ↔ Backend DTO ↔（若有）Python schema；分页、枚举、错误码同一套；UI 操作能打到真实 API
- **场景覆盖**：主路径 + 空值/失败/无权限/边界；有测试或可引用的请求证据更佳
- **权限与数据**：新入口走已有鉴权；列表过滤与权限范围一致；读写同一真相源（Java 业务库 vs Python 不落业务库）

### 3. Coherence（一致性）

- 行为变化是否同步 CURRENT_STATE / 契约 / OpenAPI（任务范围内）
- 实现是否遵循本模块已有模式；跨模块是否只经已有 API/DTO/`HttpAgentClient`
- **过度实现**：diff 或域内出现验收项/Issue/契约未要求的能力、额外抽象、顺手重构 → 标出并建议移出或开 Issue，不当作本轮必做功能
- 与 `project.mdc`「只改任务必要范围」冲突的扩大，记为问题

## C. 虚假实现 / 硬编码 / 占位

发现即写入报告（变更核验可到 HIGH/BLOCKER；域审计进「占位」或单独「虚假实现」）：

| 形态 | 例 |
|------|----|
| 占位 | 空实现、固定返回、`NotImplemented`、仅类型/路由无线 |
| 虚假 | mock / 本地常量冒充 LIVE；失败或无 Provider 仍返回成功（违 ADR-0004 → BLOCKER） |
| 硬编码 | 环境专用 URL/账号/权限码写死；本应配置或主数据的值塞进代码 |
| 吞错 | catch 后返回「成功」或默认业务态，掩盖未实现 |

## D. 验收证据

- 变更核验：优先看是否已有失败过再转绿的测试、或可复述的请求/响应；作者自述不算通过
- 有测试但看起来永远为真：沿用 integration-reviewer 的条件翻转探针规则
- 域审计：静态调用链可作为「已接上」的初步依据；声称「已验证」却无测试、无契约测试、无手工路径时标 **Not verified**
- UI 行为无运行证据时写明限制，不假装已点过浏览器

## 明确不做

- 不把可读性、行数、命名偏好、抽不抽函数写成问题（与 integration-reviewer 一致）
- 不安装或初始化 OpenSpec / Spec Kit / 上游 SDD 全流程
- 不另起 `/spec-*` 平行入口；方法只挂在 `/review` 与 `/audit`
- 不借审计扩大重构或补功能（补功能走 `/dev`，修缺陷走 `/fix` 或 `/hunt`）

## 输出约定

### 变更核验（并入 integration-reviewer）

在既有四层结论上，增加一小段：

```markdown
## 需求核验
| 维 | 状态 | 说明 |
|----|------|------|
| Completeness | … | … |
| Correctness | … | … |
| Coherence | … | … |

需求依据：<验收项 / Issue / 无则 Not verified>
过度实现：<无 / 列表>
虚假或占位：<无 / 列表>
```

问题行仍用 BLOCKER / HIGH / MEDIUM / LOW；需求未实现、虚假 LIVE、权限缺失等按现有严重级别表归类。

### 域审计（并入 area-reviewer 功能完善审查）

在四类清单之前或之后输出：

1. 本段范围与需求依据来源  
2. 需求质量问题（歧义 / 欠规格 / 冲突 / 宪章）  
3. 三维摘要表（Completeness / Correctness / Coherence）  
4. 四类能力清单（已接上 / 占位 / 未做 / 既定不做），含虚假实现标注  
5. 过度实现与文档漂移  
6. UNKNOWN / Not verified  

## 与上游 Skill 的取舍（备忘）

| 来源 | 采纳 | 不采纳 |
|------|------|--------|
| addyosmani `code-review-and-quality` | 先测后码、核验作者验证故事、正确性/边界 | 五轴全文、可读性/行数门禁、完整合并仪式；**代码质量仍由 `integration-reviewer` 四层承担，本 Skill 不重复做单文件/落点/行数审查** |
| addyosmani `spec-driven-development` | 假设外显、成功标准可证伪、Out of Scope、反过度实现 | SPECIFY→PLAN→TASKS 闸门与 `spec/` 产物（本仓用 Issue UoW + architecture-planner + `/dev`） |
| OpenSpec `openspec-verify-change` | Completeness / Correctness / Coherence 报告形态 | CLI、`openspec/` 目录、归档流程 |
| Spec Kit `analyze` | 歧义/重复/覆盖缺口/冲突检测 | `spec.md`/`plan.md`/`tasks.md` 固定三联与 constitution 文件 |

加载纪律：进入审查/审计阶段只 Read 本 Skill（外加按表触达的 security / api）；**禁止**再安装或并行加载 `code-review-and-quality` / `spec-driven-development`。
