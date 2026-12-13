/**
 * FE-10：路由权限矩阵与 Query Key 约定回归（纯逻辑，无 DOM）。
 * permission/* 依赖 `@/` 别名，node 直跑无法 import；本脚本对源码做契约扫描，
 * 并对无别名依赖的 queryKeys 做行为断言。
 * 运行：node --experimental-strip-types scripts/check-route-permissions.ts
 * 或：pnpm test:route-permissions
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { queryKeys } from '../src/utils/http/queryKeys.ts'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

function readSrc(relativePath: string) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8')
}

test('ROUTE_PERMISSIONS registers /ai/usage and core business paths', () => {
  const source = readSrc('src/router/permission/constants.ts')
  assert.match(source, /\[ROUTES\.ai\.usage\]:\s*PERMISSION_CODES\.aiModelRead/)
  assert.match(source, /\[ROUTES\.ai\.knowledgeBases\]:\s*PERMISSION_CODES\.aiKbList/)
  assert.match(source, /\[ROUTES\.ai\.skills\]:\s*PERMISSION_CODES\.aiModelRead/)
  assert.match(source, /LOGIN_ONLY_PLACEHOLDER_ROUTES/)
  assert.match(source, /ROUTES\.config\.params/)
  assert.match(source, /ROUTES\.governance\.analytics/)
  assert.match(source, /ROUTES\.governance\.system/)
  assert.match(source, /ROUTES\.governance\.developer/)
})

test('resolveRoutePermissions encodes agent AI subroutes as agent + domain ACTION', () => {
  const source = readSrc('src/router/permission/utils.ts')
  assert.match(source, /export function resolveRoutePermissions/)
  assert.match(source, /export function hasAllPermissions/)
  assert.match(source, /config\\\/models[\s\S]*aiModelRead/)
  assert.match(source, /(?:config\\\/)?prompt[\s\S]*aiPromptRead/)
  assert.match(source, /(?:config\\\/)?knowledge[\s\S]*aiKbList/)
  assert.match(source, /(?:config\\\/tools\|runtime)[\s\S]*aiPromptRead/)
  // debug/preview 仅 redirect → Build，闸门与落地页一致（agentDetail）
  assert.match(source, /(?:debug\|preview)[\s\S]*agentDetail/)
  assert.match(source, /(?:runs\|conversations)[\s\S]*aiConversationList/)
  assert.match(source, /files[\s\S]*mediaList/)
  assert.match(source, /contents[\s\S]*contentList/)
  assert.match(source, /agentDetail,\s*PERMISSION_CODES\.mediaList/)
  assert.match(source, /agentDetail,\s*PERMISSION_CODES\.aiKbList/)
})

test('PermissionGuard uses allOf via resolveRoutePermissions + hasAllPermissions', () => {
  const source = readSrc('src/router/guards/permissionGuard.tsx')
  assert.match(source, /resolveRoutePermissions/)
  assert.match(source, /hasAllPermissions/)
  assert.doesNotMatch(source, /resolveRoutePermission\(/)
  assert.doesNotMatch(source, /hasPermission\(permissions,\s*required\)/)
})

test('permission index exports FE-10 symbols', () => {
  const source = readSrc('src/router/permission/index.ts')
  assert.match(source, /LOGIN_ONLY_PLACEHOLDER_ROUTES/)
  assert.match(source, /hasAllPermissions/)
  assert.match(source, /resolveRoutePermissions/)
})

test('queryKeys encode agent vs platform scope without nesting admin user id', () => {
  assert.deepEqual(queryKeys.sites.ai.chain(9), ['sites', 9, 'ai', 'chain'])
  assert.deepEqual(queryKeys.sites.appearance(9), ['appearances', 9])
  assert.deepEqual(queryKeys.ai.knowledgeBases, ['ai', 'knowledge-bases'])
  assert.deepEqual(queryKeys.ai.knowledgeDocuments(4), ['ai', 'knowledge-bases', 4, 'documents'])
  assert.deepEqual(queryKeys.ai.usage('ALL', 14), ['ai', 'usage', 'ALL', 14])
  const flat = JSON.stringify(queryKeys)
  assert.doesNotMatch(flat, /adminUserId|userId|userCode/)
})

test('legacy flat knowledge query keys are gone from src', () => {
  const srcRoot = path.join(ROOT, 'src')
  const stack = [srcRoot]
  const hits: string[] = []
  while (stack.length) {
    const dir = stack.pop()!
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      const stat = fs.statSync(full)
      if (stat.isDirectory()) {
        stack.push(full)
        continue
      }
      if (!/\.(ts|tsx)$/.test(name)) continue
      const text = fs.readFileSync(full, 'utf8')
      if (
        text.includes('ai-knowledge-bases-all') ||
        text.includes("'ai-knowledge-overview'") ||
        text.includes('"ai-knowledge-overview"') ||
        text.includes('ai-knowledge-base-documents')
      ) {
        hits.push(path.relative(ROOT, full))
      }
    }
  }
  assert.deepEqual(hits, [], `legacy knowledge keys remain in: ${hits.join(', ')}`)
})
