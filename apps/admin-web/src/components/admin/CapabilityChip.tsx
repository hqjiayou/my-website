import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'

export type CapabilityChipTone = 'active' | 'neutral' | 'warning'

export interface CapabilityChipItem {
  id: string
  label: string
  icon?: ReactNode
  tone?: CapabilityChipTone
  mono?: boolean
}

const TONE_DOT: Record<CapabilityChipTone, string> = {
  active: 'bg-success',
  warning: 'bg-warning',
  neutral: 'bg-admin-muted',
}

/**
 * V5 能力芯片（§8 CapabilityChip）：统一 6px 圆角、24px 紧凑行高、可选图标与状态点。
 */
export function CapabilityChip({
  label,
  icon,
  tone,
  mono = false,
  onClick,
  className,
}: {
  label: string
  icon?: ReactNode
  tone?: CapabilityChipTone
  mono?: boolean
  onClick?: () => void
  className?: string
}) {
  const base = cn(
    'inline-flex max-w-[12rem] items-center gap-1 rounded-v5-sm border px-1.5 py-0.5 text-v5-label',
    tone === 'warning'
      ? 'border-warning/40 bg-warning-muted text-warning-emphasis'
      : 'border-admin bg-admin-surface-muted text-admin',
    mono && 'font-mono',
    onClick && 'admin-focus-ring cursor-pointer transition hover:bg-admin-surface',
    className,
  )

  const content = (
    <>
      {tone ? <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', TONE_DOT[tone])} aria-hidden /> : null}
      {icon ? <span className="shrink-0 text-admin-muted" aria-hidden>{icon}</span> : null}
      <span className="min-w-0 truncate">{label}</span>
    </>
  )

  if (onClick) {
    return (
      <button type="button" className={base} title={label} onClick={onClick}>
        {content}
      </button>
    )
  }
  return (
    <span className={base} title={label}>
      {content}
    </span>
  )
}

export function CapabilityChipGroup({
  items,
  maxVisible = 4,
  moreLabel,
  testId,
  className,
}: {
  items: CapabilityChipItem[]
  maxVisible?: number
  moreLabel: (overflow: number) => string
  testId?: string
  className?: string
}) {
  if (items.length === 0) return null
  const visible = items.slice(0, maxVisible)
  const overflow = items.length - visible.length
  return (
    <span className={cn('flex flex-wrap items-center gap-1', className)} data-testid={testId}>
      {visible.map((item) => (
        <CapabilityChip
          key={item.id}
          label={item.label}
          icon={item.icon}
          tone={item.tone}
          mono={item.mono}
        />
      ))}
      {overflow > 0 ? (
        <span className="inline-flex items-center rounded-v5-sm border border-admin-subtle px-1.5 py-0.5 text-v5-label tabular-nums text-admin-muted">
          {moreLabel(overflow)}
        </span>
      ) : null}
    </span>
  )
}
