import { useQuery } from '@tanstack/react-query'
import { AlertCircle, RefreshCw, Search, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { aiApi } from '@/api/apps/aiApi'
import { AdminPageHeader, StatusTag } from '@/components/admin'
import { adminSecondaryButtonSmClass } from '@/components/admin/controls'
import { skillCatalogDescription } from '@/pages/agents/agentAiSkillCatalogText'

/**
 * Skills 货架：只读目录（文件定义在 agent-services）。
 * 本页要做的是检索与查看元数据；选用在智能体 Prompt 配置里完成。
 */
export function AiSkillsPage() {
  const { t } = useTranslation('aiAdmin')
  const { t: tSites } = useTranslation('sites')
  const [query, setQuery] = useState('')

  const catalogQuery = useQuery({
    queryKey: ['ai', 'skill-catalog'],
    queryFn: () => aiApi.getSkillCatalog(),
  })

  const catalog = catalogQuery.data
  const skills = useMemo(() => catalog?.skills ?? [], [catalog?.skills])
  const selfSelectEnabled = catalog?.skillsSelfSelectEnabled ?? false

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return skills
    return skills.filter((skill) => {
      const description = skillCatalogDescription(skill.id, skill.description, tSites).toLowerCase()
      return (
        skill.id.toLowerCase().includes(q) ||
        description.includes(q) ||
        (skill.license ?? '').toLowerCase().includes(q) ||
        skill.allowedTools.some((tool) => tool.toLowerCase().includes(q))
      )
    })
  }, [query, skills, tSites])

  return (
    <section className="admin-content-data min-w-0" data-testid="platform-skills">
      <AdminPageHeader
        className="mb-3"
        title={t('skillsShelf.title')}
        description={t('skillsShelf.description')}
        action={
          catalogQuery.isPending ? null : catalogQuery.isError ? (
            <StatusTag status="LOAD_FAILED" tone="danger" label={t('skillsShelf.loadFailed')} />
          ) : (
            <StatusTag
              status={selfSelectEnabled ? 'ACTIVE' : 'DISABLED'}
              label={
                selfSelectEnabled
                  ? `${t('skillsShelf.selfSelect')} · ${t('skillsShelf.selfSelectOn')}`
                  : `${t('skillsShelf.selfSelect')} · ${t('skillsShelf.selfSelectOff')}`
              }
            />
          )
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative block min-w-0 flex-1 basis-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-v5-tertiary" />
          <input
            className="admin-field-chrome h-[var(--admin-control-height)] w-full rounded-v5-sm border border-v5-border-input bg-transparent pr-3 pl-8 text-v5-base text-v5-text outline-none placeholder:text-v5-tertiary"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('skillsShelf.searchPlaceholder')}
            aria-label={t('skillsShelf.searchPlaceholder')}
          />
        </label>
        {catalog && skills.length > 0 ? (
          <span className="text-v5-sm text-admin-muted">
            {query.trim()
              ? t('skillsShelf.filteredCount', { shown: filtered.length, total: skills.length })
              : t('skillsShelf.count', { count: skills.length })}
          </span>
        ) : null}
      </div>

      <article className="min-w-0 overflow-hidden rounded-xl border border-admin bg-admin-surface">
        {catalogQuery.isPending ? (
          <div className="space-y-2 p-4" aria-hidden>
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="admin-skeleton h-14 w-full" />
            ))}
          </div>
        ) : catalogQuery.isError ? (
          <div className="flex flex-wrap items-center gap-3 px-4 py-3">
            <AlertCircle className="h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
            <p className="min-w-0 flex-1 text-v5-base text-danger-emphasis">{t('skillsShelf.loadFailed')}</p>
            <button
              type="button"
              className={adminSecondaryButtonSmClass}
              onClick={() => void catalogQuery.refetch()}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              {t('retry')}
            </button>
          </div>
        ) : skills.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
            <span className="admin-empty-mark">
              <Sparkles className="h-6 w-6" aria-hidden />
            </span>
            <p className="text-v5-base font-medium text-admin">{t('skillsShelf.emptyTitle')}</p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-4 py-10 text-center text-v5-base text-admin-muted">{t('skillsShelf.searchEmpty')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((skill) => {
              const description = skillCatalogDescription(skill.id, skill.description, tSites)
              return (
                <li
                  key={skill.id}
                  className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 transition hover:bg-admin-surface-muted"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-admin-md bg-[rgb(var(--chart-2)/.12)] text-chart-2">
                    <Sparkles className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-v5-base font-medium text-admin">
                      {skill.id}
                    </span>
                    <span
                      className="block truncate text-v5-sm text-admin-muted"
                      title={description || undefined}
                    >
                      {description || t('skillsShelf.noDescription')}
                    </span>
                  </span>
                  <span className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 [&>*]:max-w-full [&>*]:truncate">
                    {skill.version ? (
                      <StatusTag
                        status="VERSION"
                        tone="neutral"
                        label={t('skillsShelf.versionTag', { value: skill.version })}
                      />
                    ) : null}
                    {skill.allowedTools.length > 0 ? (
                      <span title={skill.allowedTools.join(', ')}>
                        <StatusTag
                          status="TOOLS"
                          tone="neutral"
                          label={t('skillsShelf.toolsTag', { count: skill.allowedTools.length })}
                        />
                      </span>
                    ) : null}
                    {skill.license ? (
                      <StatusTag status="LICENSE" tone="neutral" label={skill.license} />
                    ) : null}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </article>
    </section>
  )
}
