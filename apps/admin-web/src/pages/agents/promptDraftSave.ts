export type PromptDraftFields = {
  systemPrompt: string
  temperature: string
}

function sameDraft(a: PromptDraftFields, b: PromptDraftFields): boolean {
  return a.systemPrompt === b.systemPrompt && a.temperature === b.temperature
}

/**
 * 保存返回后的草稿收敛：若用户在请求期间继续改成了草稿 B，不得被服务端 A 覆盖。
 * - 当前草稿仍等于提交快照 → 接受服务端，清草稿
 * - 当前草稿已等于服务端 → 清草稿
 * - 否则保留草稿 B
 */
export function resolveDraftAfterSave(
  submitted: PromptDraftFields,
  server: PromptDraftFields,
  currentDraft: PromptDraftFields | null,
): PromptDraftFields | null {
  if (currentDraft == null) return null
  if (sameDraft(currentDraft, submitted)) return null
  if (sameDraft(currentDraft, server)) return null
  return currentDraft
}
