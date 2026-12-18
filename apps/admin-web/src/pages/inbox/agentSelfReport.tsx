/**
 * V6 值班台 · Agent 自述区。收件箱空态的主要内容——「全部正常」不是空白，是阅读面。
 * 每行：书脊 + 脉搏 + 名称 + 模板自述（证据可点）+ 新鲜度。
 */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { AgentPulse, AgentSpine } from '@/components/ai/agentIdentity'
import { buildSelfReport, type AgentFacts } from '@/lib/selfReport'

export function AgentSelfReportSection({ facts }: { facts: AgentFacts[] }) {
  const { t } = useTranslation('inbox')
  const [now] = useState(() => Date.now())
  if (facts.length === 0) return null
  return (
    <section aria-label={t('report.title')} className="mt-6">
      <h2 className="mb-2 text-v5-section font-semibold text-v5-text">{t('report.title')}</h2>
      <div className="flex flex-col gap-2">
        {facts.map((fact) => {
          const report = buildSelfReport(fact)
          const stale = now - new Date(fact.fetchedAt).getTime() > 60 * 60 * 1000
          return (
            <div
              key={fact.agentId}
              data-self-report={fact.agentId}
              className="flex overflow-hidden rounded-v5-lg border border-v5-border bg-v5-elevated"
            >
              <AgentSpine
                agentId={fact.agentId}
                state={report.tone === 'blocked' ? 'error' : 'live'}
              />
              <div className="min-w-0 flex-1 px-4 py-3">
                <div className="flex items-center gap-2">
                  <AgentPulse
                    agentId={fact.agentId}
                    state={
                      report.tone === 'blocked'
                        ? 'error'
                        : report.tone === 'attention'
                          ? 'awaiting'
                          : report.tone === 'ok'
                            ? 'running'
                            : 'idle'
                    }
                  />
                  <span className="font-medium text-v5-text">{fact.agentName}</span>
                  {stale && (
                    <span className="ml-auto text-v5-sm text-v5-tertiary">
                      {t('report.asOf', {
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
