import type { AiAgentMemoryMode } from '@/types/ai'

const MODE_KEY: Record<AiAgentMemoryMode, string> = {
  ON: 'On',
  READ_ONLY: 'ReadOnly',
  OFF: 'Off',
}

/** 记忆策略的 i18n 键（studio.build.capabilities.memoryMode*；加 "Hint" 后缀为说明）。 */
export function memoryModeLabelKey(mode: AiAgentMemoryMode) {
  return `studio.build.capabilities.memoryMode${MODE_KEY[mode]}`
}
