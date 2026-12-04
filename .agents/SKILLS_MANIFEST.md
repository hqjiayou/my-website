# 项目级 Capability Skills 清单

权威副本：`.agents/skills/<name>/`。工作流入口仍在 [`.cursor/skills/`](../.cursor/skills/)（`/dev` 等），互不替代。

层级：`AGENTS.md` → Cursor Rules → **本清单 Skills** → MCP/CLI → Subagents → Harness/ORCA。Skills 只补充能力。

**阶段触发（强制）**：以根目录 `AGENTS.md`「阶段 → Skill（强制加载）」为唯一正源；工作流 `/dev` `/fix` `/review` `/hunt` `/pair` 与 `integration-reviewer` 已挂接；Cursor 另由模块 Rules（按 globs 自动附加）点名语言 / 前端 Skill。加载方式为 Read `.agents/skills/<name>/SKILL.md`，不依赖模型自行挑选。

## 安装约定

| 项 | 约定 |
|---|---|
| 权威副本 | `.agents/skills/<name>/`（Cursor Agents Window + Codex 直接读） |
| Claude Code | `.claude/skills/<name>` → junction（**不进 git**；克隆后 `npx skills install`） |
| 工作流 | `.cursor/skills/{dev,fix,hunt,review,audit,pair}/` 不动 |
| Impeccable 子代理 | `.cursor/agents/impeccable-*.md`（Cursor）；`.claude/agents/` 同名（Claude） |
| 锁文件 | 根目录 `skills-lock.json` |
| Hooks | 未改 `.cursor/hooks.json`；Impeccable 以 `--no-hooks` 安装 |

## 已安装（收尾后，2026-12-04）

| Skill | 上游 | Commit | 触发 | 本仓用法 |
|---|---|---|---|---|
| `ui-ux-pro-max` | nextlevelbuilder/ui-ux-pro-max-skill | `b37ebc7a…` | 新产品 / 新视觉方向 | 新产品定方向；已有页优先 `docs/admin-web/DESIGN_SYSTEM.md` |
| `impeccable` | pbakaus/impeccable | `63469aab…`（skill 4.13.1 / engine pin `0.1.35`） | `/impeccable …` 视觉审查 | 见下方风险裁定；**不**跑 `init` |
| `vercel-react-best-practices` | vercel-labs/agent-skills | `5a37a632…` | React 性能 / 包体 | admin-web、agent-portal |
| `api-and-interface-design` | addyosmani/agent-skills | `57d90c8b…` | API / 模块边界 | 服从 `docs/contracts/` |
| `security-and-hardening` | addyosmani/agent-skills | `57d90c8b…` | 鉴权、输入、依赖审计 | 与 hooks / security-review 互补 |
| `python-patterns` | affaan-m/ECC | `4adeee67…` | Python 惯用法 | 仅 `agent-services` |
| `springboot-patterns` | affaan-m/ECC | `4adeee67…` | Spring Boot 模式 | 仅 `website-services`；落点以 Rules 为准 |
| `go` | spf13/go-skills | `383c2f89…` | 惯用 Go | 仅 `proxy-services` |
| `systematic-debugging` | obra/superpowers | `22f0b463…` | 根因调试 | 与 `/fix` 互补 |

## 已移除 / 未安装

| 项 | 处理 |
|---|---|
| `agent-browser` | **已移除**。本机 Device Guard 拦截原生 CLI；不绕过。Cursor IDE Browser MCP 覆盖导航 / snapshot / 点击 / 填表 / 截图 |
| `context-engineering`、全量 ECC / Superpowers / addyosmani | 未装（避免第二套流程） |
| Impeccable design hooks | 未装（`--no-hooks`） |
| `.cursor/skills/impeccable` 第二份副本 | **已删除**；仅保留 `.agents/skills/impeccable` |

## Impeccable 风险裁定（Critical）

### 审计证据（skills.sh，2026-12-03）

