import { expect, test } from '@playwright/test'
import path from 'node:path'

import { loginWithMocks } from './mockApi'

/** Design V3 Gate 2：四个试点页 1440×900 截图（mock）。 */
const OUT = path.resolve('tmp/design-v3/after')

test('Gate 2 V3 pilot screenshots', async ({ page }) => {
  test.setTimeout(120_000)
  await loginWithMocks(page)
  await page.setViewportSize({ width: 1440, height: 900 })

  await page.goto('/agent')
  await expect(page.getByRole('heading', { name: /Agents|Agent/i }).first()).toBeVisible()
  await page.screenshot({ path: path.join(OUT, 'agents.png'), fullPage: false })

  await page.goto('/agent/42/agent/config/prompt')
  await expect(page.getByRole('heading', { name: /System Prompt|Prompt/i }).first()).toBeVisible({ timeout: 20_000 })
  await page.screenshot({ path: path.join(OUT, 'prompt.png'), fullPage: false })

  await page.goto('/agent/42/agent/debug')
  await expect(page.getByRole('button', { name: /Open debug parameters|调试参数|Debug/i }).first()).toBeVisible({
    timeout: 20_000,
  })
  await page.screenshot({ path: path.join(OUT, 'debug.png'), fullPage: false })

  await page.goto('/ai/model-entries?tab=channels')
  await expect(page.getByRole('heading', { name: /Model API|模型 API|Model/i }).first()).toBeVisible({
    timeout: 20_000,
  })
  await page.waitForTimeout(800)
  await page.screenshot({ path: path.join(OUT, 'models.png'), fullPage: false })
})
