#!/usr/bin/env node
/**
 * V5 阶段 4.3 CI 硬断言：
 * 1. 页面源码原生 <select> = 0、原生 <input type="datetime-local"> = 0
 * 2. theme.css 保留 input[type='number'] 原生微调箭头清除规则
 * 3. zh-CN 语言包中禁止出现已清理的英文 UI 残留词
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC = path.join(ROOT, 'src')

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

const files = walk(SRC)
const errors = []

// 1. Native <select> and datetime-local check
for (const file of files) {
  if (!/\.(ts|tsx)$/.test(file) || /\.test\./.test(file)) continue
  const text = fs.readFileSync(file, 'utf8')
  const lines = text.split('\n')
  lines.forEach((line, idx) => {
    const trimmed = line.trim()
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return
    if (/<select\b/.test(line)) {
      errors.push(`[native-select] ${path.relative(ROOT, file)}:${idx + 1}: ${trimmed}`)
    }
    if (/type\s*=\s*['"]datetime-local['"]/.test(line)) {
      errors.push(`[native-datetime-local] ${path.relative(ROOT, file)}:${idx + 1}: ${trimmed}`)
    }
  })
}

// 2. Number spinner strip rule check in theme.css
const themeCss = fs.readFileSync(path.join(SRC, 'assets/styles/theme.css'), 'utf8')
if (
  !themeCss.includes("input[type='number']::-webkit-inner-spin-button") ||
  !themeCss.includes('appearance: textfield')
) {
  errors.push('[number-spinner] src/assets/styles/theme.css missing global number spinner strip rule')
}

// 3. Disallowed English UI leftovers in zh-CN locale files
const BANNED_ZH_UI = [
  /\bSkills\b/,
  /\bProvider\b/,
  /\bPrompt\b/,
  /\bCandidate\b/,
  /\bDeferred\b/,
  /\bPlayground\b/,
  /\bMCP Selection\b/,
  /\bpermissions\b/,
  /\bTemperature\b/,
  /不离开\s*Build\b/,
]

const zhFiles = files.filter((f) => /locales[\/].*zh-CN.*\.ts$/.test(f))
for (const file of zhFiles) {
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  lines.forEach((line, idx) => {
    const trimmed = line.trim()
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) return
    const m = line.match(/'([^']*)'/)
    if (!m) return
    const val = m[1].replace(/\{\{[^}]+\}\}/g, ' ')
    for (const rx of BANNED_ZH_UI) {
      if (rx.test(val)) {
        errors.push(`[zh-CN-english] ${path.relative(ROOT, file)}:${idx + 1} (${rx}): ${val}`)
      }
    }
  })
}

if (errors.length > 0) {
  console.error(`check-v5-qa: FAILED (${errors.length} violation(s))`)
  for (const e of errors) console.error('  ' + e)
  process.exit(1)
}

console.log(`check-v5-qa: ok (native-select=0, native-datetime-local=0, number-spinner-stripped=ok, zh-CN-files=${zhFiles.length}, banned-en=0)`)
