/**
 * #298 UoW-4：Agent 自述诚实口径回归（Brief §9-9）。
 * 运行：node --experimental-strip-types scripts/check-self-report.ts
 */
import assert from 'node:assert/strict'

import { buildSelfReport, isSelfReportStale, type AgentFacts } from '../src/lib/selfReport.ts'

const base: AgentFacts = {
  agentId: 42,
  agentName: 'Demo Agent',
  status: 'ACTIVE',
  conversations24h: 0,
  failedTurns24h: 0,
  lastFailedAt: null,
  lastActiveAt: null,
  pendingLessons: 0,
  liveRevisionNo: 3,
  configComplete: true,
  unknownSources: [],
  fetchedAt: '2026-12-18T14:00:00.000Z',
  fetchedAtSource: 'server',
}

function run() {
  // 停用 + 24h 会话：只报停用与最近活跃，绝不报运行/正常
  const disabled = buildSelfReport({
    ...base,
    status: 'DISABLED',
    conversations24h: 5,
    lastActiveAt: '2026-12-18T13:30:00.000Z',
  })
  assert.equal(disabled.key, 'report.disabledRecent')
  assert.equal(disabled.tone, 'disabled')
  assert.equal(disabled.params.n, 5)

  // 停用 + 运行源失败：最近活动未知
  assert.equal(
    buildSelfReport({ ...base, status: 'DISABLED', unknownSources: ['runs'] }).key,
    'report.disabledUnknown',
  )

  // 源失败：未知，不冒充 idle/正常（即使计数全 0）
  const unknown = buildSelfReport({ ...base, unknownSources: ['runs'] })
  assert.equal(unknown.key, 'report.unknown')
  assert.equal(unknown.tone, 'unknown')
  assert.equal(buildSelfReport({ ...base, unknownSources: ['experience'] }).key, 'report.unknown')

  // 已知坏消息优先于未知
  assert.equal(
    buildSelfReport({ ...base, failedTurns24h: 2, unknownSources: ['experience'] }).key,
    'report.blocked',
  )

  // 未发布 / 配置不完整分别表达；liveRevisionNo 未知（undefined）不冒充未发布
  assert.equal(buildSelfReport({ ...base, liveRevisionNo: 0 }).key, 'report.unpublished')
  assert.equal(buildSelfReport({ ...base, liveRevisionNo: null }).key, 'report.unpublished')
  assert.equal(buildSelfReport({ ...base, configComplete: false }).key, 'report.configIncomplete')
  assert.equal(
    buildSelfReport({ ...base, liveRevisionNo: undefined, conversations24h: 2 }).key,
    'report.recentActive',
  )

  // 最近活跃 ≠ 正在运行：tone 不是 ok/running
  const recent = buildSelfReport({
    ...base,
    conversations24h: 2,
    lastActiveAt: '2026-12-18T13:30:00.000Z',
  })
  assert.equal(recent.key, 'report.recentActive')
  assert.equal(recent.tone, 'recent')

  // stale 随 now 推进真的过期；非法时间按 stale 处理
  const fetched = '2026-12-18T14:00:00.000Z'
  const t0 = new Date(fetched).getTime()
  assert.equal(isSelfReportStale(fetched, t0 + 59 * 60 * 1000), false)
  assert.equal(isSelfReportStale(fetched, t0 + 61 * 60 * 1000), true)
  assert.equal(isSelfReportStale('not-a-date', t0), true)

  console.log('check-self-report: ok')
}

run()
