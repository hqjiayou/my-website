import { Check, ChevronDown } from 'lucide-react'
import {
  Children,
  forwardRef,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'

import { cn } from '@/lib/cn'

/**
 * V4 下拉选择：替代原生 <Select>（原生展开列表是系统样式，无法套 V4）。
 * 兼容 <Select> 的常用写法：<option> 子节点、value / defaultValue、onChange(event.target.value)、
 * react-hook-form 的 register()（name / onBlur / ref）、disabled、id、aria-*、className。
 * 触发器沿用传入的字段 class（adminFieldClass / adminFilterFieldClass 等）；菜单 portal 到 body。
 */

type OptionItem = {
  value: string
  label: string
  disabled: boolean
}

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

function collectOptions(children: ReactNode, out: OptionItem[] = []): OptionItem[] {
  Children.forEach(children, (child) => {
    if (!isValidElement<Record<string, unknown>>(child)) return
    if (child.type === 'option') {
      const props = child.props as { value?: string | number; children?: ReactNode; disabled?: boolean }
      const label = textOf(props.children)
      out.push({
        value: props.value == null ? label : String(props.value),
        label,
        disabled: Boolean(props.disabled),
      })
      return
    }
    const props = child.props as { children?: ReactNode }
    if (props.children != null) collectOptions(props.children, out)
  })
  return out
}

export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'multiple' | 'size'> & {
  children?: ReactNode
}

export const Select = forwardRef<HTMLButtonElement, SelectProps>(function Select(
  {
    children,
    value,
    defaultValue,
    onChange,
    onBlur,
    name,
    id,
    disabled,
    className,
    required,
    title,
    style,
    ...rest
  },
  ref,
) {
  const options = useMemo(() => collectOptions(children), [children])
  const [innerValue, setInnerValue] = useState(() =>
    defaultValue == null ? (options[0]?.value ?? '') : String(defaultValue),
  )
  const current = value == null ? innerValue : String(value)
  const selectedIndex = options.findIndex((option) => option.value === current)
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined

  const [open, setOpen] = useState(false)

  // 弹窗 / 抽屉 / 日期弹层的 Esc 在 document 捕获阶段由 modalLayer 处理，Select 自身的 onKeyDown 收不到；
  // 菜单打开时在 window 捕获阶段先拦下 Esc，只关菜单，不连带关掉外层（如日期弹层）。
  useEffect(() => {
    if (!open) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])
  const [activeIndex, setActiveIndex] = useState(-1)
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({})
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const typeahead = useRef({ text: '', at: 0 })
  const listId = useId()

  useImperativeHandle(ref, () => triggerRef.current as HTMLButtonElement)

  const enabledIndexes = useCallback(
    () => options.map((option, index) => (option.disabled ? -1 : index)).filter((index) => index >= 0),
    [options],
  )

  const place = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const gap = 4
    const maxHeight = 280
    const below = window.innerHeight - rect.bottom - gap - 8
    const above = rect.top - gap - 8
    const openUp = below < Math.min(maxHeight, options.length * 28 + 8) && above > below
    const next: CSSProperties = {
      position: 'fixed',
      left: Math.max(8, Math.min(rect.left, window.innerWidth - Math.max(rect.width, 160) - 8)),
      minWidth: rect.width,
      maxWidth: Math.max(rect.width, Math.min(360, window.innerWidth - 16)),
      maxHeight: Math.max(120, Math.min(maxHeight, openUp ? above : below)),
      zIndex: 1000,
    }
    if (openUp) next.bottom = window.innerHeight - rect.top + gap
    else next.top = rect.bottom + gap
    setMenuStyle(next)
  }, [options.length])

  useLayoutEffect(() => {
    if (open) place()
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const onScroll = (event: Event) => {
      if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) return
      place()
    }
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    document.addEventListener('pointerdown', onPointer, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('pointerdown', onPointer, true)
    }
  }, [open, place])

  useEffect(() => {
    if (!open || activeIndex < 0) return
    const el = menuRef.current?.querySelector<HTMLElement>('[data-index="' + activeIndex + '"]')
    el?.scrollIntoView({ block: 'nearest' })
  }, [open, activeIndex])

  function openMenu(direction?: 1 | -1) {
    if (disabled) return
    const enabled = enabledIndexes()
    let start = selectedIndex >= 0 && !options[selectedIndex]?.disabled ? selectedIndex : (enabled[0] ?? -1)
    if (direction && selectedIndex < 0) start = direction === 1 ? (enabled[0] ?? -1) : (enabled[enabled.length - 1] ?? -1)
    setActiveIndex(start)
    setOpen(true)
  }

  function emit(nextValue: string) {
    if (value == null) setInnerValue(nextValue)
    if (onChange && nextValue !== current) {
      const target = { value: nextValue, name: name ?? '' } as unknown as HTMLSelectElement
      onChange({ target, currentTarget: target } as ChangeEvent<HTMLSelectElement>)
    }
  }

  function choose(index: number) {
    const option = options[index]
    if (!option || option.disabled) return
    emit(option.value)
    setOpen(false)
    triggerRef.current?.focus()
  }

  function move(step: 1 | -1) {
    const enabled = enabledIndexes()
    if (enabled.length === 0) return
    const pos = enabled.indexOf(activeIndex)
    const nextPos = pos < 0 ? (step === 1 ? 0 : enabled.length - 1) : Math.min(enabled.length - 1, Math.max(0, pos + step))
    setActiveIndex(enabled[nextPos] ?? -1)
  }

  function jump(edge: 'first' | 'last') {
    const enabled = enabledIndexes()
    setActiveIndex((edge === 'first' ? enabled[0] : enabled[enabled.length - 1]) ?? -1)
  }

  function typeaheadMatch(char: string) {
    const now = Date.now()
    const state = typeahead.current
    state.text = now - state.at > 600 ? char : state.text + char
    state.at = now
    const needle = state.text.toLowerCase()
    const found = options.findIndex((option) => !option.disabled && option.label.trim().toLowerCase().startsWith(needle))
    if (found < 0) return
    if (open) setActiveIndex(found)
    else emit(options[found]!.value)
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return
    const key = event.key
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        event.preventDefault()
        openMenu(key === 'ArrowUp' ? -1 : 1)
        return
      }
      if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) typeaheadMatch(key)
      return
    }
    switch (key) {
      case 'ArrowDown':
        event.preventDefault()
        move(1)
        break
      case 'ArrowUp':
        event.preventDefault()
        move(-1)
        break
      case 'Home':
        event.preventDefault()
        jump('first')
        break
      case 'End':
        event.preventDefault()
        jump('last')
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        if (activeIndex >= 0) choose(activeIndex)
        break
      case 'Escape':
        // 只关菜单，不让外层 FormDialog / 抽屉的 Esc 一起关掉。
        event.preventDefault()
        event.stopPropagation()
        event.nativeEvent.stopImmediatePropagation()
        setOpen(false)
        break
      case 'Tab':
        if (activeIndex >= 0) choose(activeIndex)
        setOpen(false)
        break
      default:
        if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault()
          typeaheadMatch(key)
        }
    }
  }

  const aria = Object.fromEntries(Object.entries(rest).filter(([key]) => key.startsWith('aria-') || key.startsWith('data-')))

  return (
    <>
      <button
        {...aria}
        ref={triggerRef}
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? listId + '-' + activeIndex : undefined}
        aria-required={required || undefined}
        disabled={disabled}
        title={title}
        style={style}
        data-select=""
        data-value={current}
        className={cn(
          'admin-v4-select inline-flex w-full cursor-pointer border items-center justify-between gap-2 text-left disabled:cursor-not-allowed',
          className,
        )}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
        onBlur={(event) => {
          if (menuRef.current?.contains(event.relatedTarget as Node)) return
          onBlur?.({ target: { value: current, name: name ?? '' }, currentTarget: { value: current, name: name ?? '' } } as unknown as FocusEvent<HTMLSelectElement>)
        }}
      >
        <span className={cn('min-w-0 truncate', selected ? undefined : 'text-v5-tertiary')}>{selected?.label ?? ''}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 text-v5-tertiary transition', open && 'rotate-180')} aria-hidden />
      </button>
      {name ? <input type="hidden" name={name} value={current} disabled={disabled} /> : null}
      {open
        ? createPortal(
            <div
              ref={menuRef}
              id={listId}
              role="listbox"
              aria-label={typeof rest['aria-label'] === 'string' ? rest['aria-label'] : undefined}
              className="admin-v4-select-menu overflow-auto border p-1"
              style={menuStyle}
              onMouseDown={(event) => event.preventDefault()}
            >
              {options.map((option, index) => {
                const isSelected = option.value === current
                return (
                  <div
                    key={option.value + ':' + index}
                    id={listId + '-' + index}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    data-index={index}
                    data-active={index === activeIndex || undefined}
                    className={cn(
                      'flex h-v5-sm cursor-pointer items-center justify-between gap-2 rounded-v5-xs px-2',
                      option.disabled && 'cursor-not-allowed opacity-50',
                    )}
                    onMouseEnter={() => !option.disabled && setActiveIndex(index)}
                    onClick={() => choose(index)}
                  >
                    <span className="min-w-0 truncate">{option.label}</span>
                    {isSelected ? <Check className="h-3 w-3 shrink-0 text-v5-secondary" strokeWidth={2} aria-hidden /> : null}
                  </div>
                )
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  )
})
