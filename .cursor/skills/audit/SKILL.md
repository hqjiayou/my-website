---
name: audit
description: 盘点一个模块或功能链的完善程度：按能力标成已接上、占位、未做、既定不做，只出清单不改代码；用户点名的条目交给 /dev。Use when the user types /audit or asks whether an area's features are complete, wired up, or still placeholders.
disable-model-invocation: true
---

# /audit 功能完善盘点

输入：一段范围（模块或功能链；也可按域分段扫整仓）。没给范围只问这一句。一次做完本段，不续跑，不改代码。本入口承担**需求功能审计**（不局限于 git diff）；变更能否合并仍用 `/review`。

## 步骤

1. 主会话先 **Read** `.agents/skills/requirements-functional-audit/SKILL.md`。按 `.cursor/agents/area-reviewer.md` 的「功能完善审查」执行（若派 `area-reviewer`，派工说明写明同一 Skill 路径）：先写本段范围；预期来源与 Current Reality 分开；做需求质量扫描与三维核验；**必须**输出核心项映射；再按能力逐条标记（含虚假实现与过度实现）。
2. 范围大时先派 `codebase-explorer` 收集调用链与 mock / real 现状，分类与需求核验结论由本流程给出。
3. 输出（缺「核心项映射」视为未完成审计）：
   - 范围；预期/现状声称来源 vs Current Reality 来源
   - 需求质量问题（若有）
   - Completeness / Correctness / Coherence 三维摘要
   - **核心项映射**：预期或现状声明 → 实现位置 → 验证证据 → 结论
   - 四类清单 → 过度实现与漂移 → UNKNOWN / Not verified（区分核心/非核心）
4. 「未做」「占位」有条目时，用 AskQuestion（多选）问用户要做哪几条。

## 用户点名了条目

把选中条目作为需求，按 `.cursor/skills/dev/SKILL.md` 开一次 `/dev`。验收项仍要用户确认后才实现。

用户一条都不选，就停在清单。

## 不做

- 不改代码，不写实施步骤，不把规划写成已完成
- 不顺手修发现的缺陷；记进清单末尾，建议用 `/fix` 或 `/hunt`
