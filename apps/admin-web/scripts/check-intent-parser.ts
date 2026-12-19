/**
 * 意圖解析器安全回歸：否定句（中/日）與多意圖拒絕，絕不只執行第一個動作。
 * 運行：node --experimental-strip-types scripts/check-intent-parser.ts
 */
import assert from 'node:assert/strict'

import { parseIntent, type IntentContext } from '../src/layouts/components/intentParser.ts'

const ctx: IntentContext = {
  agents: [{ id: 42, agentName: 'Demo Agent', agentCode: 'demo', status: 'ACTIVE', version: 1 }],
  presets: [{ id: 11, name: 'fast-chain', entryIds: [1] }],
  pendingLessons: [{ id: 7, title: 'Weather API rate limit', sourceAgentId: 42 }],
}

for (const q of [
  '不发布 Demo Agent',
  '不發布 Demo Agent',
  '先不发布 Demo Agent',
  '不用发布 Demo Agent',
  '暂不发布 Demo Agent',
  '暫不發布 Demo Agent',
  '不要发布 Demo Agent',
  '别发布 Demo Agent',
  '別發布 Demo Agent',
  'Demo Agent 公開しない',
  'Demo Agent 公開しないで',
  'Demo Agent 发布しないで',
  'do not publish Demo Agent',
]) {
  assert.equal(parseIntent(q, ctx).state, 'negated', q)
}

for (const q of [
  '暂停 Demo Agent 并发布 Demo Agent',
  '暫停 Demo Agent 且發布 Demo Agent',
  'Demo Agent temperature 0.3 同时发布',
  'pause Demo Agent and publish Demo Agent',
  '批准 Weather API 经验并发布 Demo Agent',
  'Demo Agent chain fast-chain and publish Demo Agent',
  // 無連接詞雙動作同樣拒絕（自查 P1-4）
  '暫停 Demo Agent 發布 Demo Agent',
  'pause Demo Agent publish Demo Agent',
  'Demo Agent temperature 0.3 發布',
]) {
  assert.equal(parseIntent(q, ctx).state, 'multi-intent', q)
}

// 單動作仍正常解析（連接詞誤傷守衛：agent 名含 and 子串不算）
assert.equal(parseIntent('publish Demo Agent', ctx).state, 'parsed')
assert.equal(parseIntent('Demo Agent temperature 0.3', ctx).state, 'parsed')
assert.equal(parseIntent('公開 Demo Agent', ctx).state, 'parsed')

console.log('check-intent-parser: ok')
