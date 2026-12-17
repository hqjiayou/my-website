import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  BookOpen,
  Bot,
  FileText,
  Layers3,
  Server,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react'

import { ROUTES } from '../config/routePaths'

import { pathMatchesLeaf } from './navPath'

export interface NavLeaf {
  labelKey: string
  path: string
  icon: LucideIcon
}

export interface NavGroup {
  id: string
  labelKey: string
  children: NavLeaf[]
}

export interface NavSection {
  id: string
  titleKey?: string
  entries: Array<NavLeaf | NavGroup>
}

export function isNavGroup(entry: NavLeaf | NavGroup): entry is NavGroup {
  return 'children' in entry
}

/**
 * 静态导航配置：仅用于顶栏标题解析；侧栏以 auth/me.menus 为准。
 * 分组对齐 Agent Console IA（智能体／平台／观测）。
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'agents',
    entries: [{ labelKey: 'items.sites', path: ROUTES.apps.sites, icon: Layers3 }],
  },
  {
    id: 'platform',
    titleKey: 'groups.platform',
    entries: [
      { labelKey: 'items.aiSettings', path: ROUTES.ai.modelEntries, icon: Bot },
      { labelKey: 'items.aiKnowledgeBases', path: ROUTES.ai.knowledgeBases, icon: BookOpen },
      { labelKey: 'items.aiPromptTemplates', path: ROUTES.ai.promptTemplates, icon: FileText },
      { labelKey: 'items.aiMcpServers', path: ROUTES.ai.mcpServers, icon: Server },
      { labelKey: 'items.aiSkills', path: ROUTES.ai.skills, icon: SlidersHorizontal },
      { labelKey: 'items.aiPlatformSettings', path: ROUTES.ai.settings, icon: Settings2 },
    ],
  },
  {
    id: 'observe',
    titleKey: 'groups.observe',
    entries: [
      { labelKey: 'items.aiUsage', path: ROUTES.ai.usage, icon: BarChart3 },
      { labelKey: 'items.aiHarnessLab', path: ROUTES.ai.harnessLab, icon: FileText },
    ],
  },
]

/**
 * 根据 pathname 解析顶栏 i18n 标题 key（站点工作区等动态路径单独处理）。
 * Agent 工作区内顶栏只保留「智能体」位置上下文；Agent 名 / Tabs / 配置子导航在主体区展示，
 * 避免「页面标题 + Agent 标题 + 配置标题」三层堆叠。
 */
export function resolveNavTitleKey(pathname: string): string | undefined {
  if (pathname === ROUTES.apps.agentCreate || pathname.startsWith(`${ROUTES.apps.agentCreate}/`)) {
    return 'items.agentCreate'
  }
  if (/^\/agent\/(?!api(?:\/|$)|create(?:\/|$))[^/]+(?:\/|$)/.test(pathname)) {
    return 'items.sites'
  }
  // 对话记录不在侧栏（从 Agent / 观测入口进入），没有菜单可派生标题；不写这条会落到兜底「工作台」，与页头「对话记录」不一致。
  if (pathname === ROUTES.ai.conversations || pathname.startsWith(`${ROUTES.ai.conversations}/`)) {
    return 'items.aiConversations'
  }

  let best: { labelKey: string; pathLength: number } | undefined
  for (const section of NAV_SECTIONS) {
    for (const entry of section.entries) {
      const leaves = isNavGroup(entry) ? entry.children : [entry]
      for (const leaf of leaves) {
        if (!pathMatchesLeaf(pathname, leaf.path)) continue
        if (!best || leaf.path.length > best.pathLength) {
          best = { labelKey: leaf.labelKey, pathLength: leaf.path.length }
        }
      }
    }
  }
  return best?.labelKey
}
