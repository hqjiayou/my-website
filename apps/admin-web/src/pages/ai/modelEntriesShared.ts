import type { AiModelBrand, AiModelChannel, AiModelChannelType, AiModelEntry } from '@/types/ai'
import { modelIdFromSpec } from '@/utils/modelSpec'

type Translate = (key: string, options?: Record<string, unknown>) => string

/** URL `?tab=` 分区；非法值由页面 replace 规范化为 channels。 */
export type ModelPageTab = 'channels' | 'chains' | 'proxy'

export function parseModelPageTab(raw: string | null | undefined): ModelPageTab | null {
  return raw === 'channels' || raw === 'chains' || raw === 'proxy' ? raw : null
}

/**
 * URL `?channel=` 选中项：`<id>` 为通道行；`type:<TYPE>` 为尚未建行的 OAuth 类型占位
 * （同步建行后同一参数解析到该通道）；`unassigned` 为未归属通道的存量条目。
 */
type ChannelSelection =
  | { kind: 'channel'; id: number }
  | { kind: 'type'; type: string }
  | { kind: 'unassigned' }

export function parseChannelSelection(raw: string | null | undefined): ChannelSelection | null {
  if (!raw) return null
  if (raw === 'unassigned') return { kind: 'unassigned' }
  if (raw.startsWith('type:')) return { kind: 'type', type: raw.slice('type:'.length) }
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? { kind: 'channel', id } : null
}

export const BRAND_ORDER: AiModelBrand[] = ['openai', 'anthropic', 'google', 'meta']

export const BRAND_NAMES: Record<AiModelBrand, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  meta: 'Meta',
}

export function channelTypeLabel(type: string, t: Translate) {
  return t(`modelChannels.types.${type}`, { defaultValue: type })
}

export function channelTypeNote(type: string, t: Translate) {
  return t(`modelChannels.typeNotes.${type}`, { defaultValue: '' })
}

/** OAuth 通道一类一行，用类型名；API 通道可有多行，用各自的显示名。 */
export function channelLabel(channel: AiModelChannel, t: Translate) {
  if (channel.authType === 'OAUTH') return channelTypeLabel(channel.channelType, t)
  return channel.displayName.trim() || channelTypeLabel(channel.channelType, t)
}

/** 通道下展示的模型 id：去掉协议前缀；OAuth 通道再去掉路由前缀（openai:codex-oauth/gpt-5.5 → gpt-5.5）。 */
export function channelModelId(spec: string, type: AiModelChannelType | undefined) {
  if (!type) return modelIdFromSpec(spec)
  const prefix = type.cpaPrefix ? `${type.protocolPrefix}${type.cpaPrefix}/` : type.protocolPrefix
  return spec.startsWith(prefix) ? spec.slice(prefix.length) : modelIdFromSpec(spec)
}

/** 链/概览上的成员名：「通道 · 模型」。同模型在两个通道是两条，只写模型名分不开。 */
export function entryFaceLabel(
  entry: AiModelEntry,
  channels: AiModelChannel[],
  types: AiModelChannelType[],
  t: Translate,
) {
  const channel = entry.channelId == null ? null : channels.find((item) => item.id === entry.channelId) ?? null
  const type = channel ? types.find((item) => item.type === channel.channelType) : undefined
  const model = entry.displayName.trim() || channelModelId(entry.modelSpec, type) || entry.modelSpec
  return channel ? `${channelLabel(channel, t)} · ${model}` : model
}

/** 账号额度：优先总 usedPercent；没有时取各模型观测值里最高的。 */
export function accountQuotaPercent(account: {
  usedPercent: number | null
  modelUsedPercent: Record<string, number>
}): number | null {
  if (account.usedPercent != null) return account.usedPercent
  const values = Object.values(account.modelUsedPercent)
  if (values.length === 0) return null
  return Math.max(...values)
}

export type ModelEntryDraft = {
  id: number | null
  channelId: number
  modelId: string
  displayName: string
  sourceAgentId: number | null
  embeddingSpec: string
  enabled: boolean
  defaultEntry: boolean
  alias: string
  version: number | null
}

export function emptyDraft(channelId: number, makeDefault: boolean): ModelEntryDraft {
  return {
    id: null,
    channelId,
    modelId: '',
    displayName: '',
    sourceAgentId: null,
    embeddingSpec: '',
    enabled: true,
    defaultEntry: makeDefault,
    alias: '',
    version: null,
  }
}

export function draftFromEntry(entry: AiModelEntry, channelId: number, type: AiModelChannelType): ModelEntryDraft {
  return {
    id: entry.id,
    channelId,
    modelId: channelModelId(entry.modelSpec, type),
    displayName: entry.displayName,
    sourceAgentId: entry.sourceAgentId,
    embeddingSpec: entry.embeddingSpec ?? '',
    enabled: entry.enabled,
    defaultEntry: entry.defaultEntry,
    alias: entry.alias ?? '',
    version: entry.version,
  }
}

export function formatEntryUpdatedAt(value: string | null | undefined) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}
