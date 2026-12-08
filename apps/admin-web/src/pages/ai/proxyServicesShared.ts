import type { AiModelBrand, ProxyLoginProvider, ProxyServicesAccount } from '@/types/ai'

/**
 * CLI 代理的共享纯函数（品牌图标砖色、账号标题/状态、登录供应商判定）：
 * 模型页的通道面板与代理组件（proxyServicesPanels）共用，
 * 独立成非组件模块以免触发 react-refresh 的 only-export-components 规则。
 */
const LOGIN_PROVIDERS: readonly ProxyLoginProvider[] = ['codex', 'claude', 'antigravity', 'meta']

export function isLoginProvider(provider: string | null | undefined): provider is ProxyLoginProvider {
  return LOGIN_PROVIDERS.some((id) => id === provider)
}

export function isReady(account: { disabled: boolean; unavailable: boolean }) {
  return !account.disabled && !account.unavailable
}

/** 品牌色映射（设计稿）：OpenAI=chart-2、Anthropic=chart-3、Google=info、Meta=chart-4。 */
export function brandTileClass(brand: AiModelBrand | string) {
  if (brand === 'openai') return 'bg-chart-2/15 text-chart-2'
  if (brand === 'anthropic') return 'bg-chart-3/15 text-chart-3'
  if (brand === 'google') return 'bg-info/12 text-info'
  if (brand === 'meta') return 'bg-chart-4/12 text-chart-4'
  return 'bg-admin-surface-muted text-admin-muted'
}

export function accountTitle(account: ProxyServicesAccount) {
  if (account.email) return account.email
  const stripped = account.name.replace(/\.json$/i, '')
  const found = stripped.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i)
  if (!found) return stripped.replace(/^(codex|claude|antigravity|meta)-/i, '')
  const at = found[0].lastIndexOf('@')
  const local = found[0].slice(0, at).split('-').pop()
  return `${local}@${found[0].slice(at + 1)}`
}

/**
 * 账号认证/可用性状态：停用 / 不可用（失败）/ 可用。
 * 成功为 0 且失败 > 0 时标失败，与「未观测额度」区分；不把接口未知误标成未发布。
 */
export function accountStatus(account: ProxyServicesAccount, t: (key: string) => string) {
  if (account.disabled) return { tone: 'disabled' as const, label: t('proxyServices.disabled') }
  if (account.unavailable) {
    return { tone: 'danger' as const, label: t('proxyServices.unavailable') }
  }
  if (account.success === 0 && account.failed > 0) {
    return { tone: 'warning' as const, label: t('proxyServices.accountFailed') }
  }
  return { tone: 'active' as const, label: t('proxyServices.accountReady') }
}
