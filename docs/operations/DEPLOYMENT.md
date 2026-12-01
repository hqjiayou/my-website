# DEPLOYMENT

```yaml
artifact_type: RUNBOOK
status: CURRENT
last_verified: 2026-12-01
```

当前仓库以本地/开发运行为主。部署时注意：

1. 仅暴露 **gateway**；auth（:8083）/ admin / agent-app 只在内网，不得把 auth 端口直接映射到公网。  
2. **agent-services 不经 gateway 暴露**；Java `admin` 与 `agent-app` 内网访问。  
3. Flyway 向前迁移；不改已执行脚本。  
4. Auth 私钥与 JWKS 发布流程。  
5. 生产 gateway 的 `trusted-proxies` 保持 `(?!)`（dev 与 prod 相同）。不要设置 `SPRING_CLOUD_GATEWAY_SERVER_WEBFLUX_TRUSTED_PROXIES`：匹配到对端时，转发头第一段会覆盖 TCP 地址，限流可被伪造绕过。前面有负载均衡时，限流键是该 LB 的对端地址。口径见 [`SECURITY.md`](./SECURITY.md) 的 Client IP / XFF 节。  
6. 关闭开放注册（除非显式 bootstrap）。  

## agent-services（Python AI Runtime）

| 项 | 定型值 |
|----|--------|
| 镜像 | `services/agent-services/Dockerfile`（Python 3.13-slim + uv） |
| 端口 | `3001`（`PORT`） |
| 网络 | 内网；`admin` 与 `agent-app` 经 `HttpAgentClient` 调用 |
| Liveness | `GET /health`（无鉴权） |
| Readiness | `GET /internal/v1/health` + `X-Internal-Service-Token`；`providerStatus=LIVE` 方可接 chat |
| 必需密钥 | `AGENT_INTERNAL_SERVICE_TOKEN`（与 Java `AGENT_INTERNAL_SERVICE_TOKEN` 一致） |
| Provider | `AI_MODEL` + 各 Provider 凭证；缺失 → BLOCKED（503），**不**阻止进程启动 |
| RAG | `RETRIEVAL_DATABASE_URL` + `AI_EMBEDDING_MODEL`；缺失则检索 BLOCKED，纯问答仍可用 |
| Tools | `BUSINESS_API_BASE_URL` 指向 agent-app **internal**（不经 gateway）；缺失则不注册业务工具 |
| Skills / Todo | `AGENT_DEFAULT_SKILLS` / `AGENT_ENABLE_TODO_TOOLS`；todo 状态经 chat 响应 `todos` 回传 |
| MCP | `MCP_SERVERS_JSON`；内网 URL；`async with agent` 管理连接 |
| 观测 | `OTEL_EXPORTER_OTLP_ENDPOINT` 设置后启用 OTLP HTTP trace |

### 最小运行示例

```bash
docker build -t agent-services:prod services/agent-services
docker run -d --name agent-services \
  -p 3001:3001 \
  -e AGENT_INTERNAL_SERVICE_TOKEN="$(openssl rand -hex 32)" \
  -e AI_MODEL=openai:gpt-4o-mini \
  -e AI_PROVIDER_API_KEY=sk-... \
  -e BUSINESS_API_BASE_URL=http://agent-service:8082 \
  agent-services:prod
```

`BUSINESS_API_BASE_URL` 必须指向 agent-app 内网地址（`/internal/**`），不要走 gateway。根 compose 里的现行值是 `http://agent-service:8082`。

检索库若启用：另设 `RETRIEVAL_DATABASE_URL`（专用用户，仅 `agent_retrieval` schema）。

Java `admin` 与 `agent-app` 配置：`AGENT_BASE_URL=http://<agent-host>:3001`，`AGENT_INTERNAL_SERVICE_TOKEN` 与上相同。

## 分支与 CI

日常集成分支是 `dev`，发版把 `dev` 合并到 `main`。不要把日常提交直接推到 `main`。GitHub 默认分支应为 `dev`。

