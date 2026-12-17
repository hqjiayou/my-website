import { createContext, useContext, useId, useLayoutEffect } from 'react'

/**
 * 弹窗内的表单组件向包裹它的 FormDialog 上报"草稿已修改"（V5 复审 N1）。
 * 用户 / 角色的新建、编辑、分配弹窗把整页表单嵌在 FormDialog 里，草稿状态在子组件内部，
 * 由子组件调用 `useReportFormDialogDirty(dirty)`，FormDialog 据此在 Esc / 遮罩 / 关闭时先确认。
 */
export const FormDialogDirtyContext = createContext<((key: string, dirty: boolean) => void) | null>(null)
export const FormDialogIsDirtyContext = createContext<boolean>(false)

export function useFormDialogIsDirty(): boolean {
  return useContext(FormDialogIsDirtyContext)
}

export function useReportFormDialogDirty(dirty: boolean) {
  const report = useContext(FormDialogDirtyContext)
  const key = useId()
  // layout effect：在浏览器处理下一次按键之前完成上报
  useLayoutEffect(() => {
    report?.(key, dirty)
    return () => report?.(key, false)
  }, [report, key, dirty])
}
