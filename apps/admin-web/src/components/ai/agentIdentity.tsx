/**
 * V6 身份元素（墨与脉搏）：书脊 / 脉搏。
 * 颜色主权法则：chrome 永远是墨，彩色只属于 Agent 本体与状态。
 * 身份色 12 环 OKLCH（色相 15+30k，k 由 agent id 哈希）；状态覆写：阻塞琥珀、错误红。
 * 面积配额：书脊 3px、脉搏点 8px，禁止大面积填充、禁止进正文。
 */
import type { CSSProperties } from 'react'

import { agentHue } from '@/lib/agentHue'
import { cn } from '@/lib/cn'

export type AgentIdentityState = 'live' | 'draft' | 'disabled' | 'blocked' | 'error'
export type AgentPulseState = 'running' | 'awaiting' | 'blocked' | 'error' | 'idle'

function identityColor(agentId: number, state: AgentIdentityState | AgentPulseState): string {
  if (state === 'blocked' || state === 'awaiting') return 'oklch(0.68 0.13 75)'
  if (state === 'error') return 'oklch(0.60 0.16 25)'
  // 亮暗共用中间值：L 0.62 在白底与深底均 ≥3:1（非文字图形标准）；内核算式定版后拆亮暗双值。
  return `oklch(0.62 0.13 ${agentHue(agentId)})`
}

interface AgentSpineProps {
  agentId: number
  state?: AgentIdentityState
  className?: string
}

/** 书脊：3px 竖条贯通全高，左缘直角。实=线上、虚=草稿、空心=停用。 */
export function AgentSpine({ agentId, state = 'live', className }: AgentSpineProps) {
  const color = identityColor(agentId, state)
  const style: CSSProperties =
    state === 'draft'
      ? {
          backgroundImage: `repeating-linear-gradient(180deg, ${color} 0 4px, transparent 4px 7px)`,
          opacity: 0.55,
        }
      : state === 'disabled'
        ? { boxShadow: `inset 0 0 0 1px ${color}`, opacity: 0.5 }
        : { backgroundColor: color }
  return (
    <span
      aria-hidden
      data-agent-spine={state}
      className={cn('w-[3px] flex-none self-stretch', className)}
      style={style}
    />
  )
}

interface AgentPulseProps {
  agentId: number
  state?: AgentPulseState
  className?: string
}

/** 脉搏：8px 状态点 + 呼吸环。running 呼吸、awaiting 双闪、blocked/error 静止、idle 无环。 */
export function AgentPulse({ agentId, state = 'idle', className }: AgentPulseProps) {
  const color = identityColor(agentId, state)
  return (
    <span
      aria-hidden
      data-agent-pulse={state}
      className={cn('relative inline-flex size-2 flex-none', className)}
    >
      {(state === 'running' || state === 'awaiting') && (
        <span
          className={cn(
            'absolute inset-0 rounded-full',
            state === 'running' ? 'agent-pulse-ring' : 'agent-pulse-ring-fast',
          )}
          style={{ backgroundColor: color }}
        />
      )}
      <span className="relative size-2 rounded-full" style={{ backgroundColor: color }} />
    </span>
  )
}
