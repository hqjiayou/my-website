/**
 * FE-2e：图表兜底色板须逐项等于 theme.css `:root`（防再次漂移）。
 * 运行：node --experimental-strip-types scripts/check-chart-palette.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { CHART_COLOR_FALLBACKS } from '../src/pages/agents/chartPalette.ts'

function rootBlock(css: string): string {
  const start = css.indexOf(':root {')
  assert.ok(start >= 0, 'theme.css 缺少 :root 块')
  const end = css.indexOf('\n}', start)
  assert.ok(end > start, 'theme.css :root 块未闭合')
  return css.slice(start, end)
}

function run() {
  const css = readFileSync(new URL('../src/assets/styles/theme.css', import.meta.url), 'utf8')
  const block = rootBlock(css)
  for (const [name, fallback] of Object.entries(CHART_COLOR_FALLBACKS)) {
    const match = block.match(new RegExp('^\\s*' + name + ':\\s*([0-9 ]+);', 'm'))
    assert.ok(match, name + ' 在 theme.css :root 里不是 RGB 三元组或不存在')
    assert.equal(fallback, match[1].trim(), name + ' 兜底值与 theme.css :root 漂移')
  }
  console.log('check-chart-palette: ok (' + Object.keys(CHART_COLOR_FALLBACKS).length + ' tokens)')
}

run()
