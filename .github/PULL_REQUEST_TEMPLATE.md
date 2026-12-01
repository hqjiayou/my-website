## 关联 Issue

Closes #

## 改动范围

- [ ] admin-web
- [ ] agent-portal
- [ ] website-services
- [ ] agent-services
- [ ] 文档 / 契约 / 环境变量

## 验证

## 前端门禁与回滚（触及 `apps/admin-web` / `apps/agent-portal` 时勾选）

- [ ] 对应应用 CI 绿：`admin-web-ci` 和／或 `agent-portal-ci`（见 `docs/testing/FRONTEND_TEST_MATRIX.md`）
- [ ] 依赖升级已按**单应用**验证（不要求两端版本对齐；策略见 `docs/operations/DEPLOYMENT.md`「前端依赖与升级」）
- [ ] 回滚路径清楚：还原该应用 `package.json` + 对应 `pnpm-lock.yaml`，或 revert 本 PR；无需动另一前端应用
- [ ] 未为「对齐版本」顺手升级无关应用；未引入根 workspace／统一锁文件

## 契约与环境变量

- [ ] 无变化
- [ ] 已同步 `docs/contracts/` 或 `docs/operations/ENVIRONMENT_VARIABLES.md`

## 分支

- [ ] 日常改动：目标分支是 `dev`
- [ ] 发版：`dev` → `main`

## 提交规范

- [ ] 每笔提交标题为 Conventional Commits（`feat/fix/docs/chore/ci/test/refactor/style(scope): …`），无空洞訊息（如 `no message`、`wip`、`update`）
- [ ] 单笔提交单一关切；混杂改动已拆笔
- [ ] 本次发现的範圍外問題已另開 Issue 並在上方回鏈，未混進本次 diff
