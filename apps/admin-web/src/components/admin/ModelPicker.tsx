import { Check, ChevronDown, Cpu, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { cn } from '@/lib/cn'
import type { AiModelEntry } from '@/types/ai'
import { inferModelProvider, modelIdFromSpec, type ModelProviderId } from '@/utils/modelSpec'

export function ModelProviderIcon({
  provider,
  spec,
  className = 'h-3.5 w-3.5 shrink-0',
}: {
  provider?: ModelProviderId
  spec?: string | null
  className?: string
}) {
  const id = provider ?? inferModelProvider(spec)
  const common = {
    className,
    viewBox: '0 0 16 16',
    fill: 'none',
    'aria-hidden': true as const,
    'data-provider': id,
  }
  switch (id) {
    case 'openai':
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4" />
          <path d="M5.2 6.4 8 4.8l2.8 1.6v3.2L8 11.2 5.2 9.6V6.4Z" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      )
    case 'anthropic':
      return (
        <svg {...common}>
          <path
            d="M4.2 12.5 7.4 3.5h1.2l3.2 9M5.5 9.5h5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'google':
      return (
        <svg {...common}>
          <path
            d="M8 2.2 9.6 6.4 13.8 8 9.6 9.6 8 13.8 6.4 9.6 2.2 8 6.4 6.4 8 2.2Z"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'deepseek':
      return (
        <svg {...common}>
          <path
            d="M3 9.5c1.2-3.2 4.2-5 7.8-4.5 1.1.2 1.9.8 2.2 1.7-.9.3-1.8.2-2.6-.2-.2 2.4-2 4.5-4.7 4.5-1.1 0-2-.5-2.7-1.5Z"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
        </svg>
      )
    case 'xai':
      return (
        <svg {...common}>
          <path
            d="M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      )
    case 'qwen':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="10" height="10" rx="2.5" stroke="currentColor" strokeWidth="1.4" />
          <path d="M8.5 8.5 12 12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      )
    default:
      return <Cpu className={className} aria-hidden data-provider="generic" />
  }
}

export function ModelPickerCapsule({
  mode,
  label,
  modelSpec,
  detail,
  empty = false,
}: {
  mode: string
  label: string
  modelSpec?: string | null
  detail?: string
  empty?: boolean
}) {
  return (
    <span
      className={cn(
        'inline-flex h-v5-sm min-w-0 max-w-full items-center gap-1.5 rounded-v5-sm border px-2 text-v5-sm',
        empty
          ? 'border-admin-subtle bg-admin-surface-muted/50 text-admin-muted'
          : 'border-admin bg-admin-surface-muted text-admin',
      )}
      data-testid={`model-capsule-${mode.toLowerCase()}`}
    >
      <span className="shrink-0 text-v5-label font-semibold uppercase tracking-[0.04em] text-admin-muted">
        {mode}
      </span>
      {!empty ? <ModelProviderIcon spec={modelSpec} className="h-3.5 w-3.5 shrink-0 text-admin" /> : null}
      <span className="min-w-0 truncate font-medium">{label}</span>
      {detail ? <span className="hidden min-w-0 truncate font-mono text-v5-label text-admin-muted sm:inline">{detail}</span> : null}
    </span>
  )
}

/**
 * V5 模型选择器（§8 ModelPicker）：28px/6px 触发按钮 + 可搜索弹层（Esc / 上下方向键 / Enter）。
 * 只展示已有模型条目；修改模型链通过 onManage 进入模型抽屉或 onSelect 回调。
 */
export function ModelPicker({
  entries,
  activeEntryIds,
  triggerLabel,
  searchPlaceholder,
  emptyLabel,
  manageLabel,
  manageHint,
  onSelect,
  onManage,
  disabled = false,
}: {
  entries: AiModelEntry[]
  activeEntryIds: number[]
  triggerLabel: string
  searchPlaceholder: string
  emptyLabel: string
  manageLabel?: string
  manageHint?: string
  onSelect?: (entry: AiModelEntry) => void
  onManage?: () => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [highlightIndex, setHighlightIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const activeSet = useMemo(() => new Set(activeEntryIds), [activeEntryIds])
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const enabled = entries.filter((e) => e.enabled)
    if (!q) return enabled
    return enabled.filter((e) => {
      const provider = inferModelProvider(e.modelSpec)
      return (
        e.displayName.toLowerCase().includes(q) ||
        e.modelSpec.toLowerCase().includes(q) ||
        provider.includes(q) ||
        e.mode.toLowerCase().includes(q)
      )
    })
  }, [entries, query])

  useEffect(() => {
    if (!open) return
    inputRef.current?.focus()
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const safeIndex = filtered.length === 0 ? -1 : Math.min(highlightIndex, filtered.length - 1)

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (filtered.length > 0) setHighlightIndex((i) => (i + 1) % filtered.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (filtered.length > 0) setHighlightIndex((i) => (i - 1 + filtered.length) % filtered.length)
    } else if (event.key === 'Enter' && safeIndex >= 0) {
      event.preventDefault()
      const chosen = filtered[safeIndex]
      if (chosen && onSelect && !disabled) {
        onSelect(chosen)
        setOpen(false)
      }
    }
  }

  return (
    <div ref={rootRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        data-testid="studio-model-picker-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        className="admin-focus-ring inline-flex min-h-11 items-center gap-1 rounded-v5-sm border border-admin bg-admin-surface px-2 text-v5-sm font-medium text-admin transition hover:bg-admin-surface-muted disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-v5-sm"
        onClick={() => {
          setOpen((v) => !v)
          setQuery('')
          setHighlightIndex(0)
        }}
      >
        <span>{triggerLabel}</span>
        <ChevronDown className="h-3.5 w-3.5 text-admin-muted" aria-hidden />
      </button>

      {open ? (
        <div
          data-testid="studio-model-picker-popover"
          className="absolute right-0 top-full z-30 mt-1.5 w-72 overflow-hidden rounded-v5-md border border-admin bg-admin-surface shadow-lg"
          onKeyDown={handleKeyDown}
        >
          <div className="border-b border-admin-subtle p-2">
            <label className="relative block">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-admin-muted"
                aria-hidden
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setHighlightIndex(0)
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="admin-focus-ring h-v5-sm w-full rounded-v5-sm border border-admin bg-admin-surface pr-2 pl-8 text-v5-sm text-admin placeholder:text-admin-muted"
              />
            </label>
          </div>

          <ul
            role="listbox"
            aria-label={triggerLabel}
            className="max-h-60 overflow-y-auto p-1"
          >
            {filtered.length === 0 ? (
              <li className="px-2.5 py-3 text-center text-v5-sm text-admin-muted">{emptyLabel}</li>
            ) : (
              filtered.map((entry, idx) => {
                const isActive = activeSet.has(entry.id)
                const isHighlighted = idx === safeIndex
                return (
                  <li key={entry.id} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      className={cn(
                        'flex w-full items-center gap-2 rounded-v5-sm px-2 py-1.5 text-left text-v5-sm transition',
                        isHighlighted ? 'bg-admin-surface-muted text-admin' : 'text-admin hover:bg-admin-surface-muted/70',
                      )}
                      onMouseEnter={() => setHighlightIndex(idx)}
                      disabled={!onSelect || disabled}
                      onClick={() => {
                        if (!onSelect || disabled) return
                        onSelect(entry)
                        setOpen(false)
                      }}
                    >
                      <ModelProviderIcon spec={entry.modelSpec} className="h-3.5 w-3.5 shrink-0 text-admin" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-admin">{entry.displayName}</span>
                        <span className="block truncate font-mono text-v5-label text-admin-muted">
                          {entry.mode} · {modelIdFromSpec(entry.modelSpec)}
                        </span>
                      </span>
                      {isActive ? <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden /> : null}
                    </button>
                  </li>
                )
              })
            )}
          </ul>

          {onManage && manageLabel ? (
            <div className="border-t border-admin-subtle p-1">
              {manageHint ? (
                <p className="px-2 pt-1 pb-0.5 text-v5-label text-admin-muted">{manageHint}</p>
              ) : null}
              <button
                type="button"
                className="admin-focus-ring flex w-full items-center justify-between rounded-v5-sm px-2 py-1.5 text-v5-sm font-medium text-primary hover:bg-admin-surface-muted"
                onClick={() => {
                  setOpen(false)
                  onManage()
                }}
              >
                <span>{manageLabel}</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
