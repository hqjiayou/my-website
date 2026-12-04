---
name: requirements-functional-audit
description: Audits requirement quality and requirement-to-code consistency for a change, module, or project area. Use when reviewing whether acceptance criteria, Issue UoW, CURRENT_STATE, or contracts match real implementation; when checking completeness, placeholders, fake wiring, over-implementation, state flows, frontend-backend closure, permissions, data consistency, edge cases, or verification evidence. Use from /review (change verify), /audit (area inventory), integration-reviewer, and area-reviewer. Do not use for style-only or readability-only reviews.
---

# Requirements & Functional Audit

本仓能力 Skill（非上游全量安装）。从 OpenSpec `verify-change` 的三维核验与 GitHub Spec Kit `analyze` 的交叉一致性检测抽取方法，接到现有 `/review`、`/audit`、`integration-reviewer`、`area-reviewer`。**不**引入 OpenSpec CLI、`.specify/`、平行 `SPEC.md` 树，也**不**安装完整 `code-review-and-quality` / `spec-driven-development` 工作流。

与 Rules / 契约 / `AGENTS.md` 冲突时以 Rules / 契约 / `AGENTS.md` 为准。

## 预期需求 vs 当前实现（必须区分）

两套依据**不要混用优先级表**，也不要用实现反证需求正确：

| 角色 | 权威来源 | 用途 |
|------|----------|------|
| **预期需求** | 本次验收项、GitHub Issue UoW、派工 brief；开发前由 A 段审过的成功标准 | 回答「应该做成什么」；无则标 Not verified，**禁止**从现有代码倒推成需求 |
| **当前实现事实** | 严格按 `AGENTS.md` **Current Reality**：代码 + DB/Flyway → 域 `CURRENT_STATE` → `docs/contracts/` → ADR | 回答「现在实际是什么」；用来对照预期，发现漂移、占位、虚假实现 |

- CURRENT_STATE / 契约描述的是**现状或已承诺契约**，不是把代码洗成需求的许可证。
- 代码与预期冲突时：记「实现不符」或「文档漂移」，不要改写预期去迁就代码。
- 禁止把 git 历史中的旧 audit / archive / implementation-history 当作现行需求或现状。

域审计若无 Issue/验收项：需求清单只能标为「CURRENT_STATE / 契约**声称**能力」（现状声明），A 段仍可查歧义与欠规格；**不得**把「代码里已有」写成「需求正确且已满足」。

## 两种入口（同一套方法）

| 入口 | 范围 | 消费者 |
|------|------|--------|
| **变更核验** | 本次 diff / 声明改动集 ↔ 其验收项或 Issue | `/review`、`integration-reviewer` |
| **域审计** | 模块或功能链（可整仓分段）↔ 预期需求或现状声称 | `/audit`、`area-reviewer` 功能完善审查 |

域审计不局限于 git diff。整仓时按模块分段，一段结束后再问要不要下一段。

## A. 需求质量（改编自 Spec Kit analyze）

在对照实现之前，只对**预期需求**建清单（稳定键：验收项原文、Issue 勾选项；无预期时用 CURRENT_STATE/契约声称并标明「现状声明」）。

检测（高信号，合计不超过约 50 条；其余进溢出摘要）：

| 类别 | 查什么 |
|------|--------|
| 歧义 | 「更快 / 完善 / 支持 / 优化」等无度量词；未定义的「正确」 |
| 欠规格 | 有动词无对象或无成功条件；验收句无法用测试或一条请求证伪 |
| 重复 / 冲突 | 近义重复；同一概念多名；两条需求互相排斥 |
| 覆盖缺口 | 预期需求无对应实现入口；有实现却无任何预期依据（过度实现候选） |
| 边界空白 | 未写失败、无权限、空列表、并发/重试、幂等 |
| 宪章对齐 | 与 `project.mdc`、模块 Rules、ADR（尤其 ADR-0004/0005）MUST 冲突 → 一律按严重问题报 |

变更核验：若派工未给验收项，先向主会话索取；没有预期依据时 **Correctness / Completeness 标 Not verified**，仍可做模块边界与安全触达检查，但不得声称「需求已满足」。

## B. 实现核验三维（改编自 OpenSpec verify-change）

每维可标：通过 / 问题 / **Not verified**（缺证据）/ **Not applicable**。对照时读 **Current Reality**，与 A 段的预期清单逐条比对。

### 1. Completeness（完整性）

- 预期清单中每条是否有真实入口（路由、API、菜单/权限、调用链）
- 分类沿用 area-reviewer：`已接上` / `占位` / `未做` / `既定不做`
- 占位与虚假实现（见下）不得标成已接上
- 「既定不做」必须有文档或测试锁住的依据

### 2. Correctness（正确性）

对每条核心预期（或验收项）：

- **需求 ↔ 代码映射**：指出实现路径；意图是否与**预期**一致（不是「代码自洽即正确」）
- **业务状态流转**：写入点、读回点、失败是否回滚或明确错误
- **前后端闭环**：Frontend 类型 ↔ Backend DTO ↔（若有）Python schema；分页、枚举、错误码同一套
- **场景覆盖**：主路径 + 空值/失败/无权限/边界
- **权限与数据**：新入口走已有鉴权；读写同一真相源

