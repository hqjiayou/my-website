/**
 * Prompt 工作台纯逻辑断言（保存竞态 / 超长截断 / 外部同步）。
 * 运行：node --experimental-strip-types scripts/check-prompt-workspace.ts
 *
 * 并发 UI / CodeMirror 路径另见：
 *   npx playwright test -c playwright.mock.config.ts e2e/09-prompt-reliability.mock.spec.ts
 */
import assert from 'node:assert/strict'
import test from 'node:test'

import {
  limitInsertToMaxLength,
  shouldApplyExternalValue,
} from '../src/components/admin/markdownPromptEditorLogic.ts'
import { resolveDraftAfterSave } from '../src/pages/agents/promptDraftSave.ts'

test('limitInsertToMaxLength truncates insert instead of slicing document tail', () => {
  const docLength = 10
  const max = 12
  // 中间插入 5 字符，只允许 2
  assert.equal(limitInsertToMaxLength(docLength, 3, 3, 'ABCDE', max), 'AB')
  // 替换中间一段：删 2 插 5，room = 12 - 8 = 4
  assert.equal(limitInsertToMaxLength(docLength, 2, 4, 'VWXYZ', max), 'VWXY')
  // 已满：拒绝插入
  assert.equal(limitInsertToMaxLength(12, 5, 5, 'X', 12), '')
  // 未超限原样
  assert.equal(limitInsertToMaxLength(5, 5, 5, 'hi', 8000), 'hi')
})

test('shouldApplyExternalValue ignores echo of own onChange', () => {
  assert.equal(shouldApplyExternalValue('A', 'A', 'A'), false)
  assert.equal(shouldApplyExternalValue('B', 'A', 'B'), false) // 刚发出的 B，doc 尚未跟上时也不强写
  assert.equal(shouldApplyExternalValue('SERVER', 'draft', 'draft'), true)
  assert.equal(shouldApplyExternalValue('draft', 'draft', 'old'), false)
})

test('resolveDraftAfterSave keeps draft B while save of A returns', () => {
  const submitted = { systemPrompt: 'A', temperature: '0.2' }
  const server = { systemPrompt: 'A', temperature: '0.2' }
  const draftB = { systemPrompt: 'B', temperature: '0.2' }
  assert.deepEqual(resolveDraftAfterSave(submitted, server, draftB), draftB)

  // 未继续编辑：清草稿
  assert.equal(resolveDraftAfterSave(submitted, server, submitted), null)
  // 草稿已对齐服务端
  assert.equal(resolveDraftAfterSave(submitted, server, server), null)
  assert.equal(resolveDraftAfterSave(submitted, server, null), null)
})

console.log('check-prompt-workspace: ok')
