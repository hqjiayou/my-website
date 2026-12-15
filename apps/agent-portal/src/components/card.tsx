import type { ReactNode } from 'react'

/**
 * 门户统一卡片：表面色＋边框 token＋面板圆角＋轻阴影。
 * 首页模块与知识库列表共用，各页不再各自拼 rounded/border 散装样式。
 */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-panel border border-border bg-surface p-4 shadow-raised ${className}`}>
      {children}
    </section>
  )
}

export function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold text-foreground">{children}</h2>
      {action}
    </div>
  )
}
