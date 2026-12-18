import { Navigate, Route } from 'react-router-dom'

import { ForbiddenPage } from '@/pages/forbidden/forbiddenPage'

import { ROUTES } from '../config/routePaths'

import { LandingRedirect } from './landingRedirect'
import { lazyNamed } from './lazyNamed'

// ForbiddenPage 由 PermissionGuard 同步引用，路由侧保持 eager，避免重复拆包。
const UserListPage = lazyNamed(() => import('@/pages/users/userListPage'), 'UserListPage')

const RoleListPage = lazyNamed(() => import('@/pages/roles/roleListPage'), 'RoleListPage')

const MenuTreePage = lazyNamed(() => import('@/pages/menus/menuTreePage'), 'MenuTreePage')

const AgentsPage = lazyNamed(() => import('@/pages/agents/agentsPage'), 'AgentsPage')
const InboxPage = lazyNamed(() => import('@/pages/inbox/inboxPage'), 'InboxPage')
const AgentCreatePage = lazyNamed(() => import('@/pages/agents/agentCreatePage'), 'AgentCreatePage')
const AgentWorkspaceLayout = lazyNamed(
  () => import('@/pages/agents/agentWorkspaceLayout'),
  'AgentWorkspaceLayout',
)
const RedirectToAgent = lazyNamed(
  () => import('@/pages/agents/agentRedirect'),
  'RedirectToAgent',
)
const RedirectToAgentPlayground = lazyNamed(
  () => import('@/pages/agents/agentRedirect'),
  'RedirectToAgentPlayground',
)
const RedirectToAgentSettings = lazyNamed(
  () => import('@/pages/agents/agentRedirect'),
  'RedirectToAgentSettings',
)
const RedirectToAgentConfigPrompt = lazyNamed(
  () => import('@/pages/agents/agentRedirect'),
  'RedirectToAgentConfigPrompt',
)
const RedirectToAgentConfigKnowledge = lazyNamed(
  () => import('@/pages/agents/agentRedirect'),
  'RedirectToAgentConfigKnowledge',
)
const RedirectToAgentConfigTools = lazyNamed(
  () => import('@/pages/agents/agentRedirect'),
  'RedirectToAgentConfigTools',
)
const RedirectToAgentRuns = lazyNamed(
  () => import('@/pages/agents/agentRedirect'),
  'RedirectToAgentRuns',
)
const AgentStudioBuildPane = lazyNamed(
  () => import('@/pages/agents/console/AgentStudioBuildPane'),
  'AgentStudioBuildPane',
)
const AgentStudioVersionsPane = lazyNamed(
  () => import('@/pages/agents/console/AgentStudioVersionsPane'),
  'AgentStudioVersionsPane',
)
const AgentConversationsPage = lazyNamed(
  () => import('@/pages/agents/agentPages'),
  'AgentConversationsPage',
)
const AgentConfigLayout = lazyNamed(
  () => import('@/pages/agents/console/AgentConfigLayout'),
  'AgentConfigLayout',
)
const RedirectToAgentConfigIndex = lazyNamed(
  () => import('@/pages/agents/console/AgentConfigLayout'),
  'RedirectToAgentConfigIndex',
)
const AgentConfigModelsPage = lazyNamed(
  () => import('@/pages/agents/console/AgentConfigModelsPage'),
  'AgentConfigModelsPage',
)
const AgentConfigPromptPage = lazyNamed(
  () => import('@/pages/agents/console/AgentConfigPromptPage'),
  'AgentConfigPromptPage',
)
const AgentConfigKnowledgePage = lazyNamed(
  () => import('@/pages/agents/console/AgentConfigKnowledgePage'),
  'AgentConfigKnowledgePage',
)
const AgentConfigToolsPage = lazyNamed(
  () => import('@/pages/agents/console/AgentConfigToolsPage'),
  'AgentConfigToolsPage',
)
const AgentSettingsPage = lazyNamed(
  () => import('@/pages/agents/console/AgentSettingsPage'),
  'AgentSettingsPage',
)
const AgentFilesPage = lazyNamed(() => import('@/pages/agents/agentFilesPage'), 'AgentFilesPage')

const OperationFilesPage = lazyNamed(
  () => import('@/pages/operation/filesPage'),
  'OperationFilesPage',
)

const AiSettingsPage = lazyNamed(() => import('@/pages/ai/settingsPage'), 'AiSettingsPage')
const AiUsagePage = lazyNamed(() => import('@/pages/ai/usagePage'), 'AiUsagePage')
const AiKnowledgeBasesPage = lazyNamed(
  () => import('@/pages/ai/knowledgeBasesPage'),
  'AiKnowledgeBasesPage',
)
const AiConversationsPage = lazyNamed(
  () => import('@/pages/ai/conversationsPage'),
  'AiConversationsPage',
)
const AiModelEntriesPage = lazyNamed(
  () => import('@/pages/ai/modelEntriesPage'),
  'AiModelEntriesPage',
)
const AiPromptTemplatesPage = lazyNamed(
  () => import('@/pages/ai/promptTemplatesEntryPage'),
  'AiPromptTemplatesEntryPage',
)
const RetiredModulePage = lazyNamed(
  () => import('@/pages/retired/retiredModulePage'),
  'RetiredModulePage',
)
const AiMcpServersPage = lazyNamed(
  () => import('@/pages/ai/mcpServersPage'),
  'AiMcpServersPage',
)
const AiSkillsPage = lazyNamed(
  () => import('@/pages/ai/skillsPage'),
  'AiSkillsPage',
)
const AiHarnessLabPage = lazyNamed(
  () => import('@/pages/ai/harnessLabPage'),
  'AiHarnessLabPage',
)


