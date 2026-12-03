import { describe, expect, it } from 'vitest'

import type { AgentAiCitation, AgentAiMessage } from '@/types/api'

import {
  citationDocumentHref,
  citationHeading,
  citationLabel,
  conversationPath,
  formatTurnTime,
  modelLabel,
  readRouteConversationId,
  speechLang,
  speechText,
  storedProcessSteps,
  toStoredTurns,
} from './chatModel'

describe('readRouteConversationId', () => {
  it('只接受正整数主键', () => {
    expect(readRouteConversationId(undefined)).toBeNull()
    expect(readRouteConversationId('')).toBeNull()
    expect(readRouteConversationId('0')).toBeNull()
    expect(readRouteConversationId('01')).toBeNull()
    expect(readRouteConversationId('abc')).toBeNull()
    expect(readRouteConversationId('12')).toBe('12')
  })
})

describe('conversationPath', () => {
  it('拼出聊天会话路径', () => {
    expect(conversationPath('42')).toMatch(/\/42$/)
  })
})

describe('citation helpers', () => {
  const pageCite: AgentAiCitation = {
    sourceId: 'kb:9',
    chunkIndex: 0,
    score: 0.91,
    title: '手册',
    cite: 2,
    location: { page: 3 },
  }

  it('heading / href / label', () => {
    expect(citationHeading(pageCite)).toBe('第 3 页')
    expect(citationHeading({ ...pageCite, location: { sheet: 'Sheet1' } })).toBe('Sheet1')
    expect(citationHeading({ ...pageCite, location: null })).toBeNull()
    const href = citationDocumentHref(pageCite)
    expect(href).toContain('doc=9')
    expect(href).toContain('heading=')
    expect(citationDocumentHref({ ...pageCite, sourceId: 'other' })).toBeNull()
    expect(citationLabel(pageCite, 0)).toContain('來源 2')
    expect(citationLabel(pageCite, 0)).toContain('手册')
    expect(citationLabel(pageCite, 0)).toContain('第 3 页')
  })
})

describe('storedProcessSteps / toStoredTurns', () => {
  it('历史过程只还原工具步，搜索摘要按序挂接', () => {
    const steps = storedProcessSteps('7', {
      tools: [
        { name: 'search_site_knowledge', ok: true },
        { name: 'get_site_info', ok: false },
      ],
      searches: [{ query: '预约', hitCount: 2 }],
    })
    expect(steps).toEqual([
      {
        kind: 'tool',
        id: 'hist-7-0',
        callId: 'hist-7-0',
        name: 'search_site_knowledge',
        status: 'ok',
        summary: { query: '预约', hitCount: 2, sources: [] },
      },
      {
        kind: 'tool',
        id: 'hist-7-1',
        callId: 'hist-7-1',
        name: 'get_site_info',
        status: 'failed',
        summary: undefined,
      },
    ])
  })

  it('toStoredTurns 映射附件；extra 只覆盖最后一条 ASSISTANT', () => {
    const items: AgentAiMessage[] = [
      {
        id: 1,
        role: 'USER',
        content: 'hi',
        createdAt: null,
        attachments: [
          { mediaType: 'image/png', data: 'abc', kind: 'IMAGE' },
          { mediaType: 'application/pdf', data: null, fileName: 'a.pdf', kind: 'DOCUMENT' },
        ],
      },
      {
        id: 2,
        role: 'ASSISTANT',
        content: 'ok',
        createdAt: null,
        citations: [{ sourceId: 'kb:1', chunkIndex: 0, score: 0.5 }],
        process: { tools: [{ name: 'get_site_info', ok: true }], searches: [] },
        requestedModel: 'm1',
      },
    ]
    const turns = toStoredTurns(items, {
      providerStatus: 'LIVE',
      process: [{ kind: 'thinking', id: 't1', text: '...' }],
    })
    expect(turns[0].images).toEqual([{ mediaType: 'image/png', data: 'abc' }])
    expect(turns[0].documents).toEqual([{ fileName: 'a.pdf' }])
    expect(turns[1].citations?.[0].sourceId).toBe('kb:1')
    expect(turns[1].providerStatus).toBe('LIVE')
    expect(turns[1].process).toEqual([{ kind: 'thinking', id: 't1', text: '...' }])
    expect(turns[1].requestedModel).toBe('m1')
  })
})

describe('modelLabel', () => {
  it('剥掉协议与通道路由前缀', () => {
    expect(modelLabel('openai:antigravity/gemini-3-flash')).toBe('gemini-3-flash')
    expect(modelLabel('antigravity/gemini-3-flash')).toBe('gemini-3-flash')
    expect(modelLabel('gemini-3-flash')).toBe('gemini-3-flash')
    expect(modelLabel('google:gemini-3-flash-preview')).toBe('gemini-3-flash-preview')
  })
})

describe('speechText / speechLang', () => {
  it('剥离 markdown 噪声并按文字选语言', () => {
    expect(speechText('你好 `code` 与 ![x](y)')).toBe('你好 code 与')
    expect(speechLang('こんにちは')).toBe('ja-JP')
    expect(speechLang('안녕하세요')).toBe('ko-KR')
    expect(speechLang('你好')).toBe('zh-TW')
  })
})

describe('formatTurnTime', () => {
  it('空值与非法日期返回空串', () => {
    expect(formatTurnTime(null)).toBe('')
    expect(formatTurnTime('not-a-date')).toBe('')
  })
})
