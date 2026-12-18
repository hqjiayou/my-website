/**
 * V6 设计内核 · tokens codegen（零依赖）。
 *
 * 唯一真相：design/kernel/tokens.json
 * 生成物：
 *   - src/assets/styles/theme.css 三个 GENERATED 标记区（:root / .dark / @theme inline 的 v5 段）
 *   - src/design/tokens.ts
 *   - docs/admin-web/design/v5/DESIGN_SYSTEM.md 色板表标记区（含生成时实算对比度）
 *   - scripts/design-token-names.json（check-design-tokens.mjs 的合法 token 名清單）
 *
 * 用法：node design/codegen/gen-tokens.mjs [--check]
 *   默认写文件；--check 只比對不寫，漂移或對比度不達門檻退出碼 1。
 * 對比度斷言在生成前執行：帶 contrast.on 的 token 亮/暗逐底色實算，低於 min 即失敗。
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { contrastRatio } from './lib/contrast.mjs'

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const REPO = join(APP, '..', '..')
const tokens = JSON.parse(readFileSync(join(APP, 'design/kernel/tokens.json'), 'utf8'))
const CHECK = process.argv.includes('--check')

/* ── 对比度断言 ─────────────────────────────────────────── */
const byName = Object.fromEntries(tokens.color.map((c) => [c.name, c]))
const contrastReport = []
let contrastFailed = false
for (const c of tokens.color) {
  if (!c.contrast || c.contrast.exempt) continue
  for (const theme of ['light', 'dark']) {
    for (const onName of c.contrast.on) {
      const ratio = contrastRatio(c[theme], byName[onName][theme])
      const ok = ratio >= c.contrast.min
      if (!ok) contrastFailed = true
      contrastReport.push({ token: c.name, theme, on: onName, ratio, min: c.contrast.min, ok })
    }
  }
}
if (contrastFailed) {
  console.error('gen-tokens: 对比度门槛失败（生成中止）：')
  for (const r of contrastReport.filter((x) => !x.ok)) {
    console.error(
      `  --v5-${r.token} (${r.theme}) on --v5-${r.on}: ${r.ratio.toFixed(2)}:1 < 门槛 ${r.min}:1`,
    )
  }
  process.exit(1)
}

/* ── 生成片段 ───────────────────────────────────────────── */
const colorLines = (theme, indent) =>
  tokens.color.map((c) => `${indent}--v5-${c.name}: ${c[theme]};`).join('\n')

function rootRegion() {
  return `:root {
  --v5-font-sans: ${tokens.font.sans};
  --v5-font-mono: ${tokens.font.mono};
  --v5-font-serif: ${tokens.font.serif};
${colorLines('light', '  ')}
  --v5-shadow-pop: ${tokens.shadow.pop.light};
  --v5-overlay: ${tokens.overlay.light};
  --v5-duration-fast: ${tokens.motion.durationFast};
  --v5-duration-med: ${tokens.motion.durationMed};
  --v5-duration-page: ${tokens.motion.durationPage};
  --v5-ease: ${tokens.motion.ease};
${tokens.layout
  .filter((l) => l.name !== 'page-padding-mobile')
  .map((l) => `  --v5-${l.name}: ${l.value};`)
  .join('\n')}
}

@media (max-width: 639.98px) {
  :root {
    --v5-page-padding: ${tokens.layout.find((l) => l.name === 'page-padding-mobile').value};
  }
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --v5-duration-fast: 0ms;
    --v5-duration-med: 0ms;
    --v5-duration-page: 0ms;
  }
}`
}

function darkRegion() {
  return `${colorLines('dark', '  ')}
  --v5-shadow-pop: ${tokens.shadow.pop.dark};
  --v5-overlay: ${tokens.overlay.dark};`
}

function themeRegion() {
  const lines = [
    `  --font-sans: var(--v5-font-sans);`,
    `  --font-mono: var(--v5-font-mono);`,
    `  --font-serif: var(--v5-font-serif);`,
    ...tokens.color
      .filter((c) => c.tw)
      .map((c) => `  --color-v5-${c.tw}: var(--v5-${c.name});`),
    ...tokens.text.flatMap((t) => [
      `  --text-v5-${t.name}: ${t.size};`,
      `  --text-v5-${t.name}--line-height: ${t.lineHeight};`,
      ...(t.weight ? [`  --text-v5-${t.name}--font-weight: ${t.weight};`] : []),
    ]),
    ...tokens.radius.map((r) => `  --radius-v5-${r.name}: ${r.value};`),
    ...tokens.spacing.map((s) => `  --spacing-v5-${s.name}: ${s.value};`),
    `  --shadow-v5-pop: var(--v5-shadow-pop);`,
    `  --ease-v5: var(--v5-ease);`,
  ]
  return lines.join('\n')
}

