import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * V5 字号 token（text-v5-label/sm/base/section/title/display）与颜色 token（text-v5-text/secondary…）同为 `text-v5-*`，
 * 默认 tailwind-merge 会把它们当同组颜色互相覆盖，导致 `cn('text-v5-base text-v5-text')` 丢字号。这里显式登记字号组。
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['v5-label', 'v5-sm', 'v5-base', 'v5-section', 'v5-title', 'v5-display'] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
