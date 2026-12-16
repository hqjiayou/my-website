import { useState } from 'react'

/**
 * 弹窗草稿是否被改过（V4 FE-4d）：草稿从 null 变为非 null 时记下快照，之后与快照做结构比较；
 * 草稿关回 null 即清快照。用于 `<FormDialog dirty>`。
 * 快照在渲染期按"上一轮状态"调整（React 推荐的派生 state 写法），不在 effect 里 setState。
 */
export function useDraftDirty<T>(draft: T | null): boolean {
  const [baseline, setBaseline] = useState<{ value: T } | null>(null)
  if (draft == null) {
    if (baseline !== null) setBaseline(null)
  } else if (baseline === null) {
    setBaseline({ value: draft })
  }
  return draft != null && baseline != null && JSON.stringify(draft) !== JSON.stringify(baseline.value)
}
