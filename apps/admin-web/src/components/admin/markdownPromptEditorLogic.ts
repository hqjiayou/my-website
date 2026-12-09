/**
 * Prompt 编辑器纯逻辑（可供 node 脚本断言）：超长插入截断、外部同步判定。
 */

/** 在 [from,to) 替换为 insert 时，按 maxLength 截断插入量；已满则返回空串。不砍文档尾。 */
export function limitInsertToMaxLength(
  docLength: number,
  from: number,
  to: number,
  insert: string,
  maxLength: number,
): string {
  const deleted = Math.max(0, to - from)
  const base = Math.max(0, docLength - deleted)
  const room = maxLength - base
  if (room <= 0) return ''
  if (insert.length <= room) return insert
  return insert.slice(0, room)
}

/** 外部 value 是否应写入编辑器：与当前文档不同，且不是我们刚 onChange 出去的值。 */
export function shouldApplyExternalValue(
  propValue: string,
  docValue: string,
  lastEmitted: string,
): boolean {
  if (propValue === docValue) return false
  if (propValue === lastEmitted) return false
  return true
}
