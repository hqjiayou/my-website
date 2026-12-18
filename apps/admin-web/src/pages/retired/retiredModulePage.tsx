import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { AdminPageHeader } from '@/components/admin'
import { adminPrimaryButtonClass, adminSecondaryButtonClass } from '@/components/admin/controls'
import { ROUTES } from '@/router/config/routePaths'

export type RetiredModuleNamespace = 'paramsConfig' | 'analytics' | 'systemSettings' | 'developer'

interface RetiredModulePageProps {
  namespace: RetiredModuleNamespace
  /** 现行等价入口；无等价功能时指向最接近的现行工作面，文案须如实说明。 */
  destination: string
}

/**
 * 已下线占位页旧址的统一说明页（#299 批三 D）。
 * 旧书签不再裸 404：说明该入口已下线/未实现、现行去向，并给返回入口。
 */
export function RetiredModulePage({ namespace, destination }: RetiredModulePageProps) {
  const { t } = useTranslation(namespace)
  const hintsUnknown = t('hints', { returnObjects: true })
  const hints = Array.isArray(hintsUnknown) ? (hintsUnknown as string[]) : []

  return (
    <section className="admin-content-form">
      <AdminPageHeader title={t('title')} description={t('description')} />
      <div className="rounded-v5-lg border border-dashed border-admin bg-admin-surface p-6">
        <ul className="list-disc space-y-2 pl-5 text-v5-base text-admin">
          {hints.map((hint) => (
            <li key={hint}>{hint}</li>
          ))}
        </ul>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link to={destination} className={adminPrimaryButtonClass}>
            {t('destinationLabel')}
          </Link>
          <Link to={ROUTES.inbox} className={adminSecondaryButtonClass}>
            {t('returnLabel')}
          </Link>
        </div>
      </div>
    </section>
  )
}