| 源 | 级别 | 内容 | 裁定 |
|---|---|---|---|
| Snyk E004 | CRITICAL | Skill 指令含向 Impeccable 托管存储保存 critique/audit 报告、引导 `impeccable login` 的默认路径；审计文案自述更接近 medium，非恶意植入 | **真实运营/隐私面**，不是引擎后门。项目已设 `reports.commit: false`、`telemetry: false`、`hook.enabled: false` |
| Snyk W011 | MEDIUM | 浏览器截图 / DOM 检测会接触用户指定页面内容 | 设计工具预期能力；仅在用户指向的页面上触发 |
| Snyk W013 | MEDIUM | 指令可改 hooks / 项目 agent 环境 | 本仓未装 hooks；配置锁定 `hook.enabled: false` |
| Socket | WARN | `scripts/modern-screenshot.umd.js` 能力面广（远程资源 / Worker）；**无**凭据窃取、后门、对攻击者可控代码的直接 eval 证据（置信度 62%） | **误报倾向 / 能力面告警**，非已确认恶意 |

### 引擎二进制

- 来源：GitHub Release `engine-v<version>`（`pbakaus/impeccable`），经 `engine-checksums.txt` SHA-256 校验后落盘。
- 本机 `0.1.35` / 曾验证的 `0.1.36`：哈希均与 skill 内 manifest **一致**；`0.1.36` Authenticode **Valid**（CN=Renaissance Geek, Inc.，Microsoft ID Verified CS EOC CA）。
- **结论**：Critical 标签主要贴在「指令层云端保存 / 提示注入分类」，**不能**等同于「引擎被植入恶意代码」。在哈希与签名核验通过、且项目关闭 telemetry / reports.commit / hooks 后，**允许保留 skill**；引擎仅在用户明确要求视觉检测/截图类命令时由 launcher 调用。

### 双版本

- 曾并存：`.agents`（4.13.1 / engine 0.1.35）与 `.cursor`（4.13.2 / 0.1.36）。
- **现统一**：只保留 `.agents/skills/impeccable`，与 `skills-lock.json` 一致；删除 `.cursor/skills/impeccable`。
- 更新：`npx skills update impeccable -p`（锁文件路径）；勿再对 Cursor 单独 `impeccable install` 以免双副本。更新后核对 `.cursor/agents/impeccable-asset-producer.md` 的脚本路径仍指向 `.agents/skills/impeccable/`（上游默认写 `.cursor/skills/impeccable/`，本仓无此副本）。

### Init

- **不需要** `/impeccable init`。admin-web 已有 `docs/admin-web/DESIGN_SYSTEM.md` + `admin-web-design.mdc` 为视觉 SoT；再生成 PRODUCT.md/DESIGN.md 会平行建规范。视觉任务读现有设计系统即可。

## 发现路径（可调用性依据）

| 工具 | 读哪里 | 本仓状态 |
|---|---|---|
| Cursor Agents Window | `.agents/skills/` + `.cursor/skills/`（[文档](https://cursor.com/docs/context/skills)） | 能力 skill 仅在 `.agents/skills/`；工作流在 `.cursor/skills/` |
| Codex | `.agents/skills/` 为主 | 同一权威副本 |
| Claude Code | `.claude/skills/` | junction → `.agents/skills/`；gitignore，靠 `npx skills install` |

验证不只看「文件可读」：每个 skill 的 `name` 与目录名一致、`description` 非空，且落在上表目录。新会话 / Reload Window 后应出现在 Skills 列表；本收尾不伪造 UI 菜单截图。

## 复现

```bash
npx skills install          # 按 skills-lock.json 恢复；重建 Claude junctions
npx skills list --json      # 应见上表 9 个（无 agent-browser）
```

项目配置：`.impeccable/config.json`（telemetry / reports.commit / hook 关闭）进库。

## 更新 / 回滚

```bash
npx skills update -p
# 回滚：还原 skills-lock.json + .agents/skills 后 npx skills install
```

## 模板提取：通用 vs 本仓

| 通用（可迁到个人模板） | 本仓专属（勿当模板默认） |
|------------------------|--------------------------|
| 本目录 skills + `skills-lock.json` | `AGENTS.md` 模块表、CURRENT_STATE、契约、ADR |
| 「阶段 → Skill」定式（表结构） | 表内路径列（website-services / agent-portal 等） |
| Claude junction + `CLAUDE.md` → `@AGENTS.md` | `.cursor/rules/*` 正文、设计系统、Harness² |
| 工作流闸门形态（`/dev` `/fix` `/review`） | Issue/ORCA 编排、本仓 agents 名单 |
