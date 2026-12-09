import {
  Group,
  Panel,
  Separator,
  type GroupProps,
  type PanelProps,
  type SeparatorProps,
} from 'react-resizable-panels'

import { cn } from '@/lib/cn'

/** Debug / Prompt 分栏唯一封装，避免页面双栈多套 resize 库。 */
export function WorkspaceSplitGroup({ className, ...props }: GroupProps) {
  return <Group className={cn('min-h-0 min-w-0', className)} {...props} />
}

export function WorkspaceSplitPanel({ className, ...props }: PanelProps) {
  return <Panel className={cn('min-h-0 min-w-0', className)} {...props} />
}

export function WorkspaceSplitSeparator({ className, ...props }: SeparatorProps) {
  return (
    <Separator
      className={cn(
        'w-px bg-[rgb(var(--border-subtle))] outline-none transition data-[separator=hover]:bg-primary/40 data-[separator=active]:bg-primary/55',
        className,
      )}
      {...props}
    />
  )
}
