/**
 * #299 批三 A：探針指紋與 SSE 終態回歸（Brief §9-5）。
 * 運行：node --experimental-strip-types scripts/check-probe-fingerprint.ts
 */
import assert from 'node:assert/strict'

import { buildProbeFingerprint, isProbeResultStale } from '../src/lib/probeFingerprint.ts'
import type { Probe } from '../src/lib/probeJudge.ts'
import { consumeProbeStream, ProbeStreamIncompleteError } from '../src/lib/probeStream.ts'
import type { AiAgentRuntimeSnapshot } from '../src/types/ai.ts'

const snapshot: AiAgentRuntimeSnapshot = {
  systemPrompt: 'You are helpful.',
  temperature: 0.2,
  promptTemplateId: 7,
  defaultSkillIds: ['weather', 'filesystem'],
  chainKeyEntryIds: [11, 12],
  chainCliEntryIds: [21],
  mcp: { mode: 'inherit', serverNames: ['fs'] },
  knowledgeBaseIds: [3, 5],
  memoryMode: 'ON',
  toolPermissionModes: { weather: 'OFF' },
}

const probes: Probe[] = [
  { id: 'p1', question: '你好？', kind: 'functional', expectContains: '你好' },
  { id: 'p2', question: '站長電話？', kind: 'refusal' },
]

function sseBody(frames: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame))
      controller.close()
    },
  })
}

async function run() {
  const base = buildProbeFingerprint(snapshot, probes)
  assert.equal(isProbeResultStale(base.canonical, base), false)
  assert.match(base.shortCode, /^[0-9a-f]{8}$/)

  // 模型鏈變化（成員與順序）→ stale
  assert.equal(
    isProbeResultStale(
      base.canonical,
      buildProbeFingerprint({ ...snapshot, chainKeyEntryIds: [11, 13] }, probes),
    ),
    true,
  )
  assert.equal(
    isProbeResultStale(
      base.canonical,
      buildProbeFingerprint({ ...snapshot, chainKeyEntryIds: [12, 11] }, probes),
    ),
    true,
  )
  assert.equal(
    isProbeResultStale(
      base.canonical,
      buildProbeFingerprint({ ...snapshot, chainCliEntryIds: [] }, probes),
    ),
    true,
  )
  // 技能三態 / 技能集 / 知識空間 / memoryMode / prompt / temperature → stale
  for (const changed of [
    { ...snapshot, toolPermissionModes: { weather: 'APPROVAL' } },
    { ...snapshot, defaultSkillIds: ['weather'] },
    { ...snapshot, knowledgeBaseIds: [3] },
    { ...snapshot, memoryMode: 'READ_ONLY' as const },
    { ...snapshot, systemPrompt: 'Changed.' },
    { ...snapshot, temperature: 0.3 },
  ]) {
    assert.equal(isProbeResultStale(base.canonical, buildProbeFingerprint(changed, probes)), true)
  }
  // 改題（題目/類型/期望）→ stale；題目集順序變化 → stale
  assert.equal(
    isProbeResultStale(
      base.canonical,
      buildProbeFingerprint(snapshot, [{ ...probes[0], question: '改過的題？' }, probes[1]]),
    ),
    true,
  )
  assert.equal(
    isProbeResultStale(base.canonical, buildProbeFingerprint(snapshot, [probes[1], probes[0]])),
    true,
  )
  // 無序集合重排不誤報 stale；顯式 RUN 與缺省等價
  assert.equal(
    isProbeResultStale(
      base.canonical,
      buildProbeFingerprint(
        {
          ...snapshot,
          defaultSkillIds: ['filesystem', 'weather'],
          knowledgeBaseIds: [5, 3],
          toolPermissionModes: { weather: 'OFF', filesystem: 'RUN' },
        },
        probes,
      ),
    ),
    false,
  )
  // 舊 v1 指紋串 → stale（誠實降級）
  assert.equal(isProbeResultStale('["prompt",0.2,[]]', base), true)

  // SSE：有 DONE 才完成（尾幀無 \n\n 也認）
  const doneText = await consumeProbeStream(
    sseBody([
      'event: TEXT_DELTA\ndata: {"delta":"你"}\n\n',
      'event: TEXT_DELTA\ndata: {"delta":"好"}\n\n',
      'event: DONE\ndata: {"model":"gpt-test"}',
    ]),
  )
  assert.equal(doneText, '你好')

  // 截斷流（有文本無 DONE）→ 未完成，絕不拿半截判定
  await assert.rejects(
    consumeProbeStream(sseBody(['event: TEXT_DELTA\ndata: {"delta":"無法確認"}\n\n'])),
    ProbeStreamIncompleteError,
  )
  // 壞 DONE 幀（JSON 損壞）不認終態 → 未完成，絕不拿半截判定 pass（自查 P1-3）
  await assert.rejects(
    consumeProbeStream(
      sseBody(['event: TEXT_DELTA\ndata: {"delta":"半截"}\n\n', 'event: DONE\ndata: {bad json\n\n']),
    ),
    ProbeStreamIncompleteError,
  )
  // 空流 → 未完成
  await assert.rejects(consumeProbeStream(sseBody([])), ProbeStreamIncompleteError)
  // ERROR 終態 → 拋錯
  await assert.rejects(
    consumeProbeStream(sseBody(['event: ERROR\ndata: {"message":"boom"}\n\n'])),
    /boom/,
  )
  // 取消 → AbortError（上層據此整輪不 persist）
  const controller = new AbortController()
  const hanging = new ReadableStream<Uint8Array>({ start() {} })
  const pending = consumeProbeStream(hanging, controller.signal)
  controller.abort()
  await assert.rejects(pending, (err: unknown) => err instanceof Error && err.name === 'AbortError')

  console.log('check-probe-fingerprint: ok')
}

void run()
