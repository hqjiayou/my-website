import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

export interface BulkConfirmTarget<T, A extends string> {
  action: A
  items: T[]
  /** 单行操作（行内菜单触发）：失败时对话框保留并内联报错；批量失败按成功 / 失败计数回报。 */
  single: boolean
}

export interface BulkConfirmResult {
  ok: number
  failed: number
}

/**
 * V5 批量 / 危险操作确认（DESIGN_SYSTEM §11.4 / §11.7）的共享状态：
 * open → ConfirmDialog → confirm 执行；批量用 Promise.allSettled 逐条执行并统计成功 / 失败，
 * 执行中禁止重复提交（pending），单行失败内联报错（error）。页面只负责文案与渲染 ConfirmDialog。
 */
export function useBulkConfirm<T, A extends string>({
  run,
  onDone,
  fallbackError,
}: {
  run: (action: A, item: T) => Promise<unknown>
  onDone?: (result: BulkConfirmResult, target: BulkConfirmTarget<T, A>) => void
  fallbackError: string
}) {
  const [target, setTarget] = useState<BulkConfirmTarget<T, A> | null>(null)
  const [error, setError] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: async (current: BulkConfirmTarget<T, A>): Promise<BulkConfirmResult> => {
      if (current.single) {
        await run(current.action, current.items[0])
        return { ok: 1, failed: 0 }
      }
      const results = await Promise.allSettled(current.items.map((item) => run(current.action, item)))
      return {
        ok: results.filter((r) => r.status === 'fulfilled').length,
        failed: results.filter((r) => r.status === 'rejected').length,
      }
    },
    onSuccess: (result, current) => {
      setTarget(null)
      setError(null)
      onDone?.(result, current)
    },
    onError: (err) => setError(err instanceof Error ? err.message : fallbackError),
  })

  return {
    target,
    error,
    pending: mutation.isPending,
    open(action: A, items: T[], single = false) {
      setError(null)
      setTarget({ action, items, single })
    },
    close() {
      if (!mutation.isPending) setTarget(null)
    },
    confirm() {
      if (target && !mutation.isPending) mutation.mutate(target)
    },
  }
}
