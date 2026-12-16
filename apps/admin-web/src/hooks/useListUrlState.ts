import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

const PAGE = 'page'
const SIZE = 'size'

/**
 * V5 列表模板（DESIGN_SYSTEM v5 §11.7）：筛选、搜索、分页全部同步到 URL（?q=&status=&page=&size=）。
 * - 刷新、后退、分享链接都能还原；
 * - 任一筛选变化页码回到 1；
 * - 用 replace 写 URL，输入时不刷历史记录。
 */
export function useListUrlState<K extends string>(keys: readonly K[], options: { defaultPageSize?: number } = {}) {
  const [params, setParams] = useSearchParams()
  const defaultPageSize = options.defaultPageSize ?? 20

  const values = useMemo(() => {
    const out = {} as Record<K, string>
    for (const key of keys) out[key] = params.get(key) ?? ''
    return out
    // keys 是常量数组
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  const page = Math.max(1, Number(params.get(PAGE)) || 1)
  const pageSize = Math.max(1, Number(params.get(SIZE)) || defaultPageSize)

  const update = useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          mutate(next)
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )

  const setValue = useCallback(
    (key: K, value: string) =>
      update((next) => {
        if (value) next.set(key, value)
        else next.delete(key)
        next.delete(PAGE)
      }),
    [update],
  )

  const setPage = useCallback(
    (value: number) =>
      update((next) => {
        if (value > 1) next.set(PAGE, String(value))
        else next.delete(PAGE)
      }),
    [update],
  )

  const setPageSize = useCallback(
    (value: number) =>
      update((next) => {
        if (value !== defaultPageSize) next.set(SIZE, String(value))
        else next.delete(SIZE)
        next.delete(PAGE)
      }),
    [update, defaultPageSize],
  )

  const reset = useCallback(
    () =>
      update((next) => {
        for (const key of keys) next.delete(key)
        next.delete(PAGE)
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [update],
  )

  const hasFilters = keys.some((key) => values[key] !== '')

  return { values, setValue, page, pageSize, setPage, setPageSize, reset, hasFilters }
}

/** 客户端分页：按 URL 里的 page/size 切片，页码越界时夹到最后一页。 */
export function paginate<T>(items: T[], page: number, pageSize: number) {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * pageSize
  return { page: safePage, items: items.slice(start, start + pageSize), total: items.length }
}