### 3. Coherence（一致性）

- 行为变化是否同步 CURRENT_STATE / 契约 / OpenAPI（任务范围内）
- 跨模块是否只经已有 API/DTO/`HttpAgentClient`
- **过度实现**：验收项/Issue/契约未要求的能力 → 标出，不当作本轮必做
- 与 `project.mdc`「只改任务必要范围」冲突的扩大，记为问题

## C. 虚假实现 / 硬编码 / 占位

发现即写入报告（变更核验可到 HIGH/BLOCKER；域审计进「占位」或单独「虚假实现」）：

| 形态 | 例 |
|------|----|
| 占位 | 空实现、固定返回、`NotImplemented`、仅类型/路由无线 |
| 虚假 | mock / 本地常量冒充 LIVE；失败或无 Provider 仍返回成功（违 ADR-0004 → BLOCKER） |
| 硬编码 | 环境专用 URL/账号/权限码写死；本应配置或主数据的值塞进代码 |
| 吞错 | catch 后返回「成功」或默认业务态，掩盖未实现 |

## D. 验收证据与 Not verified

- 作者自述不算通过；优先失败过再转绿的测试，或可复述的请求/响应
- 有测试但看起来永远为真：沿用 integration-reviewer 的条件翻转探针规则
- 域审计：静态调用链只支撑「已接上」的**初步**事实；无测试/契约测试/手工路径时相关正确性标 **Not verified**
- UI 行为无运行证据时写明限制，不假装已点过浏览器

### Not verified 与通过 / 完成的关系

| 情形 | 做法 |
|------|------|
| **核心**验收项（或核心预期）为 Not verified | **不得**判定「需求已完成」；`/dev` `/fix` `/hunt` **不得** `status: done`；变更核验**不得**因「无代码异味 / 无 HIGH」就建议合并通过需求侧；须有证据或用户确认降级/砍范围 |
| 核心项未验证却宣称通过或 `done` | 记问题；变更侧默认 **HIGH**（阻塞「需求完成」结论，不是风格挑剔） |
| **非核心**事项 Not verified（文案微调、非任务范围边界、可选文档） | 标 Not verified 或 MEDIUM/LOW；**禁止**机械升级为 HIGH |
| 三维摘要有 Not verified | 摘要必须点名哪些核心项未验证；「建议合并」须区分：代码质量可过 vs 需求侧未闭合 / 不可 `done` |

核心 vs 非核心：以派工验收项 / Issue UoW 勾选项为准；未标注时，影响主路径、权限、数据写入、契约兼容的视为核心。

## 明确不做

- 不把可读性、行数、命名偏好、抽不抽函数写成问题
- 不安装或初始化 OpenSpec / Spec Kit / 上游 SDD 全流程
- 不另起 `/spec-*` 平行入口；方法只挂在 `/review` 与 `/audit`（开发前 A 段挂 `/dev` / planner）
- 不借审计扩大重构或补功能

## 输出约定

### 变更核验（并入 integration-reviewer）

```markdown
## 需求核验
| 维 | 状态 | 说明 |
|----|------|------|
| Completeness | … | … |
| Correctness | … | … |
| Coherence | … | … |

### 核心项映射
| 预期（验收项/Issue） | 实现位置 | 证据 | 结论 |
|----------------------|----------|------|------|
| … | path / 符号 | 测试名或请求或 Not verified | 通过 / 问题 / Not verified |

需求依据：<验收项 / Issue / 无则 Not verified>
过度实现：<无 / 列表>
虚假或占位：<无 / 列表>
需求侧是否闭合：<是 / 否（列出未验证核心项）>
```

核心项映射保持轻量：只列核心验收项（通常 ≤10 行），不要整文件逐行对照。

问题行仍用 BLOCKER / HIGH / MEDIUM / LOW。

### 域审计（并入 area-reviewer 功能完善审查）

1. 本段范围；预期需求来源 vs Current Reality 来源（分开写）  
2. 需求质量问题（若有）  
3. 三维摘要表  
4. 核心项映射表（预期→实现→证据→结论；无 Issue 时「预期」列写现状声称并标注）  
5. 四类能力清单（含虚假实现标注）  
6. 过度实现与文档漂移  
7. UNKNOWN / Not verified（区分核心 / 非核心）

## 与上游 Skill 的取舍（备忘）

| 来源 | 采纳 | 不采纳 |
|------|------|--------|
| addyosmani `code-review-and-quality` | 先测后码、核验作者验证故事、正确性/边界 | 五轴全文、可读性/行数门禁；代码质量仍由 `integration-reviewer` 四层承担 |
| addyosmani `spec-driven-development` | 假设外显、成功标准可证伪、Out of Scope、反过度实现 | SPECIFY→PLAN→TASKS 与 `spec/` 产物 |
| OpenSpec `openspec-verify-change` | Completeness / Correctness / Coherence | CLI、`openspec/`、归档流程 |
| Spec Kit `analyze` | 歧义/重复/覆盖缺口/冲突检测 | 固定三联 artifact 与 constitution 文件 |

加载纪律：进入审查/审计/开发前需求阶段只 Read 本 Skill（外加按表触达的 security / api）；**禁止**再安装或并行加载 `code-review-and-quality` / `spec-driven-development`。