function tokensTs() {
  const color = Object.fromEntries(
    tokens.color.map((c) => [c.name, { light: c.light, dark: c.dark }]),
  )
  return `/* GENERATED from design/kernel/tokens.json — DO NOT EDIT. Run: pnpm design:gen */
export const v5ColorTokens = ${JSON.stringify(color, null, 2)} as const

export type V5ColorToken = keyof typeof v5ColorTokens
`
}

function tokenNamesJson() {
  const names = {
    text: [
      ...tokens.text.map((t) => t.name),
      ...tokens.color.filter((c) => c.tw).map((c) => c.tw),
    ],
    radius: tokens.radius.map((r) => r.name),
    size: tokens.spacing.map((s) => s.name),
  }
  return JSON.stringify(names, null, 2) + '\n'
}

function docTable() {
  const hex = (v) => {
    const m = v.match(/rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)/)
    if (!m) return v
    const h = '#' + [m[1], m[2], m[3]].map((n) => (+n).toString(16).padStart(2, '0').toUpperCase()).join('')
    return m[4] ? `${h} ${Math.round(+m[4] * 100)}%` : h
  }
  const rows = tokens.color.map((c) => {
    let note = c.doc
    const rs = contrastReport.filter((r) => r.token === c.name)
    if (rs.length) {
      const worst = {}
      for (const r of rs) worst[r.theme] = Math.min(worst[r.theme] ?? 99, r.ratio)
      note += `（对比度实算 亮 ${worst.light.toFixed(1)}:1 / 暗 ${worst.dark.toFixed(1)}:1，门槛 ${c.contrast.min}:1）`
    }
    if (c.rationale) note += `；${c.rationale}`
    return `| \`--v5-${c.name}\` | ${hex(c.light)} | ${hex(c.dark)} | ${note} |`
  })
  return ['| token | 亮 | 暗 | 说明 |', '|---|---|---|---|', ...rows].join('\n')
}

/* ── 标记区替换 ─────────────────────────────────────────── */
function replaceRegion(content, marker, generated, fileLabel) {
  const start = `/* GENERATED:${marker}:start */`
  const end = `/* GENERATED:${marker}:end */`
  const i = content.indexOf(start)
  const j = content.indexOf(end)
  if (i < 0 || j < 0 || j < i) {
    console.error(`gen-tokens: ${fileLabel} 缺少标记区 ${marker}（start/end）`)
    process.exit(1)
  }
  const startLine = content.lastIndexOf('\n', i) + 1
  const indent = content.slice(startLine, i)
  return content.slice(0, i + start.length) + '\n' + generated + '\n' + indent + content.slice(j)
}

function replaceMdRegion(content, marker, generated, fileLabel) {
  const start = `<!-- GENERATED:${marker}:start -->`
  const end = `<!-- GENERATED:${marker}:end -->`
  const i = content.indexOf(start)
  const j = content.indexOf(end)
  if (i < 0 || j < 0 || j < i) {
    console.error(`gen-tokens: ${fileLabel} 缺少标记区 ${marker}（start/end）`)
    process.exit(1)
  }
  return content.slice(0, i + start.length) + '\n' + generated + '\n' + content.slice(j)
}

/* ── 组装目标文件 ───────────────────────────────────────── */
const targets = []
{
  const path = join(APP, 'src/assets/styles/theme.css')
  let next = readFileSync(path, 'utf8')
  next = replaceRegion(next, 'tokens-root', rootRegion(), 'theme.css')
  next = replaceRegion(next, 'tokens-dark', darkRegion(), 'theme.css')
  next = replaceRegion(next, 'tokens-theme', themeRegion(), 'theme.css')
  targets.push({ path, label: 'theme.css', next })
}
{
  const path = join(REPO, 'docs/admin-web/design/v5/DESIGN_SYSTEM.md')
  const next = replaceMdRegion(readFileSync(path, 'utf8'), 'tokens-table', docTable(), 'DESIGN_SYSTEM.md')
  targets.push({ path, label: 'DESIGN_SYSTEM.md', next })
}
targets.push({ path: join(APP, 'src/design/tokens.ts'), label: 'src/design/tokens.ts', next: tokensTs() })
targets.push({
  path: join(APP, 'scripts/design-token-names.json'),
  label: 'scripts/design-token-names.json',
  next: tokenNamesJson(),
})

/* ── 写 / 检 ────────────────────────────────────────────── */
let drift = 0
for (const t of targets) {
  const current = existsSync(t.path) ? readFileSync(t.path, 'utf8') : null
  if (current === t.next) continue
  drift++
  if (CHECK) {
    console.error(`gen-tokens: 漂移 ${t.label}（生成物与内核不一致，跑 pnpm design:gen 后提交）`)
  } else {
    writeFileSync(t.path, t.next)
    console.log(`gen-tokens: 已生成 ${t.label}`)
  }
}
if (CHECK && drift > 0) process.exit(1)
console.log(
  `gen-tokens: ok（对比度 ${contrastReport.length} 格全达门槛${CHECK ? '，无漂移' : ''}）`,
)
