/**
 * Debug 预览运行期纯守卫（无 DOM / 无网络），供 adapter 与 Node 单测共用。
 */

export type PreviewStreamEndFlags = {
  aborted: boolean
  completed: boolean
  errored: boolean
}

/**
 * 流正常读完后的收尾：已有 DONE / ERROR / abort 则不再改写；
 * 对端提前关连接且无 DONE → interrupted（不伪造 completed）。
 */
export function previewStreamEndBoundary(
  flags: PreviewStreamEndFlags,
): 'interrupted' | null {
  if (flags.aborted || flags.completed || flags.errored) return null
  return 'interrupted'
}

/** MODEL_ENTRY 错误只清「发起该请求的模式」入口；不得误清另一模式当前选择。 */
export function shouldClearUiModelEntryOnUnavailable(
  snapshotMode: 'CLI' | 'KEY',
  currentMode: 'CLI' | 'KEY',
): boolean {
  return snapshotMode === currentMode
}
