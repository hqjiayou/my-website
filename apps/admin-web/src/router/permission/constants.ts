import { PERMISSION_CODES } from '@/types/rbac'

import { ROUTES } from '../config/routePaths'

/**
 * 路由路径 → 所需 ACTION 权限码（单码或 allOf 多码）；未列出的路径仅校验登录态。
 *
 * 分析、参数、系统设置、开发者等占位页没有对应 ACTION code，故意不在此登记
 * （见 LOGIN_ONLY_PLACEHOLDER_ROUTES）。菜单可见性仍由 /admin/auth/me 的 menus
 * 决定，与这里的进页鉴权分开——菜单隐藏 ≠ 授权。
 */
export const ROUTE_PERMISSIONS: Record<string, string | readonly string[]> = {
  // /dashboard 仅做绝对重定向到 /agent，进页不另卡 dashboard:view
  [ROUTES.system.users]: PERMISSION_CODES.userList,
  [ROUTES.system.roles]: PERMISSION_CODES.roleList,
  [ROUTES.system.menus]: PERMISSION_CODES.menuList,
  [ROUTES.apps.sites]: PERMISSION_CODES.agentList,
  [ROUTES.apps.agentCreate]: PERMISSION_CODES.agentCreate,
  [ROUTES.operation.files]: PERMISSION_CODES.mediaList,
  [ROUTES.ai.settings]: PERMISSION_CODES.aiModelRead,
  [ROUTES.ai.usage]: PERMISSION_CODES.aiModelRead,
  [ROUTES.ai.prompts]: PERMISSION_CODES.aiPromptRead,
  [ROUTES.ai.knowledgeBases]: PERMISSION_CODES.aiKbList,
  [ROUTES.ai.conversations]: PERMISSION_CODES.aiConversationList,
  [ROUTES.ai.modelEntries]: PERMISSION_CODES.aiModelRead,
  [ROUTES.ai.promptTemplates]: PERMISSION_CODES.aiPromptRead,
  [ROUTES.ai.mcpServers]: PERMISSION_CODES.aiModelRead,
  [ROUTES.ai.skills]: PERMISSION_CODES.aiModelRead,
  [ROUTES.ai.harnessLab]: PERMISSION_CODES.aiModelRead,
}

/** V6 D2：占位页已下架，无仅登录占位路由。 */
export const LOGIN_ONLY_PLACEHOLDER_ROUTES = [] as const
