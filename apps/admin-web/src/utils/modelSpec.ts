/**
 * 展示用裸模型 id：先剥协议前缀，再剥通道路由前缀。
 * `openai:antigravity/gemini-3-flash` → `gemini-3-flash`；执行层回报的裸名或带前缀名同口径。
 */
export function modelIdFromSpec(spec: string) {
  const afterProtocol = (() => {
    const idx = spec.indexOf(':')
    return idx >= 0 ? spec.slice(idx + 1) : spec
  })()
  const slash = afterProtocol.lastIndexOf('/')
  return slash >= 0 ? afterProtocol.slice(slash + 1) : afterProtocol
}

/** 请求 spec 与执行层回报的 model 同口径比较：回报可能是裸 model_name，也可能带通道/协议前缀。 */
export function isSameModel(requestedSpec: string, served: string): boolean {
  const requested = requestedSpec.trim()
  const actual = served.trim()
  return (
    actual === requested ||
    modelIdFromSpec(actual) === modelIdFromSpec(requested)
  )
}

/** 嵌入类登记上限，与后端 AgentEmbeddingClassUtils.MAX_EMBEDDING_CLASSES 一致：前端先拦，后端仍会校验。 */
export const MAX_EMBEDDING_CLASSES = 4

/**
 * 规范化类键，与后端 AgentEmbeddingClassUtils.className 同口径：
 * trim 后 google-gla: 并入 google:。只用来在登记添加时先拦同类重复，后端保存时仍按同口径判 409。
 */
export function embeddingClassName(spec: string | null | undefined): string | null {
  if (!spec || !spec.trim()) return null
  const text = spec.trim()
  return text.startsWith('google-gla:') ? `google:${text.slice('google-gla:'.length)}` : text
}

export type ModelProviderId =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'deepseek'
  | 'xai'
  | 'qwen'
  | 'generic'

/** 从 modelSpec / 模型名推断厂商，用于 ModelPicker 模型胶囊图标展示。 */
export function inferModelProvider(spec: string | null | undefined): ModelProviderId {
  if (!spec) return 'generic'
  const s = spec.trim().toLowerCase()
  if (s.includes('anthropic') || s.includes('claude')) return 'anthropic'
  if (s.includes('google') || s.includes('gemini') || s.includes('antigravity')) return 'google'
  if (s.includes('deepseek')) return 'deepseek'
  if (s.includes('xai') || s.includes('grok')) return 'xai'
  if (s.includes('qwen') || s.includes('alibaba') || s.includes('dashscope')) return 'qwen'
  if (s.includes('openai') || /(^|[:/_-])(gpt|o1|o3|o4|codex)/.test(s)) return 'openai'
  return 'generic'
}
