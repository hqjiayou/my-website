import type { PermissionDto, RoleBindingDto } from '@/types/rbac'
import { PERMISSION_CODES, SUPER_ADMIN_ROLE_CODE } from '@/types/rbac'

import { ROUTE_PERMISSIONS } from './constants'

/**
 * 是否具备某 ACTION。可选 roles：含 super_admin 时与后端 AdminPermissionChecker 一致短路为真。
 * 未传 roles 时仅查 permissions 列表（测试与无角色上下文）。
 */
export function hasPermission(permissions: string[], code: string, roles?: readonly string[]) {
  if (roles?.some(isSuperAdminRole)) return true
  return permissions.includes(code)
}

export function hasAllPermissions(
  permissions: string[],
  codes: readonly string[],
  roles?: readonly string[],
) {
  if (roles?.some(isSuperAdminRole)) return true
  return codes.every((code) => hasPermission(permissions, code))
}

export function groupPermissionsByResourceType(permissions: PermissionDto[]) {
  const menu: PermissionDto[] = []
  const action: PermissionDto[] = []
  const other: PermissionDto[] = []

  for (const item of permissions) {
    if (item.resourceType === 'MENU') {
      menu.push(item)
    } else if (item.resourceType === 'ACTION') {
      action.push(item)
    } else {
      other.push(item)
    }
  }

  return { menu, action, other }
}

export function isSuperAdminRole(roleCode: string) {
  return roleCode === SUPER_ADMIN_ROLE_CODE
}

/** 从 /admin/auth/me 的 userCode（如 ADMIN_000100）解析数字 id，用于「自己」判断。 */
export function parseAdminUserId(userCode: string | null | undefined): number | null {
  if (!userCode) return null
  const match = /^ADMIN_(\d+)$/i.exec(userCode.trim())
  if (!match) return null
  const id = Number(match[1])
  return Number.isFinite(id) ? id : null
}

/** 持有 super_admin（或 binding.protectedRole）的用户不可停用 / 删除 / 改角色。 */
export function isProtectedUser(roles: RoleBindingDto[] | undefined | null) {
  if (!roles?.length) return false
  return roles.some((role) => role.protectedRole || isSuperAdminRole(role.roleCode))
}

function asPermissionList(value: string | readonly string[]): string[] {
  return typeof value === 'string' ? [value] : [...value]
}

/**
 * 解析 pathname 所需 ACTION（全部满足才放行）。
 * 返回 undefined 表示仅校验登录态（含有意占位页）。
 * Agent 工作区 AI 子页：agent:list + 与后端 Controller 一致的域 ACTION，避免「仅菜单隐藏」时直链进页。
 */
export function resolveRoutePermissions(pathname: string): string[] | undefined {
  const exact = ROUTE_PERMISSIONS[pathname]
  if (exact) {
    return asPermissionList(exact)
  }

  // 用户/角色的新建、编辑、分配已改在列表弹层里完成，旧地址只跳回列表，这里不再单独要权限。

  // 站点媒体：list；须先于通用 workspace detail 匹配
  if (/^\/agent\/\d+\/files(?:\/|$)/.test(pathname)) {
    return [PERMISSION_CODES.agentDetail, PERMISSION_CODES.mediaList]
  }

  // 站点内容：list；须先于通用 workspace detail 匹配
  if (/^\/agent\/\d+\/contents(?:\/|$)/.test(pathname)) {
    return [PERMISSION_CODES.agentDetail, PERMISSION_CODES.contentList]
  }

  // Agent 配置 · 模型链 → AdminAgentChainController（admin:ai-model:read）
  if (/^\/agent\/\d+\/agent\/config\/models(?:\/|$)/.test(pathname)) {
    return [PERMISSION_CODES.agentDetail, PERMISSION_CODES.aiModelRead]
  }

  // Agent Prompt（含旧 /agent/prompt）→ AdminAgentPromptController（admin:ai-prompt:read）
  if (/^\/agent\/\d+\/agent\/(?:config\/)?prompt(?:\/|$)/.test(pathname)) {
    return [PERMISSION_CODES.agentDetail, PERMISSION_CODES.aiPromptRead]
  }

  // Agent 知识（含旧 /agent/knowledge）→ AdminAiKnowledgeController（admin:ai-kb:list）
  if (/^\/agent\/\d+\/agent\/(?:config\/)?knowledge(?:\/|$)/.test(pathname)) {
    return [PERMISSION_CODES.agentDetail, PERMISSION_CODES.aiKbList]
  }

  // Agent Tools / 旧 runtime → Preview MCP/runtime（admin:ai-prompt:read）
  if (/^\/agent\/\d+\/agent\/(?:config\/tools|runtime)(?:\/|$)/.test(pathname)) {
    return [PERMISSION_CODES.agentDetail, PERMISSION_CODES.aiPromptRead]
  }

  // Agent 调试 / 旧 preview → AdminAiPreviewController（admin:ai-prompt:read）
  if (/^\/agent\/\d+\/agent\/(?:debug|preview)(?:\/|$)/.test(pathname)) {
    return [PERMISSION_CODES.agentDetail, PERMISSION_CODES.aiPromptRead]
  }

  // Agent 运行记录 / 旧 conversations → AdminAiConversationController（admin:ai-conversation:list）
  if (/^\/agent\/\d+\/agent\/(?:runs|conversations)(?:\/|$)/.test(pathname)) {
    return [PERMISSION_CODES.agentDetail, PERMISSION_CODES.aiConversationList]
  }

  // 站点 Workspace（概览 / 设置 / 主题等）需 detail；create 已在 ROUTE_PERMISSIONS 精确登记
  if (/^\/agent\/\d+(\/.*)?$/.test(pathname)) {
    return [PERMISSION_CODES.agentDetail]
  }

  return undefined
}

/** @deprecated 使用 resolveRoutePermissions；保留单码兼容导出。 */
export function resolveRoutePermission(pathname: string): string | undefined {
  const codes = resolveRoutePermissions(pathname)
  return codes?.[0]
}
