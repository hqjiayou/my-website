import { useCallback, useEffect, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'

const ITEM_SELECTOR = '[role="menuitem"]:not([disabled])'

type UseMenuKeyboardOptions = {
  open: boolean
  onClose: () => void
  /** 菜单容器（内含 role="menuitem" 的项）。 */
  menuRef: RefObject<HTMLElement | null>
  /** 触发钮：Esc 关闭后把焦点还回去。 */
  triggerRef: RefObject<HTMLElement | null>
}

/**
 * 下拉菜单键盘支持（WAI-ARIA menu button 的最小集）：
 * - 打开后把焦点移到第一项；
 * - ↑/↓ 循环移动，Home/End 跳首尾；
 * - Esc 关闭并把焦点还给触发钮；
 * - Tab 关闭（不拦截默认的焦点移动）。
 *
 * 把返回的 onKeyDown 挂在同时包住触发钮与菜单的元素上即可（键盘事件冒泡到它）。
 */
export function useMenuKeyboard({ open, onClose, menuRef, triggerRef }: UseMenuKeyboardOptions) {
  useEffect(() => {
    if (!open) return
    const raf = window.requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLElement>(ITEM_SELECTOR)?.focus()
    })
    return () => window.cancelAnimationFrame(raf)
  }, [open, menuRef])

  return useCallback(
    (event: ReactKeyboardEvent) => {
      if (!open) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
        triggerRef.current?.focus()
        return
      }
      if (event.key === 'Tab') {
        onClose()
        return
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? [])
      if (items.length === 0) return
      event.preventDefault()
      const current = items.indexOf(document.activeElement as HTMLElement)
      let next: number
      if (event.key === 'Home') next = 0
      else if (event.key === 'End') next = items.length - 1
      else if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length
      else next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length
      items[next]?.focus()
    },
    [open, onClose, menuRef, triggerRef],
  )
}
