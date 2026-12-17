/**
 * V5 控件类（DESIGN_SYSTEM v5 §4 / §11.1）：默认高 28（h-v5-sm）、圆角 6、13px；
 * 悬停叠 --v5-bg-hover，键盘焦点 2px --v5-ring，禁用不响应悬停。列表 / 设置模板只用这里的类，不另写尺寸。
 */
// outline-none 会把 --tw-outline-style 设为 none，导致 focus-visible:outline-2 仍然不可见（V5 复审 N8）；只在非键盘焦点时去掉默认描边。
// 颜色用实色 --ring（#2f6fdf，与 --v5-ring 同色相）：--v5-ring 是 45% 透明，白底对比度约 1.9:1，低于 e2e 04 要求的 3:1。
const focus =
  'not-focus-visible:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]'
const base = `inline-flex h-v5-sm shrink-0 items-center justify-center gap-1.5 rounded-v5-sm px-2.5 text-v5-base font-medium transition-colors duration-[120ms] ease-out disabled:cursor-not-allowed disabled:text-v5-disabled ${focus}`

export const v5PrimaryButtonClass = `${base} bg-v5-primary text-v5-primary-fg hover:opacity-92 disabled:bg-v5-selected`
export const v5SecondaryButtonClass = `${base} border border-v5-border-input bg-transparent text-v5-text hover:bg-v5-hover active:bg-v5-selected disabled:hover:bg-transparent`
export const v5GhostButtonClass = `${base} bg-transparent text-v5-text hover:bg-v5-hover active:bg-v5-selected disabled:hover:bg-transparent`
export const v5DangerButtonClass = `${base} bg-v5-danger text-white hover:opacity-92`
export const v5XsGhostButtonClass = `${v5GhostButtonClass} h-v5-xs px-2`
export const v5FieldClass =
  'h-v5-sm rounded-v5-sm border border-v5-border-input bg-transparent px-2.5 text-v5-base text-v5-text placeholder:text-v5-tertiary transition-colors duration-[120ms] outline-none focus:border-v5-accent disabled:text-v5-disabled'

/** 表单内整行输入框（V5 字段 + 占满宽度）。 */
export const v5BlockFieldClass = `w-full ${v5FieldClass}`
export const v5DangerGhostButtonClass = `${base} bg-transparent text-v5-danger hover:bg-v5-hover active:bg-v5-selected disabled:hover:bg-transparent`

/** V5 表单 / 弹窗底部操作行：右对齐，主操作在最右（§11.8）。 */
export const v5FormActionsClass = 'admin-form-actions mt-5 flex justify-end gap-2'
