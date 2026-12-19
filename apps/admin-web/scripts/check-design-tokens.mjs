/**
 * FE-6c：设计 token 棘轮。扫描 src/**\/*.{ts,tsx}，统计违规并与 design-token-baseline.json 对比：
 *   - hex            字面十六进制颜色（#rgb / #rrggbb / #rrggbbaa）
 *   - off-scale-px   Tailwind 任意字号 text-[Npx|rem|em]
 *   - tw-default-text Tailwind 默认字号 text-xs/sm/base/lg/xl/2xl…（V5 只用 text-v5-* 字阶）
 *   - v4-text        V4 字号类 text-v4-*
 * 规则：任一文件的命中数 **不得超过基线**；基线里没有的文件视为 0。只许减少，不许新增。
 * 命中数降低后，运行 `pnpm test:design -- --update` 把基线下调（脚本拒绝上调，除非加 --allow-increase）。
 * 规范来源：docs/admin-web/DESIGN_SYSTEM.md（页面禁止 hex 与任意值色；字阶 10/12/14/16/20/24）。
 * 注释行（// 与 * 开头）不计。登录页装饰层的 hex 属规范例外，也记在基线里，不豁免。
 *
 * 运行：node scripts/check-design-tokens.mjs [--update] [--allow-increase]
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'src')
const BASELINE_PATH = join(ROOT, 'scripts', 'design-token-baseline.json')

// V6 设计内核：合法 token 名清單由 design/kernel/tokens.json 生成（scripts/design-token-names.json），
// 不再在此硬编码第四份副本。改 token 跑 pnpm design:gen。
const TOKEN_NAMES = JSON.parse(readFileSync(join(ROOT, 'scripts', 'design-token-names.json'), 'utf8'))
const alt = (names) => names.map((n) => n.replace(/-/g, '\\-')).join('|')

export const RULES = [
  ['hex', /['"\x60(\[:,\s]#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g],
  ['off-scale-px', /\btext-\[[0-9.]+(?:px|rem|em)\]/g],
  // V5 §1 字阶只用 11/12/13/15/22/24（text-v5-label/sm/base/section/title/display）：禁 Tailwind 默认字号与 V4 字号类
  ['tw-default-text', /(?<![\w-])text-(?:xs|sm|base|lg|xl|[2-9]xl)(?![\w-])/g],
  ['v4-text', /(?<![\w-])text-v4-[\w-]+/g],
  // V5（DESIGN_SYSTEM v5）：只允许 V5 档位的 token 名；任意值圆角 rounded-[Npx] 计入棘轮
  ['v5-off-scale-text', new RegExp(`\\btext-v5-(?!(?:${alt(TOKEN_NAMES.text)})\\b)[\\w-]+`, 'g')],
  ['v5-off-scale-radius', new RegExp(`\\brounded(?:-[trblse]{1,2})?-v5-(?!(?:${alt(TOKEN_NAMES.radius)})\\b)[\\w-]+`, 'g')],
  ['v5-off-scale-size', new RegExp(`\\b(?:h|min-h|max-h|w|size)-v5-(?!(?:${alt(TOKEN_NAMES.size)})\\b)[\\w-]+`, 'g')],
  ['off-scale-radius', /\brounded(?:-[trblse]{1,2})?-\[[0-9.]+px\]/g],
]

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}

function isCommentLine(line) {
  const t = line.trimStart()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** @returns {{counts: Record<string, Record<string, number>>, hits: {rule: string, file: string, line: number, text: string}[]}} */
export function scan() {
  const counts = {}
  const hits = []
  for (const file of walk(SRC).sort()) {
    const rel = relative(ROOT, file).split(sep).join('/')
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (isCommentLine(line)) return
      for (const [rule, re] of RULES) {
        const m = line.match(re)
        if (!m) continue
        counts[rule] ??= {}
        counts[rule][rel] = (counts[rule][rel] ?? 0) + m.length
        hits.push({ rule, file: rel, line: i + 1, text: line.trim().slice(0, 120) })
      }
    })
  }
  return { counts, hits }
}

function sortedObject(o) {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)))
}

function run() {
  const args = new Set(process.argv.slice(2))
  const { counts, hits } = scan()
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))
  const failures = []
  for (const [rule] of RULES) {
    const base = baseline[rule] ?? {}
    for (const [file, n] of Object.entries(counts[rule] ?? {})) {
      const allowed = base[file] ?? 0
      if (n > allowed) failures.push({ rule, file, n, allowed })
    }
  }

  if (args.has('--update')) {
    const next = {}
    for (const [rule] of RULES) {
      const now = counts[rule] ?? {}
      const base = baseline[rule] ?? {}
      const merged = {}
      for (const [file, n] of Object.entries(now)) {
        if (n > (base[file] ?? 0) && !args.has('--allow-increase')) continue
        merged[file] = n
      }
      next[rule] = sortedObject(merged)
    }
    if (failures.length > 0 && !args.has('--allow-increase')) {
      console.error('check-design-tokens: 有新增违规，拒绝上调基线（确需上调请加 --allow-increase 并在 PR 说明）')
    } else {
      writeFileSync(BASELINE_PATH, JSON.stringify(next, null, 2) + '\n')
      console.log('check-design-tokens: 基线已更新')
      return
    }
  }

  if (failures.length > 0) {
    console.error('check-design-tokens: 违规数超过基线（设计 token 棘轮只许减少）：')
    for (const f of failures) {
      console.error('  [' + f.rule + '] ' + f.file + ': ' + f.n + ' > 基线 ' + f.allowed)
      for (const h of hits.filter((x) => x.rule === f.rule && x.file === f.file)) {
        console.error('      L' + h.line + ': ' + h.text)
      }
    }
    console.error('请改用 token（见 docs/admin-web/DESIGN_SYSTEM.md），不要上调基线。')
    process.exit(1)
  }

  const stale = []
  for (const [rule] of RULES) {
    for (const [file, allowed] of Object.entries(baseline[rule] ?? {})) {
      const n = counts[rule]?.[file] ?? 0
      if (n < allowed) stale.push('[' + rule + '] ' + file + ': ' + n + ' < 基线 ' + allowed)
    }
  }
  const total = (rule) => Object.values(counts[rule] ?? {}).reduce((a, b) => a + b, 0)
  console.log('check-design-tokens: ok (' + RULES.map(([r]) => r + '=' + total(r)).join(', ') + ')')
  if (stale.length > 0) {
    console.log('提示：以下基线可下调（运行 pnpm test:design -- --update）：')
    for (const s of stale) console.log('  ' + s)
  }
}

run()
