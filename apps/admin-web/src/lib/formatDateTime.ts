/**
 * 列表 / 详情里的时间显示：缺失或无法解析时显示「—」，不把 "Invalid Date" 摆到页面上。
 * 按当前界面语言格式化（locale 取 i18n.language）。
 */
export function formatDateTimeOrDash(value: string | number | null | undefined, locale?: string): string {
  if (value == null || value === '') return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(locale)
}
