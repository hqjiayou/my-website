/**
 * V6 值班台 · Agent 自述区。收件箱空态的主要内容——「全部正常」不是空白，是阅读面。
 * 每行：书脊 + 脉搏 + 名称 + 模板自述（证据可点）+ 新鲜度。
 */
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { AgentPulse, AgentSpine } from '@/components/ai/agentIdentity'
import { buildSelfReport, isSelfReportStale, type AgentFacts } from '@/lib/selfReport'

export function AgentSelfReportSection({ facts }: { facts: AgentFacts[] }) {
  const { t } = useTranslation('inbox')
  // now 随时间推进，stale 判定才能真的过期（旧版冻结在挂载时刻，永不 stale）。
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  if (facts.length === 0) return null
  return (
    <section aria-label={t('report.title')} className="mt-6">
      <h2 className="mb-2 text-v5-section font-semibold text-v5-text">{t('report.title')}</h2>
      <div className="flex flex-col gap-2">
        {facts.map((fact) => {
          const report = buildSelfReport(fact)
          const stale = isSelfReportStale(fact.fetchedAt, now)
          return (
            <div
              key={fact.agentId}
              data-self-report={fact.agentId}
              className="flex overflow-hidden rounded-v5-lg border border-v5-border bg-v5-elevated"
            >
              <AgentSpine
                agentId={fact.agentId}
                state={
                  report.tone === 'blocked'
                    ? 'error'
                    : report.tone === 'disabled'
                      ? 'disabled'
                      : report.key === 'report.unpublished'
                        ? 'draft'
                        : 'live'
                }
              />
              <div className="min-w-0 flex-1 px-4 py-3">
                <div className="flex items-center gap-2">
                  <AgentPulse
                    agentId={fact.agentId}
                    state={
                      // 无实时运行证据不呼吸：recent/idle/disabled/unknown 一律静止。
                      report.tone === 'blocked'
                        ? 'error'
                        : report.tone === 'attention'
                          ? 'awaiting'
                          : 'idle'
                    }
                  />
                  <span className="font-medium text-v5-text">{fact.agentName}</span>
                  {stale && (
                    <span className="ml-auto text-v5-sm text-v5-tertiary">
                      {t(fact.fetchedAtSource === 'local' ? 'report.asOfLocal' : 'report.asOf', {
                        time: new Date(fact.fetchedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      })}
                    </span>
                  )}
                </div>
                <p className="mt-1 font-serif text-v5-sm text-v5-secondary">
                  {t(report.key, report.params)}{' '}
                  <Link to={report.evidencePath} className="text-v5-accent hover:underline">
                    （{t('report.evidence')}）
                  </Link>
                </p>
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
