/** 检索分数是 0–1 的相似度，屏幕上收成百分比。超出区间的值夹到 0%–100%。 */
export function formatSimilarityPercent(score: number): string {
  if (!Number.isFinite(score)) return '—'
  const percent = Math.round(score * 100)
  return `${Math.min(100, Math.max(0, percent))}%`
}
