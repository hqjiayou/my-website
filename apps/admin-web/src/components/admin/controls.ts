/** 系统管理页共用的控件类，跟壳层主题色和密度走（V5 默认密度：控件 28、13px）。 */

const adminFocusRing = 'admin-focus-ring'

const adminFieldChrome =
  'admin-field-chrome h-[var(--admin-control-height)] rounded-[var(--admin-radius-sm)] border border-admin bg-admin-surface px-2.5 text-v5-base text-admin outline-none placeholder:text-admin-muted transition focus:border-primary disabled:cursor-not-allowed disabled:bg-admin-surface-muted disabled:text-admin-muted'

export const adminFieldClass = `w-full ${adminFieldChrome}`

/** textarea 专用：不能套单行控件定高（h-[control-height] 会把多行压成一行，2026-12-18 实机问题）。 */
export const adminTextareaClass = `w-full rounded-[var(--admin-radius-sm)] border border-admin bg-admin-surface px-2.5 py-2 text-v5-base leading-6 text-admin outline-none placeholder:text-admin-muted transition focus:border-primary disabled:cursor-not-allowed disabled:bg-admin-surface-muted disabled:text-admin-muted`

/** 列表筛选：短宽、与按钮同高，避免工具栏视觉臃肿。 */
export const adminFilterFieldClass = `w-36 ${adminFieldChrome}`

export const adminFormActionsClass = 'admin-form-actions mt-4 flex justify-end gap-2'

export const adminPrimaryButtonClass =
  `inline-flex h-[var(--admin-control-height)] items-center justify-center gap-1.5 rounded-[var(--admin-radius-sm)] bg-admin-primary px-3 text-v5-base font-medium leading-5 text-admin-on-primary transition hover:brightness-95 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${adminFocusRing}`

export const adminSecondaryButtonClass =
  `inline-flex h-[var(--admin-control-height)] items-center justify-center gap-1.5 rounded-[var(--admin-radius-sm)] border border-admin bg-admin-surface px-3 text-v5-base font-medium leading-5 text-admin transition hover:bg-admin-surface-muted disabled:cursor-not-allowed disabled:opacity-60 ${adminFocusRing}`

/** 次按钮 sm 档：行内次级操作；与 md 档同一视觉家族。 */
export const adminSecondaryButtonSmClass =
  `inline-flex h-v5-sm items-center justify-center gap-1 rounded-[var(--admin-radius-sm)] border border-admin bg-admin-surface px-2.5 text-v5-sm font-medium text-admin transition hover:bg-admin-surface-muted disabled:cursor-not-allowed disabled:opacity-40 ${adminFocusRing}`

export const adminGhostButtonClass =
  `inline-flex items-center gap-1 rounded-[var(--admin-radius-sm)] border-0 bg-transparent px-2 py-1 text-v5-sm text-admin-muted transition hover:bg-admin-surface-muted hover:text-admin disabled:cursor-not-allowed disabled:opacity-40 ${adminFocusRing}`

const adminDangerSm = 'h-v5-sm gap-1 rounded-[var(--admin-radius-sm)] px-2 text-v5-sm'
const adminDangerMd =
  'h-[var(--admin-control-height)] gap-2 rounded-[var(--admin-radius-sm)] px-3 text-v5-base'
const adminDangerLg = 'h-11 gap-2 rounded-[var(--admin-radius-sm)] px-4 text-v5-base'

const adminDangerSolid =
  'admin-danger-solid inline-flex items-center justify-center border border-transparent bg-admin-danger font-medium text-admin-on-danger transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60'

export const adminDangerButtonSmClass = `${adminDangerSolid} ${adminDangerSm} ${adminFocusRing}`
export const adminDangerButtonMdClass = `${adminDangerSolid} ${adminDangerMd} ${adminFocusRing}`
export const adminDangerButtonLgClass = `${adminDangerSolid} ${adminDangerLg} ${adminFocusRing}`

/** 实心危险按钮，默认 sm（28）。行内删除若要描边样式，改用 danger-ghost。 */
export const adminDangerButtonClass = adminDangerButtonSmClass

const adminDangerGhost =
  'admin-danger-ghost inline-flex items-center justify-center border bg-transparent font-medium text-admin-danger transition disabled:cursor-not-allowed disabled:opacity-40'

export const adminDangerGhostButtonSmClass = `${adminDangerGhost} ${adminDangerSm} ${adminFocusRing}`
export const adminDangerGhostButtonMdClass = `${adminDangerGhost} ${adminDangerMd} ${adminFocusRing}`
export const adminDangerGhostButtonLgClass = `${adminDangerGhost} ${adminDangerLg} ${adminFocusRing}`
export const adminDangerGhostButtonClass = adminDangerGhostButtonSmClass
