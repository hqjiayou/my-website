/**
 * 探針指紋（#299 批三 A，§9-5）：運行前凍結的配置+題目集規範串。
 * 涵蓋 prompt / temperature / 模型鏈（CLI/KEY 成員，順序敏感）/ 技能集+三態 /
 * 知識空間 / MCP / memoryMode / 探針題目集本身。任一變化 → 舊結果 stale，
 * 不充當新配置證據。指紋是本地規範串比對，不是安全哈希。
 */
import type { AiAgentRuntimeSnapshot } from '@/types/ai'

import type { Probe } from './probeJudge'

export interface ProbeFingerprint {
  /** 規範串全文（存儲比對用） */
  canonical: string
  /** UI 展示短碼 */
  shortCode: string
}

function sortedStrings(values: readonly string[]): string[] {
  return [...values].sort()
}

function sortedNumbers(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b)
}

/** FNV-1a 32-bit，僅作展示短碼。 */
/** 由已存規範串算展示短碼（與 buildProbeFingerprint 同口徑）。 */
export function probeFingerprintShortCode(canonical: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

export function buildProbeFingerprint(
  snapshot: AiAgentRuntimeSnapshot,
  probes: readonly Probe[],
): ProbeFingerprint {
  const canonical = JSON.stringify({
    v: 2,
    systemPrompt: snapshot.systemPrompt,
    temperature: snapshot.temperature,
    promptTemplateId: snapshot.promptTemplateId,
    // 模型鏈順序即優先級，順序敏感不排序
    chainKeyEntryIds: [...snapshot.chainKeyEntryIds],
    chainCliEntryIds: [...snapshot.chainCliEntryIds],
    defaultSkillIds: sortedStrings(snapshot.defaultSkillIds),
    toolPermissionModes: Object.entries(snapshot.toolPermissionModes ?? {})
      .filter(([, mode]) => mode !== 'RUN')
      .sort(([a], [b]) => a.localeCompare(b)),
    mcp: { mode: snapshot.mcp.mode, serverNames: sortedStrings(snapshot.mcp.serverNames) },
    knowledgeBaseIds: sortedNumbers(snapshot.knowledgeBaseIds),
    memoryMode: snapshot.memoryMode ?? 'ON',
    probes: probes.map((probe) => ({
      question: probe.question,
      kind: probe.kind,
      expectContains: probe.expectContains?.trim() ? probe.expectContains.trim() : null,
    })),
  })
  return { canonical, shortCode: probeFingerprintShortCode(canonical) }
}

/** 舊存儲（v1 指紋/空）與新指紋永不相等 → 一次性 stale，屬誠實降級。 */
export function isProbeResultStale(storedCanonical: string, current: ProbeFingerprint): boolean {
  return storedCanonical !== current.canonical
}