/** AdminLayout 下业务路由片段；须 `{adminRoutes}` 展开（RR v7 只接受 Route / Fragment 子节点）。 */
export const adminRoutes = (
  <>
    <Route index element={<LandingRedirect />} />
    <Route path={ROUTES.forbidden} element={<ForbiddenPage />} />
    {/* 旧数据概要页：与 index 同走落点偏好 */}
    <Route path={ROUTES.dashboard} element={<LandingRedirect />} />
    <Route path={ROUTES.inbox} element={<InboxPage />} />

    <Route path={ROUTES.system.userCreate} element={<Navigate to={ROUTES.system.users} replace />} />
    <Route path={ROUTES.system.userEdit(':userId')} element={<Navigate to={ROUTES.system.users} replace />} />
    <Route path={ROUTES.system.userRoles(':userId')} element={<Navigate to={ROUTES.system.users} replace />} />
    <Route path={ROUTES.system.users} element={<UserListPage />} />
    <Route path={ROUTES.system.roleCreate} element={<Navigate to={ROUTES.system.roles} replace />} />
    <Route path={ROUTES.system.roleEdit(':roleId')} element={<Navigate to={ROUTES.system.roles} replace />} />
    <Route path={ROUTES.system.rolePermissions(':roleId')} element={<Navigate to={ROUTES.system.roles} replace />} />
    <Route path={ROUTES.system.roles} element={<RoleListPage />} />
    <Route path={ROUTES.system.permissions} element={<Navigate to={ROUTES.system.roles} replace />} />
    <Route path={ROUTES.system.menus} element={<MenuTreePage />} />

    <Route path={ROUTES.apps.sites} element={<AgentsPage />} />
    <Route path={ROUTES.apps.agentCreate} element={<AgentCreatePage />} />
    <Route path={ROUTES.apps.agentDetailPattern} element={<AgentWorkspaceLayout />}>
      <Route index element={<Navigate to="agent" replace />} />
      <Route path="overview" element={<RedirectToAgent />} />
      {/* 旧设置路径：主题/内容已下线→settings；文件仍可达。 */}
      <Route path="basic" element={<RedirectToAgentSettings />} />
      <Route path="access" element={<RedirectToAgentSettings />} />
      <Route path="theme" element={<RedirectToAgentSettings />} />
      <Route path="domain" element={<RedirectToAgentSettings />} />
      <Route path="contents" element={<RedirectToAgentSettings />} />
      <Route path="ai" element={<RedirectToAgent />} />
      <Route path="agent">
        {/* Studio：默认 Build；Playground 為寬面頁籤（?view=playground），debug/preview 深鏈 redirect 至該頁籤。 */}
        <Route index element={<AgentStudioBuildPane />} />
        <Route path="config" element={<AgentConfigLayout />}>
          <Route index element={<RedirectToAgentConfigIndex />} />
          <Route path="models" element={<AgentConfigModelsPage />} />
          <Route path="prompt" element={<AgentConfigPromptPage />} />
          <Route path="knowledge" element={<AgentConfigKnowledgePage />} />
          <Route path="tools" element={<AgentConfigToolsPage />} />
        </Route>
        <Route path="debug" element={<RedirectToAgentPlayground />} />
        <Route path="versions" element={<AgentStudioVersionsPane />} />
        <Route path="runs" element={<AgentConversationsPage />} />
        <Route path="settings" element={<AgentSettingsPage />} />
        {/* 旧 Agent 子路径 → V2 等价入口（绝对路径，禁止相对解析漂移）。 */}
        <Route path="prompt" element={<RedirectToAgentConfigPrompt />} />
        <Route path="knowledge" element={<RedirectToAgentConfigKnowledge />} />
        <Route path="preview" element={<RedirectToAgentPlayground />} />
        <Route path="conversations" element={<RedirectToAgentRuns />} />
        <Route path="runtime" element={<RedirectToAgentConfigTools />} />
      </Route>
      <Route path="files" element={<AgentFilesPage />} />
    </Route>
    <Route path={ROUTES.operation.files} element={<OperationFilesPage />} />

    <Route path={ROUTES.ai.settings} element={<AiSettingsPage />} />
    <Route path={ROUTES.ai.usage} element={<AiUsagePage />} />
    <Route path={ROUTES.ai.knowledgeBases} element={<AiKnowledgeBasesPage />} />
    <Route path={ROUTES.ai.conversations} element={<AiConversationsPage />} />
    <Route path={ROUTES.ai.modelEntries} element={<AiModelEntriesPage />} />
    <Route path={ROUTES.ai.promptTemplates} element={<AiPromptTemplatesPage />} />
    <Route path={ROUTES.ai.mcpServers} element={<AiMcpServersPage />} />
    <Route path={ROUTES.ai.skills} element={<AiSkillsPage />} />
    <Route path={ROUTES.ai.harnessLab} element={<AiHarnessLabPage />} />

    {/* 已下线占位页旧址：统一说明页（仅登录），不裸 404。 */}
    <Route
      path={ROUTES.legacy.configParams}
      element={<RetiredModulePage namespace="paramsConfig" destination={ROUTES.ai.settings} />}
    />
    <Route
      path={ROUTES.legacy.analytics}
      element={<RetiredModulePage namespace="analytics" destination={ROUTES.ai.usage} />}
    />
    <Route
      path={ROUTES.legacy.systemSettings}
      element={<RetiredModulePage namespace="systemSettings" destination={ROUTES.system.users} />}
    />
    <Route
      path={ROUTES.legacy.developer}
      element={<RetiredModulePage namespace="developer" destination={ROUTES.apps.sites} />}
    />

    {/* /team 为旧「人员管理」并行面，统一到系统用户管理 */}
    <Route path={ROUTES.governance.team} element={<Navigate to={ROUTES.system.users} replace />} />
  </>
)
