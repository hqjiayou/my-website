/**
 * FE-02：Admin 账号切换时 Query 缓存隔离（纯逻辑，无 DOM）。
 * 运行：node --experimental-strip-types scripts/check-query-session-isolation.ts
 * 或：pnpm test:query-session
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { QueryClient } from '@tanstack/react-query'

import {
  clearQueryClientOnIdentityEnd,
  shouldClearQueryOnAuthExit,
} from '../src/utils/http/querySessionIsolation.ts'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

test('shouldClearQueryOnAuthExit covers logout / expiry / me-failure only', () => {
  assert.equal(shouldClearQueryOnAuthExit('authenticated', 'unauthenticated'), true)
  assert.equal(shouldClearQueryOnAuthExit('loading', 'unauthenticated'), true)
  assert.equal(shouldClearQueryOnAuthExit('idle', 'unauthenticated'), false)
  assert.equal(shouldClearQueryOnAuthExit('unauthenticated', 'unauthenticated'), false)
  assert.equal(shouldClearQueryOnAuthExit('authenticated', 'loading'), false)
  assert.equal(shouldClearQueryOnAuthExit('unauthenticated', 'authenticated'), false)
})

test('A logout clears seeded cache so B cannot read A data', () => {
  const client = new QueryClient()
  client.setQueryData(['users'], [{ id: 1, name: 'admin-A-secret' }])
  client.setQueryData(['ai', 'model-entries'], [{ id: 'cli-a', label: 'A-only' }])
  assert.ok(client.getQueryData(['users']))

  clearQueryClientOnIdentityEnd(client)

  assert.equal(client.getQueryData(['users']), undefined)
  assert.equal(client.getQueryData(['ai', 'model-entries']), undefined)
  assert.equal(client.getQueryCache().getAll().length, 0)
  assert.equal(client.getMutationCache().getAll().length, 0)
})

test('A delayed query settle after identity end does not write back over B', async () => {
  const client = new QueryClient()
  let resolveA!: (value: { name: string }) => void
  const delayedA = new Promise<{ name: string }>((resolve) => {
    resolveA = resolve
  })

  const fetchA = client.fetchQuery({
    queryKey: ['profile'],
    queryFn: () => delayedA,
  })

  clearQueryClientOnIdentityEnd(client)
  assert.equal(client.getQueryData(['profile']), undefined)

  resolveA({ name: 'admin-A-secret' })
  await fetchA.then(
    () => {
      throw new Error('cancelled A fetch should not resolve successfully')
    },
    () => undefined,
  )

  assert.equal(client.getQueryData(['profile']), undefined, 'late A must not repopulate cache')

  await client.fetchQuery({
    queryKey: ['profile'],
    queryFn: async () => ({ name: 'admin-B' }),
  })
  assert.deepEqual(client.getQueryData(['profile']), { name: 'admin-B' })
})

test('SessionBridge wires auth-exit query clear; keeps unsaved-dirty cleanup', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/router/index.tsx'), 'utf8')
  assert.match(source, /clearAppQueryClientOnIdentityEnd/)
  assert.match(source, /shouldClearQueryOnAuthExit/)
  assert.match(source, /clearAllUnsavedDirtyKeys/)
  assert.match(source, /setSessionExpiredHandler/)
  assert.match(source, /useAuthStore\.subscribe/)
})

test('authStore clearAuth stays free of QueryClient coupling', () => {
  const source = fs.readFileSync(path.join(ROOT, 'src/stores/authStore.ts'), 'utf8')
  assert.doesNotMatch(source, /queryClient|clearAppQueryClientOnIdentityEnd|querySessionIsolation|@tanstack\/react-query/)
})

test('main creates singleton QueryClient consumed by identity-end clear', () => {
  const mainSource = fs.readFileSync(path.join(ROOT, 'src/main.tsx'), 'utf8')
  const queryClientSource = fs.readFileSync(path.join(ROOT, 'src/utils/http/queryClient.ts'), 'utf8')
  assert.match(mainSource, /createAppQueryClient/)
  assert.match(queryClientSource, /clearQueryClientOnIdentityEnd\(appQueryClient\)/)
})