约定是经 Pull Request 合入 `dev`，发版再合入 `main`，并看对应检查。私有仓库在当前 GitHub 方案下不能开启分支保护（需要 Pro，或把仓库改为 public），所以这项约定现在还不能在服务器上强制。

Actions 有两种触发（2026-10-28 起，PR #113）。指向 `dev` / `main` 的 Pull Request 按整个 PR 的改动匹配路径；`push` **只限 `dev` / `main` 分支**（功能分支 push 不再触发，避免与 PR 重复跑）。同一条分支上新的一次运行会取消该事件里尚未结束的上一次。Actions 页也可以手动跑这些工作流（`workflow_dispatch`）。

| 工作流 | 路径 | 检查 |
|--------|------|------|
| `.github/workflows/backend-ci.yml` | `services/website-services/**` | Java 快速测试 + PostgreSQL 契约测试 |
| `.github/workflows/agent-services-ci.yml` | `services/agent-services/**` 或 `services/website-services/agent/**` | pytest，然后 Java 契约 IT 与 docker build 并行 |
| `.github/workflows/admin-web-ci.yml` | `apps/admin-web/**` | `pnpm lint`、导入检查、`pnpm build`、boundary/table/SSE/query-session/route-permissions、mock E2E |
| `.github/workflows/agent-portal-ci.yml` | `apps/agent-portal/**` | `pnpm lint`、`pnpm test`（vitest）、`pnpm build`；**无** Playwright |
| `.github/workflows/browser-e2e-ci.yml` | `apps/admin-web/**`（E2E 相关路径）等 | Playwright **real-stack** E2E（与 `admin-web-ci` 的 mock 冒烟分工，不重复跑 mock） |

前端门禁命令细则见 [`../testing/FRONTEND_TEST_MATRIX.md`](../testing/FRONTEND_TEST_MATRIX.md)。

## 前端依赖与升级

`apps/admin-web` 与 `apps/agent-portal` **各自**有 `package.json` + `pnpm-lock.yaml`；**不**做根 workspace、**不**强制两端依赖版本一致。Dependabot 按应用目录周更（`.github/dependabot.yml`：`/apps/admin-web`、`/apps/agent-portal`）。

### 当前主要版本差异（记录用，非对齐任务）

| 包 | admin-web | agent-portal |
|----|-----------|--------------|
| `react` / `react-dom` | `^19.2.5` | `^19.2.5` |
| `typescript` | `~6.0.2` | `~6.0.2` |
| `react-router-dom` | `^7.18.5` | `^7.15.0` |
| `vite` | `^8.3.5` | `^8.0.10` |
| `axios` | `^1.20.0` | `^1.16.0` |
| `zustand` | `^5.0.16` | `^5.0.13` |

以各应用 `package.json` 为准；上表随升级漂移时在依赖 PR 里顺手改即可。

### 按应用独立升级

1. **一次只升一个应用**（或 Dependabot 单目录 PR）；不要为「对齐」顺手改另一端。
2. **验证**：在该应用目录 `pnpm install`（锁文件一并提交）后跑其 CI 等价命令——admin：`pnpm lint` + 既有 `test:*` 脚本 + `pnpm build`（及触及 UI 时的 mock E2E）；portal：`pnpm lint` + `pnpm test` + `pnpm build`。
3. **major / 破坏性**：单独 PR；changelog 与失败用例写在 PR 描述；需要时可先只升一端观察。
4. **避免重复耗时检查**：功能分支 push 不跑 Actions（只对 `dev`/`main` 的 PR/`push`）；同一 concurrency group 取消进行中的旧跑；portal **不**接 Playwright；admin mock E2E 在 `admin-web-ci`，real-stack 只在 `browser-e2e-ci`。

### 回滚

- 前端回滚单元是**单应用**：还原该应用的 `package.json` + `pnpm-lock.yaml`（或 `git revert` 该依赖 PR），再跑上节验证命令。
- 不要求、也不应牵动另一前端应用或 Java/Python 锁文件。
- 发版若已合入 `main`，按「分支与 CI」从 `dev` 再开修复／revert PR，勿直接改生产镜像标签以外的旁路。
