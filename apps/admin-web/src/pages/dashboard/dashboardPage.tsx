import {
  BarChart3,
  BookOpen,
  Bot,
  Cpu,
  FileText,
  FolderOpen,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { AdminPageHeader } from '@/components/admin'
import { ROUTES } from '@/router/config/routePaths'
import { hasPermission, usePermissions, useRoles } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'

type Shortcut = {
  key: string
  to: string
  permission: string
  icon: LucideIcon
}

const SHORTCUTS: Shortcut[] = [
  {
    key: 'agents',
    to: ROUTES.apps.sites,
    permission: PERMISSION_CODES.agentList,
    icon: Bot,
  },
  {
    key: 'modelEntries',
    to: ROUTES.ai.modelEntries,
    permission: PERMISSION_CODES.aiModelRead,
    icon: Cpu,
  },
  {
    key: 'knowledgeBases',
    to: ROUTES.ai.knowledgeBases,
    permission: PERMISSION_CODES.aiKbList,
    icon: BookOpen,
  },
  {
    key: 'usage',
    to: ROUTES.ai.usage,
    permission: PERMISSION_CODES.aiModelRead,
    icon: BarChart3,
  },
  {
    key: 'contents',
    to: ROUTES.operation.contents,
    permission: PERMISSION_CODES.contentList,
    icon: FileText,
  },
  {
    key: 'files',
    to: ROUTES.operation.files,
    permission: PERMISSION_CODES.mediaList,
    icon: FolderOpen,
  },
]

export function DashboardPage() {
  const { t } = useTranslation('dashboard')
  const permissions = usePermissions()
  const roles = useRoles()

  const visible = SHORTCUTS.filter((item) => hasPermission(permissions, item.permission, roles))

  return (
    <section className="admin-content-data">
      <AdminPageHeader title={t('title')} description={t('description')} />

      <p className="mb-4 text-sm text-admin-muted">{t('notConnected.description')}</p>

      {visible.length > 0 ? (
        <div>
          <h2 className="mb-3 text-sm font-semibold text-admin">{t('shortcuts.title')}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((item) => {
              const Icon = item.icon
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  className="admin-focus-ring flex items-center gap-3 rounded-xl border border-admin bg-admin-surface px-4 py-3 transition hover:bg-admin-surface-muted"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-admin-surface-muted text-admin">
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="text-sm font-medium text-admin">
                    {t(`shortcuts.${item.key}`)}
                  </span>
                </Link>
              )
            })}
          </div>
        </div>
      ) : null}

      <p className="mt-6 text-xs text-admin-muted">{t('pendingNotice')}</p>
    </section>
  )
}
