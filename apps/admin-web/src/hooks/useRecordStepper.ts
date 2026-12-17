import { useEffect, useLayoutEffect, useRef } from 'react'

/**
 * Langfuse 式记录翻条（DESIGN_SYSTEM v5 §11.2 / 阶段 2.2）：SidePeek 打开时 J 下一条、K 上一条。
 * - 输入框、文本域、可编辑区域、Select 菜单打开时不响应（§11.2「输入框内不响应单键快捷键」）；
 * - 带修饰键（⌘ / Ctrl / Alt）不响应，避免和浏览器 / Cmd-K 冲突；
 * - 到首尾不循环，交给调用方决定是否翻页。
 */
export function useRecordStepper<K extends string | number>(options: {
  enabled: boolean
  keys: readonly K[]
  current: K | null
  onChange: (next: K) => void
  onBoundary?: (direction: 'next' | 'prev') => void
}) {
  const ref = useRef(options)
  useLayoutEffect(() => {
    ref.current = options
  })

  useEffect(() => {
    if (!options.enabled) return
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return
      const key = event.key.toLowerCase()
      if (key !== 'j' && key !== 'k') return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName))) return
      if (document.querySelector('[role="listbox"]')) return
      const { keys, current, onChange, onBoundary } = ref.current
      if (keys.length === 0) return
      const index = current == null ? -1 : keys.indexOf(current)
      const nextIndex = key === 'j' ? index + 1 : index - 1
      event.preventDefault()
      if (nextIndex < 0) return onBoundary?.('prev')
      if (nextIndex >= keys.length) return onBoundary?.('next')
      const next = keys[nextIndex]!
      // 先同步记下新位置：连按 J / K 时下一次按键可能早于重渲染
      ref.current = { ...ref.current, current: next }
      onChange(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [options.enabled])
}
