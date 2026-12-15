# AUTH_CONTRACT

```yaml
artifact_type: CONTRACT
status: CURRENT
last_verified: 2026-12-15
```

## 入口

经 **gateway :8080**：

| Audience | 路径前缀 | Cookie path（refresh） |
|----------|----------|------------------------|
| ADMIN | `/api/auth/admin/**` | `/api/auth/admin` |
| AGENT（JWT aud；配置键 `security.jwt.agent-audience`） | `/api/auth/agent/**` | `/api/auth/agent`（以实现为准；cookie 名仍可含历史 `SITE` 字样） |

直连 auth:8083 仅限运维/烟测；产品流量走 gateway。

## JWT

- 算法：**RS256**；Auth 持有私钥；业务服务 **JWKS** 验签  
- Admin / Agent **audience / subject_type 隔离**；跨 audience → 401  
- Access：Bearer；Refresh：HttpOnly Cookie + 旋转/重放吊销  

## Admin 关键 endpoints

- `POST /api/auth/admin/login`  
- `POST /api/auth/admin/refresh`  
- `POST /api/auth/admin/logout`  
- `POST /api/auth/admin/register`（受 open-registration 门控；默认关闭）  

## Agent 登录 endpoints（BACKEND_COMPLETE；原 Site Auth）

- `POST /api/auth/agent/login`  
- `POST /api/auth/agent/refresh`  
- `POST /api/auth/agent/logout`  
- `GET /api/agent/auth/me`（`AgentAuthMeController`，在 agent-app）

**Agent 用户端是 `apps/agent-portal`**，这些接口已由它对接；`apps/site-web` 已于 2026-10-28 移除。

## 限流与 Client IP

`ClientIpUtils` 取 `X-Forwarded-For` **最后**一段。gateway 的 `ClientIpGatewayFilter` 把该头改写成 TCP 对端（`trusted-proxies` 为 `(?!)`，见 [`../operations/SECURITY.md`](../operations/SECURITY.md)）。  
绕过 gateway 直连 auth 时，末段仍可由客户端控制；生产 auth 不对外暴露。

## `/api/admin/auth/me`

Admin Resource Server：返回用户、roles、permissions、menus（只读菜单树）。
