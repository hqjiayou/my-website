/**
 * 图表色板兜底值（Issue #179）：Recharts 只收具体色值，运行时优先读 theme.css 的主题变量；
 * 读不到（SSR / 变量缺失）时回退到这里。这里的值必须逐项等于 theme.css `:root`（浅色档）——
 * 由 scripts/check-chart-palette.ts 在 CI 里比对（V4 收尾 FE-2e，修复此前与 theme.css 漂移）。
 * 纯数据模块：不依赖 React / recharts，脚本可直接 import。
 */
export const CHART_COLOR_FALLBACKS: Record<string, string> = {
  '--chart-1': '47 111 223',
  '--chart-2': '80 66 176',
  '--chart-3': '40 116 78',
  '--chart-4': '234 88 12',
  '--border': '224 225 230',
  '--muted-foreground': '105 107 118',
  '--card': '255 255 255',
  '--foreground': '36 37 43',
}
