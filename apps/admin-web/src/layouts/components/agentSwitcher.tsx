import { useQuery } from '@tanstack/react-query'
import { Bot, Check, ChevronDown, Search } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'

import { listAllSitesForAggregation } from '@/api/operation/aggregateSites'
import { cn } from '@/lib/cn'
import { useInboxAccess } from '@/pages/inbox/inboxAccess'
import { ROUTES } from '@/router/config/routePaths'
import { useHasPermission } from '@/router/permission'
import { PERMISSION_CODES } from '@/types/rbac'
import { queryKeys } from '@/utils/http/queryKeys'

/**
 * G3-A 共用殼：頂欄 Agent 切換器（取代側欄置頂列表與 Studio 第二左欄）。
 * 可搜索名稱/code，顯示狀態與 live 版本（版本取自收件箱 facts 同源查詢，取不到不假裝）；
 * 切換保留當前子頁語義（只換路徑中的 agentId 段；query 只保留 view/panel/cap，
 * id/messageId/report/lesson 等指向舊 Agent 證據的參數一律丟棄）。
 */
export function AgentSwitcher({ currentAgentId, currentName }: { currentAgentId: number; currentName?: string }) {
  const { t } = useTranslation('layout')
  const { t: tSites } = useTranslation('sites')
  const location = useLocation()
  const navigate = useNavigate()
  const canList = useHasPermission(PERMISSION_CODES.agentList)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  const agentsQuery = useQuery({
    queryKey: queryKeys.sites.list({ scope: 'aggregation' }),
    queryFn: () => listAllSitesForAggregation(),
    enabled: canList && open,
    staleTime: 30_000,
  })
  // live 版本與收件箱/側欄徽標同源；無權或失敗時只顯示狀態，不合成版本。
  const inboxAccess = useInboxAccess()
  const inboxQuery = useQuery({
    queryKey: inboxAccess.queryKey,
    queryFn: inboxAccess.queryFn,
    enabled: inboxAccess.canEnter,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
  const liveByAgent = useMemo(() => {
    const map = new Map<number, number | null>()
    for (const facts of inboxQuery.data?.facts ?? []) map.set(facts.agentId, facts.liveRevisionNo ?? null)
    return map
  }, [inboxQuery.data])

  const agents = useMemo(() => agentsQuery.data ?? [], [agentsQuery.data])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return agents
    return agents.filter(
      (item) =>
        item.agentName.toLowerCase().includes(needle) || item.agentCode.toLowerCase().includes(needle),
    )
  }, [agents, query])
  const current = agents.find((item) => item.id === currentAgentId)
  const triggerLabel = currentName ?? current?.agentName ?? t('agentSwitcher.label')

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    // Esc 不依賴焦點已落入搜索框（focus 是定時器，快速 Esc 會漏）：open 期間文檔級攔截。
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  if (!canList) return null

  function selectAgent(agentId: number) {
    setOpen(false)
    triggerRef.current?.focus()
    if (agentId === currentAgentId) return
    // 保留子頁語義：/agent/:id/agent/runs → 只換 id 段；query 白名單 view/panel/cap，
    // 證據參數（id/messageId/report/lesson 等）屬舊 Agent，帶過去會指向不存在/錯誤的證據。
    const nextPath = location.pathname.replace(/^\/agent\/\d+/, `/agent/${agentId}`)
    const current = new URLSearchParams(location.search)
    const kept = new URLSearchParams()
    for (const key of ['view', 'panel', 'cap']) {
      const value = current.get(key)
      if (value != null) kept.set(key, value)
    }
    const search = kept.toString()
    navigate(
      `${nextPath === location.pathname ? ROUTES.apps.agent(agentId) : nextPath}${search ? `?${search}` : ''}`,
    )
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (filtered.length === 0) return
      const delta = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((index) => (index + delta + filtered.length) % filtered.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const target = filtered[activeIndex]
      if (target) selectAgent(target.id)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      triggerRef.current?.focus()
    }
  }

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-testid="agent-switcher-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={t('agentSwitcher.label')}
        title={t('agentSwitcher.label')}
        onClick={() => {
          if (!open) {
            setQuery('')
            setActiveIndex(Math.max(0, agents.findIndex((item) => item.id === currentAgentId)))
          }
          setOpen((value) => !value)
        }}
        className="admin-focus-ring inline-flex h-[var(--admin-control-height)] max-w-[11rem] items-center gap-1.5 rounded-v5-sm border border-v5-border px-2.5 text-v5-base font-medium text-admin transition-colors hover:bg-v5-hover max-sm:h-11 sm:max-w-[14rem]"
      >
        <Bot className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
        <span className="min-w-0 truncate">{triggerLabel}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-admin-muted transition', open && 'rotate-180')} aria-hidden />
      </button>

      {open ? (
        <div
          data-testid="agent-switcher-dropdown"
          className="shadow-admin-pop absolute z-30 mt-2 w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-v5-lg border border-admin bg-admin-surface max-sm:fixed max-sm:left-4 max-sm:right-4 max-sm:top-14 max-sm:w-auto sm:left-0"
        >
          <div className="flex items-center gap-2 border-b border-admin-subtle px-3">
            <Search className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActiveIndex(0)
              }}
              onKeyDown={onInputKeyDown}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={filtered[activeIndex] ? `${listId}-${filtered[activeIndex].id}` : undefined}
              aria-label={t('agentSwitcher.search')}
              placeholder={t('agentSwitcher.search')}
              data-testid="agent-switcher-search"
              className="h-11 min-w-0 flex-1 bg-transparent text-v5-base text-admin outline-none placeholder:text-admin-muted sm:h-10"
            />
          </div>
          <ul id={listId} role="listbox" aria-label={t('agentSwitcher.label')} className="max-h-[min(22rem,60dvh)] overflow-y-auto py-1">
            {agentsQuery.isPending ? (
              <li className="px-3 py-2.5 text-v5-base text-admin-muted">{t('agentSwitcher.loading')}</li>
            ) : agentsQuery.isError ? (
              <li role="alert" className="px-3 py-2.5 text-v5-base text-danger-emphasis">
                {t('agentSwitcher.loadFailed')}
              </li>
            ) : filtered.length === 0 ? (
              <li className="px-3 py-2.5 text-v5-base text-admin-muted">{t('agentSwitcher.empty')}</li>
            ) : (
              filtered.map((item, index) => {
                const isCurrent = item.id === currentAgentId
                const live = liveByAgent.get(item.id)
                return (
                  <li
                    key={item.id}
                    id={`${listId}-${item.id}`}
                    role="option"
                    aria-selected={isCurrent}
                    data-agent-switcher-option={item.id}
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-2 px-3 py-1.5 sm:min-h-0',
                      index === activeIndex && 'bg-v5-hover',
                      isCurrent && 'font-semibold text-admin',
                    )}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectAgent(item.id)}
                  >
                    <span
                      className={cn(
                        'h-[7px] w-[7px] shrink-0 rounded-full',
                        item.status === 'ACTIVE' ? 'bg-success' : 'bg-admin-muted opacity-50',
                      )}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-v5-base text-admin">{item.agentName}</span>
                      <span className="block truncate text-v5-sm text-v5-tertiary">
                        <span className="font-mono">{item.agentCode}</span>
                        {' · '}
                        {tSites(`status.${item.status}`, { defaultValue: item.status })}
                        {live != null ? ` · Live r${live}` : ''}
                      </span>
                    </span>
                    {isCurrent ? <Check className="h-4 w-4 shrink-0 text-admin-muted" aria-hidden /> : null}
                  </li>
                )
              })
            )}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
