import { cn } from '@/lib/cn'
import { Children, cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react'

type FormFieldProps = {
  /** label 文案（上置，12px/500，--v5-text-secondary，DS v5 §8）。 */
  label: ReactNode
  /** 必填：label 后加 danger 色 `*`（纯呈现，校验仍由各页既有逻辑负责）。 */
  required?: boolean
  /** 帮助文字（12 muted）；与 error 共用字段下槽位，error 出现时被替换。 */
  help?: ReactNode
  /** 校验错误文字（12 danger）；槽位恒在（min-h-4），出现/消失不跳动布局。 */
  error?: ReactNode
  /** 显式指定 label 的 htmlFor（优先于自动 id 关联）。 */
  htmlFor?: string
  /** 控件 id：未传且子控件为单一原生元素时，以 useId 生成并注入子控件。 */
  id?: string
  className?: string
  children: ReactNode
}

/**
 * 表单字段基线（DS §8）：label 上置＋字段＋help/error 共用槽位。
 *
 * id 关联：子节点为单一原生元素（input/select/textarea 等）且自身无 id 时，
 * 把解析出的 id（props.id 或 useId 生成）以 cloneElement 注入，label 的 htmlFor
 * 指向同一 id；子结构复杂（多子节点/自带 id 的组件）时不注入，label 仅在
 * caller 传了 id/htmlFor 时才带 htmlFor，避免指向不存在的 id。
 */
export function FormField({
  label,
  required = false,
  help,
  error,
  htmlFor,
  id,
  className,
  children,
}: FormFieldProps) {
  const generatedId = useId()

  const singleChild =
    Children.count(children) === 1 && isValidElement(children)
      ? (children as ReactElement<{ id?: string }>)
      : null
  const childId = singleChild?.props.id
  const controlId = id ?? childId ?? generatedId
  const canInject = singleChild != null && typeof singleChild.type === 'string' && childId == null
  const control = canInject ? cloneElement(singleChild, { id: controlId }) : children
  const labelFor = htmlFor ?? (canInject || id != null || childId != null ? controlId : undefined)

  return (
    <div className={cn('admin-form-field', className)}>
      <label htmlFor={labelFor} className="mb-1.5 block text-v5-sm font-medium text-v5-secondary">
        {label}
        {required ? (
          <>
            {' '}
            <span className="text-v5-danger">*</span>
          </>
        ) : null}
      </label>
      {control}
      <div className="mt-1 min-h-4">
        {error ? (
          <p className="text-v5-sm text-v5-danger">{error}</p>
        ) : help ? (
          <p className="text-v5-sm text-v5-tertiary">{help}</p>
        ) : null}
      </div>
    </div>
  )
}
