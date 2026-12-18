#!/usr/bin/env node
/**
 * V6 Design API CLI（零依赖）：tokens / archetype / scaffold / check 四命令封顶。
 * 采用率不靠自觉——check 谓词并入 test:design 进 CI 硬门，CLI 只是把拦截提前到本地。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const kernel = join(root, 'design/kernel')
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'))

const ARCHETYPES = {
  list: {
    description: '列表页：AdminPageHeader + 筛选（URL 同步）+ DataTable + 四态 + 详情 SidePeek/抽屉',
    schema: {
      id: '<entity>',
      archetype: 'list',
      route: '/<path>',
      contract: 'contracts/<entity>.json',
      columns: [{ field: 'name', labelKey: '<ns>.columns.name', sortable: true }],
      facets: [{ param: 'status', labelKey: '<ns>.filters.status', optionsFrom: 'contract' }],
      detail: { kind: 'sidePeek', width: 560 },
      states: ['loading', 'empty', 'error', 'ready'],
    },
  },
  settings: {
    description: '设置页：max-w 720 文档式表单 + dirty 守卫 + 52 保存栏（§11）',
    schema: {
      id: '<entity>',
      archetype: 'settings',
      route: '/<path>',
      contract: 'contracts/<entity>.json',
      sections: [{ id: 'basic', labelKey: '<ns>.sections.basic', fields: ['name'] }],
      states: ['loading', 'error', 'ready'],
    },
  },
  workbench: {
    description: '工作台：列表+详情双栏/三栏，状态感知，键盘流；多数登记逃生口',
    schema: {
      id: '<entity>',
      archetype: 'workbench',
      route: '/<path>',
      contract: 'contracts/<entity>.json',
      panes: ['list', 'detail'],
      states: ['loading', 'empty', 'error', 'ready'],
    },
  },
}

function cmdTokens(args) {
  const tokens = readJson(join(kernel, 'tokens.json'))
  const group = args.includes('--group') ? args[args.indexOf('--group') + 1] : null
  const groups = group ? [group] : Object.keys(tokens).filter((k) => Array.isArray(tokens[k]))
  if (args.includes('--json')) {
    console.log(JSON.stringify(Object.fromEntries(groups.map((g) => [g, tokens[g]])), null, 2))
    return
  }
  for (const g of groups) {
    console.log(`\n[${g}]`)
    for (const item of tokens[g] ?? []) {
      console.log(`  ${item.name ?? item.key ?? ''}  light=${item.light ?? item.value ?? ''}  dark=${item.dark ?? ''}  ${item.doc ?? ''}`)
    }
  }
}

function cmdArchetype(args) {
  const name = args[0]
  const arch = ARCHETYPES[name]
  if (!arch) {
    console.error(`usage: pnpm design archetype <${Object.keys(ARCHETYPES).join('|')}>`)
    process.exit(1)
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify(arch, null, 2))
    return
  }
  console.log(`${name}: ${arch.description}\n`)
  console.log(JSON.stringify(arch.schema, null, 2))
  console.log('\n下一步：pnpm design scaffold page --archetype ' + name + ' --entity <e> --route <path>')
}

function cmdScaffold(args) {
  const get = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null)
  const archetype = get('--archetype')
  const entity = get('--entity')
  const route = get('--route')
  if (!ARCHETYPES[archetype] || !entity || !route) {
    console.error('usage: pnpm design scaffold page --archetype <list|settings|workbench> --entity <e> --route <path>')
    process.exit(1)
  }
  const pagesDir = join(kernel, 'pages')
  const contractsDir = join(kernel, 'contracts')
  mkdirSync(pagesDir, { recursive: true })
  mkdirSync(contractsDir, { recursive: true })
  const pagePath = join(pagesDir, `${entity}.page.json`)
  const contractPath = join(contractsDir, `${entity}.json`)
  if (existsSync(pagePath) || existsSync(contractPath)) {
    console.error(`refuse to overwrite existing scaffold for ${entity}`)
    process.exit(1)
  }
  const schema = { ...ARCHETYPES[archetype].schema, id: entity, route, contract: `contracts/${entity}.json` }
  writeFileSync(pagePath, JSON.stringify(schema, null, 2) + '\n')
  writeFileSync(
    contractPath,
    JSON.stringify({ entity, fields: {}, query: {}, backend: 'pending' }, null, 2) + '\n',
  )
  const registryPath = join(kernel, 'registry.json')
  const registry = readJson(registryPath)
  registry.pages[route] = { archetype, schema: `${entity}.page.json` }
  writeFileSync(registryPath, JSON.stringify(registry, null, 2) + '\n')
  console.log(`scaffolded ${entity} (${archetype}) at ${route}`)
  console.log('下一步：填 contracts 字段 → 填 page schema 列/筛选 → 写绑定组件 → pnpm design check')
}

function cmdCheck(args) {
  if (args.includes('--explain')) {
    const id = args[args.indexOf('--explain') + 1]
    const rule = readJson(join(kernel, 'rules.json')).rules.find((r) => r.id === id)
    if (!rule) {
      console.error(`unknown rule: ${id}`)
      process.exit(1)
    }
    console.log(`${rule.id} — ${rule.title}\n理由：${rule.rationale}\n✗ ${rule.bad}\n✓ ${rule.good}`)
    return
  }
  const problems = []
  // 谓词 1+2：生成物漂移 + 对比度（codegen --check）
  const gen = spawnSync('node', [join(root, 'design/codegen/gen-tokens.mjs'), '--check'], {
    encoding: 'utf8',
  })
  if (gen.status !== 0) {
    problems.push({ ruleId: 'generated-drift', message: (gen.stdout + gen.stderr).trim() })
  }
  // 谓词 3：路由登记完整性
  const registry = readJson(join(kernel, 'registry.json'))
  for (const [route, entry] of Object.entries(registry.pages)) {
    if (!entry.archetype || !ARCHETYPES[entry.archetype]) {
      problems.push({ ruleId: 'route-registered', message: `${route}: missing/invalid archetype` })
    }
    if (entry.escape && !entry.reason) {
      problems.push({ ruleId: 'route-registered', message: `${route}: escape without reason` })
    }
    if (entry.schema && !existsSync(join(kernel, 'pages', entry.schema))) {
      problems.push({ ruleId: 'route-registered', message: `${route}: schema file missing ${entry.schema}` })
    }
  }
  // 谓词 4：契约合法性（facet pending 必须带 issue；labelKey 末段存在于 zh 语言包）
  const contractsDir = join(kernel, 'contracts')
  if (existsSync(contractsDir)) {
    const zhLocales = ['src/pages/agents/locales/zh-CN.ts', 'src/i18n/locales/zh-CN/layout.ts']
      .map((f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : ''))
      .join('\n')
    for (const file of readdirSync(contractsDir).filter((f) => f.endsWith('.json'))) {
      const contract = readJson(join(contractsDir, file))
      for (const facet of contract.facets ?? []) {
        if (facet.backend === 'pending' && !facet.issue) {
          problems.push({ ruleId: 'route-registered', message: `${file}: facet ${facet.param} pending without issue` })
        }
        const leaf = facet.labelKey?.split('.').pop()
        if (leaf && !zhLocales.includes(leaf)) {
          problems.push({ ruleId: 'route-registered', message: `${file}: facet labelKey ${facet.labelKey} not in zh locale` })
        }
      }
    }
  }
  // 谓词 6：颜色主权——chrome（layouts + components/admin）色度为 0，
  // 彩色只属 Agent 身份/状态语义 token；裸 Tailwind 彩色类即违规（墨与脉搏法则）
  const chromeDirs = ['src/layouts', 'src/components/admin']
  const chromatic = /\b(?:text|bg|border|ring|fill|stroke)-(?:red|amber|green|blue|emerald|rose|orange|yellow|cyan|purple|pink|indigo|violet|teal|lime|sky|fuchsia)-\d/
  const walk = (dir) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.tsx?$/.test(entry.name)) {
        const text = readFileSync(full, 'utf8')
        const hit = text.match(chromatic)
        if (hit) {
          problems.push({
            ruleId: 'color-sovereignty',
            message: `${full.replace(root + '/', '')}: chrome chromatic class ${hit[0]}（彩色只属身份/状态 token）`,
          })
        }
      }
    }
  }
  chromeDirs.forEach((d) => walk(join(root, d)))
  // 谓词 5：身份色 12 色相 × 纸/墨底 ≥3:1（非文字图形标准）
  return import('../design/codegen/lib/contrast.mjs').then(({ contrastRatio }) => {
    for (const [mode, L, C, bg] of [
      ['light', 0.6, 0.13, 'oklch(0.985 0.004 85)'],
      ['dark', 0.74, 0.11, 'oklch(0.145 0.008 260)'],
    ]) {
      for (let k = 0; k < 12; k++) {
        const hue = 15 + 30 * k
        const ratio = contrastRatio(`oklch(${L} ${C} ${hue})`, bg)
        if (ratio < 3) {
          problems.push({
            ruleId: 'contrast-min',
            message: `identity hue ${hue} (${mode}) ${ratio.toFixed(2)}:1 < 3:1`,
          })
        }
      }
    }
    finishCheck(args, problems, registry)
  })
}

function finishCheck(args, problems, registry) {
  if (args.includes('--json')) {
    console.log(JSON.stringify({ ok: problems.length === 0, problems }, null, 2))
  } else if (problems.length === 0) {
    const total = Object.keys(registry.pages).length
    const escapes = Object.values(registry.pages).filter((e) => e.escape).length
    console.log(`design check: ok（${total} 路由登记，逃生口 ${escapes}，生成物无漂移）`)
  } else {
    for (const p of problems) console.error(`[${p.ruleId}] ${p.message}`)
  }
  process.exit(problems.length === 0 ? 0 : 1)
}

const [cmd, ...args] = process.argv.slice(2)
if (cmd === 'tokens') cmdTokens(args)
else if (cmd === 'archetype') cmdArchetype(args)
else if (cmd === 'scaffold') cmdScaffold(args.slice(args[0] === 'page' ? 1 : 0))
else if (cmd === 'check') cmdCheck(args)
else {
  console.log('usage: pnpm design <tokens|archetype|scaffold|check> [--json]')
  process.exit(cmd ? 1 : 0)
}
