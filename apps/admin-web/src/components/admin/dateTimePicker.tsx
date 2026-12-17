import { CalendarClock, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { registerModalLayer } from '@/components/admin/modalLayer'
import { Select } from '@/components/admin/select'
import { v5FieldClass, v5GhostButtonClass, v5PrimaryButtonClass, v5XsGhostButtonClass } from '@/components/admin/v5Controls'
import { cn } from '@/lib/cn'

/** 本地时间 'YYYY-MM-DDTHH:mm'（与原 datetime-local 取值格式一致），空串＝未设置。 */
export type LocalDateTimeValue = string

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function toLocalDateTimeValue(date: Date): LocalDateTimeValue {
  return (
    date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  )
}

function parseValue(value: LocalDateTimeValue): Date | null {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

const MINUTES = [0, 15, 30, 45]

/**
 * V5 日期时间选择器（DESIGN_SYSTEM v5 §4 控件）：替代原生 datetime-local。
 * 触发器与 v5 输入框同高同边框；弹层在触发器下方就地展开（不用绝对定位，避免被对话框滚动区裁切），含月历（周一起）、时 / 分选择、快捷预设（7 / 30 / 90 天后）与清除。
 * 弹层登记进 modalLayer 栈：Esc 只关弹层（不连带外层对话框），焦点回触发器；点外部关闭；早于 min 的日期禁用。
 */
export function DateTimePicker(props: {
  value: LocalDateTimeValue
  onChange: (value: LocalDateTimeValue) => void
  placeholder?: string
  min?: Date
  presetsDays?: number[]
  disabled?: boolean
  id?: string
  testId?: string
  'aria-label'?: string
}) {
  const { t, i18n } = useTranslation('common')
  const { value, onChange, min, presetsDays = [7, 30, 90], disabled } = props
  const selected = parseValue(value)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState(() => {
    const base = selected ?? new Date()
    return new Date(base.getFullYear(), base.getMonth(), 1)
  })
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  // 弹层入栈：Esc 只关本弹层（不连带外层 FormDialog），Tab 约束在弹层内；关闭后焦点回触发器。
  useEffect(() => {
    if (!open) return
    const panel = panelRef.current
    const release = registerModalLayer({
      panel,
      lockScroll: false,
      onEscape: () => {
        setOpen(false)
        triggerRef.current?.focus()
      },
    })
    panel?.querySelector<HTMLButtonElement>('[data-focus-day="true"]')?.focus()
    return release
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node
      // 时 / 分的 V5 Select 菜单 portal 到 body，点选项不算点到弹层外
      if (target instanceof Element && target.closest('.admin-v4-select-menu')) return
      if (rootRef.current && !rootRef.current.contains(target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const locale = i18n.language || 'zh-CN'
  const monthTitle = useMemo(
    () => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(view),
    [locale, view],
  )
  const weekdays = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: 'narrow' })
    // 2024-01-01 是周一
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 1 + i)))
  }, [locale])
  const display = selected
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(selected)
    : ''

  const days = useMemo(() => {
    const offset = (view.getDay() + 6) % 7
    return Array.from({ length: 42 }, (_, i) => new Date(view.getFullYear(), view.getMonth(), 1 - offset + i))
  }, [view])
  const minDay = min ? new Date(min.getFullYear(), min.getMonth(), min.getDate()) : null
  const today = new Date()
  // §11.2 方向键：日历网格 ←→ ±1 天、↑↓ ±1 周、Home/End 到本周首尾、PageUp/PageDown 上 / 下月。
  // 只有「焦点日」可 Tab 进入（roving tabindex），移动后焦点跟随；早于 min 的日子跳过。
  const [focusDay, setFocusDay] = useState<Date | null>(null)
  const pendingFocusRef = useRef(false)
  const tabDay = (() => {
    const candidate = focusDay ?? selected ?? today
    const day = new Date(candidate.getFullYear(), candidate.getMonth(), candidate.getDate())
    if (minDay && day < minDay) return minDay
    return day
  })()

  useEffect(() => {
    if (!pendingFocusRef.current) return
    pendingFocusRef.current = false
    panelRef.current?.querySelector<HTMLButtonElement>('[data-focus-day="true"]')?.focus()
  })

  function moveFocus(from: Date, deltaDays: number) {
    const next = new Date(from.getFullYear(), from.getMonth(), from.getDate() + deltaDays)
    if (minDay && next < minDay) return
    setFocusDay(next)
    if (next.getMonth() !== view.getMonth() || next.getFullYear() !== view.getFullYear()) {
      setView(new Date(next.getFullYear(), next.getMonth(), 1))
    }
    pendingFocusRef.current = true
  }

  function onGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement
    if (target.getAttribute('role') !== 'gridcell') return
    const from = tabDay
    const weekdayIndex = (from.getDay() + 6) % 7
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -weekdayIndex,
      End: 6 - weekdayIndex,
    }
    if (event.key in moves) {
      event.preventDefault()
      moveFocus(from, moves[event.key])
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault()
      const dir = event.key === 'PageUp' ? -1 : 1
      const next = new Date(from.getFullYear(), from.getMonth() + dir, 1)
      const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
      next.setDate(Math.min(from.getDate(), last))
      moveFocus(from, Math.round((next.getTime() - from.getTime()) / 86400000))
    }
  }

  function openPanel() {
    const base = selected ?? new Date()
    setView(new Date(base.getFullYear(), base.getMonth(), 1))
    setFocusDay(null)
    setOpen(true)
  }

  function emit(date: Date) {
    onChange(toLocalDateTimeValue(date))
  }

  function pickDay(day: Date) {
    const next = new Date(day)
    next.setHours(selected ? selected.getHours() : 23, selected ? selected.getMinutes() : 45, 0, 0)
    emit(next)
  }

  function setTime(hours: number, minutes: number) {
    const base = selected ?? new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const next = new Date(base)
    next.setHours(hours, minutes, 0, 0)
    emit(next)
  }

  function preset(daysAhead: number) {
    const next = new Date()
    next.setDate(next.getDate() + daysAhead)
    next.setHours(23, 45, 0, 0)
    emit(next)
    setView(new Date(next.getFullYear(), next.getMonth(), 1))
  }

  return (
    <div
      ref={rootRef}
      className="relative"
      data-testid={props.testId}
    >
      <div className="relative">
        <button
          ref={triggerRef}
          type="button"
          id={props.id}
          aria-label={props['aria-label']}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          disabled={disabled}
          className={cn(v5FieldClass, 'flex w-full items-center gap-2 pr-8 text-left')}
          onClick={() => (open ? setOpen(false) : openPanel())}
        >
          <CalendarClock className="size-3.5 shrink-0 text-v5-tertiary" aria-hidden />
          <span className={cn('min-w-0 flex-1 truncate', !display && 'text-v5-tertiary')} data-testid="datetime-value">
            {display || props.placeholder || t('dateTimePicker.placeholder')}
          </span>
        </button>
        {value && !disabled ? (
          <button
            type="button"
            aria-label={t('dateTimePicker.clear')}
            className={cn(v5XsGhostButtonClass, 'absolute top-1/2 right-1 -translate-y-1/2 px-1')}
            onClick={() => onChange('')}
          >
            <X className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>

      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={t('dateTimePicker.dialog')}
          className="mt-1 w-full max-w-72 rounded-v5-md border border-v5-border bg-v5-elevated p-3 shadow-v5-pop"
        >
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              className={cn(v5GhostButtonClass, 'size-v5-md px-0')}
              aria-label={t('dateTimePicker.prevMonth')}
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <span className="text-v5-base font-medium text-v5-text" aria-live="polite">
              {monthTitle}
            </span>
            <button
              type="button"
              className={cn(v5GhostButtonClass, 'size-v5-md px-0')}
              aria-label={t('dateTimePicker.nextMonth')}
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center" role="grid" onKeyDown={onGridKeyDown}>
            {weekdays.map((d, i) => (
              <span key={i} className="py-1 text-v5-label text-v5-tertiary">
                {d}
              </span>
            ))}
            {days.map((day) => {
              const outside = day.getMonth() !== view.getMonth()
              const isSelected = selected ? sameDay(day, selected) : false
              const isToday = sameDay(day, today)
              const blocked = minDay ? day < minDay : false
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  role="gridcell"
                  aria-selected={isSelected}
                  data-today={isToday || undefined}
                  aria-label={day.toLocaleDateString(locale)}
                  disabled={blocked}
                  tabIndex={sameDay(day, tabDay) ? 0 : -1}
                  data-focus-day={sameDay(day, tabDay) || undefined}
                  onClick={() => pickDay(day)}
                  className={cn(
                    'h-v5-sm rounded-v5-sm text-v5-sm transition-colors duration-[120ms] hover:bg-v5-hover disabled:cursor-not-allowed disabled:text-v5-disabled disabled:hover:bg-transparent',
                    outside ? 'text-v5-tertiary' : 'text-v5-text',
                    isToday && !isSelected && 'font-semibold text-v5-accent',
                    isSelected && 'bg-v5-primary text-v5-primary-fg hover:bg-v5-primary',
                  )}
                >
                  {day.getDate()}
                </button>
              )
            })}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="text-v5-sm text-v5-secondary">{t('dateTimePicker.time')}</span>
            <Select
              aria-label={t('dateTimePicker.hour')}
              className={cn(v5FieldClass, 'flex-1')}
              value={selected ? selected.getHours() : 23}
              onChange={(event) => setTime(Number(event.target.value), selected ? selected.getMinutes() : 45)}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {pad(h)}
                </option>
              ))}
            </Select>
            <span className="text-v5-secondary">:</span>
            <Select
              aria-label={t('dateTimePicker.minute')}
              className={cn(v5FieldClass, 'flex-1')}
              value={selected ? selected.getMinutes() - (selected.getMinutes() % 15) : 45}
              onChange={(event) => setTime(selected ? selected.getHours() : 23, Number(event.target.value))}
            >
              {MINUTES.map((m) => (
                <option key={m} value={m}>
                  {pad(m)}
                </option>
              ))}
            </Select>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-v5-border pt-3">
            {presetsDays.map((d) => (
              <button key={d} type="button" className={v5XsGhostButtonClass} onClick={() => preset(d)}>
                {t('dateTimePicker.inDays', { count: d })}
              </button>
            ))}
            <button type="button" className={cn(v5PrimaryButtonClass, 'ml-auto')} onClick={() => setOpen(false)}>
              {t('dateTimePicker.done')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
