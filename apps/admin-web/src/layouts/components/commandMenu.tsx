import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CornerDownLeft, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'

import { agentApi, aiApi } from '@/api'
import { registerModalLayer } from '@/components/admin/modalLayer'
import {
  v5GhostButtonClass,
  v5PrimaryButtonClass,
  v5SecondaryButtonClass,
} from '@/components/admin/v5Controls'
import { ConfirmDialog } from '@/components/page/confirmDialog'
import { hasUnsavedDirtyForAgent } from '@/hooks/unsavedDirtyStore'
import { appendAuditLog, bumpIntentStat, loadAuditLog, type AuditEntry } from '@/lib/auditLog'
import { cn } from '@/lib/cn'
import { INBOX_QUERY_KEY } from '@/pages/inbox/inboxSources'
import { ROUTES } from '@/router/config/routePaths'
import { useAuthStore } from '@/stores/authStore'
import { queryKeys } from '@/utils/http/queryKeys'
import { buildSidebarEntries } from '@/utils/menu'
import { createMenuLabelResolver } from '@/utils/menuLabel'

import { COMMAND_MENU_OPEN_EVENT } from './commandMenuEvents'
import { executeIntent, previewIntent, requiresIntentConfirmation } from './intentActions'
import { parseIntent, type ParsedIntent } from './intentParser'

interface CommandItem {
  id: string
  label: string
  group: string
  path: string
}

function intentSignature(intent: ParsedIntent): string {
  return JSON.stringify(intent)
}

/**
 * V6 意圖命令層：⌘K 兩段式——上段白名單意圖（diff 預覽＋可撤銷＋審計），下段跳轉（V5 原樣）。
 * 解析器純規則不上 LLM；解析不出就降級，絕不猜著執行。不可逆動作走 §11.4 確認框。
 */
export function CommandMenu() {
  const { t } = useTranslation('layout')
  const { t: tNav } = useTranslation('nav')
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const menus = useAuthStore((state) => state.menus)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  /** -1 = 意圖卡；>=0 = 跳轉項索引 */
  const [active, setActive] = useState(0)
  const [executing, setExecuting] = useState(false)
  const [execError, setExecError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  /** 確認框打開時凍結的 publish 前置條件（所見 live）；確認期間預覽刷新不改它。 */
  const [frozenExpectedLive, setFrozenExpectedLive] = useState<number | undefined>(undefined)
  const [audit, setAudit] = useState<AuditEntry[]>(() => loadAuditLog())
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const notUnderstoodFor = useRef<string>('')

  const items = useMemo<CommandItem[]>(() => {
    const out: CommandItem[] = [
      { id: 'agents', label: tNav('items.sites'), group: t('commandMenu.groupGo'), path: ROUTES.apps.sites },
      { id: 'agent-create', label: tNav('items.agentCreate'), group: t('commandMenu.groupGo'), path: ROUTES.apps.agentCreate },
    ]
    const seen = new Set(out.map((item) => item.path))
    for (const entry of buildSidebarEntries(menus, createMenuLabelResolver(tNav))) {
      const links = entry.type === 'group' ? entry.children : [entry]
      const group = entry.type === 'group' ? entry.label : t('commandMenu.groupGo')
      for (const link of links) {
        if (seen.has(link.path)) continue
        seen.add(link.path)
        out.push({ id: link.id, label: link.label, group, path: link.path })
      }
    }
    return out
  }, [menus, t, tNav])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter((item) => `${item.label} ${item.group} ${item.path}`.toLowerCase().includes(q))
  }, [items, query])

  const contextQuery = useQuery({
    queryKey: ['intent-context'],
    enabled: open,
    staleTime: 30_000,
    queryFn: async () => {
      const [agents, presets, lessons] = await Promise.all([
        agentApi.listSites({ pageNum: 1, pageSize: 100 }),
        aiApi.listChainPresets().catch(() => []),
        aiApi.listExperienceLessons('PENDING').catch(() => []),
      ])
      return {
        agents: agents.records.map((a) => ({
          id: a.id,
          agentName: a.agentName,
          agentCode: a.agentCode,
          status: a.status,
          version: a.version,
        })),
        presets: presets.map((p) => ({ id: p.id, name: p.name, entryIds: p.entryIds })),
        pendingLessons: lessons.map((l) => ({
          id: l.id,
          title: l.title,
          sourceAgentId: l.sourceAgentId,
        })),
      }
    },
  })

  const parse = useMemo(() => {
    if (!contextQuery.data) return { state: 'none' as const }
    return parseIntent(query, contextQuery.data)
  }, [query, contextQuery.data])

  const intent = parse.state === 'parsed' ? parse.intent : null

  // 輸入變化時重置選中：意圖卡在場默認選意圖，否則選第一跳轉項（render 期調整，避免 effect 級聯）
  const [prevQuery, setPrevQuery] = useState(query)
  const [prevIntentKey, setPrevIntentKey] = useState('')
  const intentKey = intent ? intentSignature(intent) : ''
  if (prevQuery !== query) {
    setPrevQuery(query)
    setPrevIntentKey(intentKey)
    setActive(intent ? -1 : 0)
    setExecError(null)
  } else if (prevIntentKey !== intentKey) {
    // 上下文異步到達後意圖才解析出來：默認選中意圖卡
    setPrevIntentKey(intentKey)
    if (intent) setActive(-1)
  }
  useEffect(() => {
    if (parse.state === 'not-understood' && notUnderstoodFor.current !== query) {
      notUnderstoodFor.current = query
      bumpIntentStat('notUnderstood')
    }
  }, [parse.state, query])

  const previewQuery = useQuery({
    queryKey: ['intent-preview', intent ? intentSignature(intent) : ''],
    enabled: open && intent != null,
    staleTime: 5_000,
    queryFn: () => previewIntent(intent as ParsedIntent, t),
  })

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
    setActive(0)
    setConfirming(false)
    setFrozenExpectedLive(undefined)
    setExecError(null)
  }, [])

  // V6 燈下模式：意圖層打開時背景降飽和壓亮（取代純遮罩），關閉還原
  useEffect(() => {
    if (!open) return
    document.documentElement.dataset.lamp = 'intent'
    return () => {
      delete document.documentElement.dataset.lamp
    }
  }, [open])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((value) => !value)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(COMMAND_MENU_OPEN_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(COMMAND_MENU_OPEN_EVENT, onOpen)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const release = registerModalLayer({
      panel: panelRef.current,
      onEscape: close,
    })
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => {
      window.clearTimeout(timer)
      release()
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus?.()
      }
    }
  }, [open, close])

  if (!open) return null

  const go = (item: CommandItem | undefined) => {
    if (!item) return
    close()
    navigate(item.path)
  }

  const runIntent = async () => {
    if (!intent || executing) return
    setExecuting(true)
    setExecError(null)
    try {
      const outcome = await executeIntent(intent, t, {
        // publish：用確認框打開時凍結的前置條件 + 該 Agent 的 dirty（與頂欄發布同口徑攔截）。
        expectedLiveRevisionNo: frozenExpectedLive,
        dirty: intent.kind === 'publish' ? hasUnsavedDirtyForAgent(intent.agent.id) : undefined,
      })
      bumpIntentStat('executed')
      setAudit(
        appendAuditLog({ at: Date.now(), intent: intent.kind, summary: outcome.summary, ok: true }),
      )
      void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY })
      if (intent.kind === 'publish') {
        // Publish 改了 live：修訂列表與工作副本判定一併失效（同正規入口口徑）。
        void queryClient.invalidateQueries({
          queryKey: queryKeys.sites.ai.publishedRevisions(intent.agent.id),
        })
        void queryClient.invalidateQueries({
          queryKey: queryKeys.sites.ai.workingCopySnapshot(intent.agent.id),
        })
      }
      void queryClient.invalidateQueries({ queryKey: ['intent-context'] })
      close()
      if (outcome.navigateTo) {
        navigate(outcome.navigateTo)
        return
      }
      toast.success(`${t('commandMenu.intent.done')}：${outcome.summary}`, {
        action: outcome.undo
          ? {
              label: t('commandMenu.intent.undo'),
              onClick: () => {
                void outcome
                  .undo?.()
                  .then(() => toast.success(t('commandMenu.intent.undone')))
                  .catch(() => toast.error(t('commandMenu.intent.failed')))
              },
            }
          : undefined,
      })
    } catch (err) {
      setAudit(
        appendAuditLog({
          at: Date.now(),
          intent: intent.kind,
          summary: err instanceof Error ? err.message : String(err),
          ok: false,
        }),
      )
      setExecError(err instanceof Error ? err.message : t('commandMenu.intent.failed'))
      setConfirming(false)
    } finally {
      setExecuting(false)
    }
  }

  const requestExecute = () => {
    if (!intent) return
    // 預覽未回來/失敗時不執行（#298 UoW-3）：Enter 不得繞過 diff 預覽直執行，
    // 執行按鈕同口徑禁用；不可逆/批准類 Enter 只開確認框，確認需顯式點擊。
    if (!previewQuery.data) return
    if (intent.kind === 'publish' && hasUnsavedDirtyForAgent(intent.agent.id)) {
      // 與頂欄同口徑：有未保存修改先保存，不開確認框、不發布舊工作副本。
      setExecError(t('commandMenu.intent.publishDirty'))
      return
    }
    if (requiresIntentConfirmation(intent) || previewQuery.data.irreversible) {
      // 打開確認框即凍結所見 live 前置條件，發布只用凍結值。
      setFrozenExpectedLive(previewQuery.data.expectedLiveRevisionNo)
      setConfirming(true)
      return
    }
    void runIntent()
  }

  const onInputKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // IME 組字中 Enter 是選詞不是執行/跳轉（keyCode 229 為部分瀏覽器組字碼）
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    const min = intent ? -1 : 0
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((i) => Math.min(i + 1, filtered.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => Math.max(i - 1, min))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (active === -1 && intent) requestExecute()
      else go(filtered[active])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }

  let lastGroup = ''
  // 燈下模式 filter 加在 #root，面板 portal 到 body 才不被一起調暗
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]" data-testid="command-menu">
      <div className="absolute inset-0 bg-[var(--v5-overlay)]" aria-hidden onClick={close} />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t('commandMenu.title')}
        className="relative w-full max-w-[620px] overflow-hidden rounded-v5-lg border border-v5-border bg-v5-elevated shadow-v5-pop"
      >
        <div className="flex h-[52px] items-center gap-2 border-b border-v5-border px-3">
          <Search className="h-4 w-4 text-v5-tertiary" aria-hidden />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-menu-list"
            aria-activedescendant={active >= 0 && filtered[active] ? `cmd-${filtered[active].id}` : undefined}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onInputKey}
            placeholder={t('commandMenu.intent.placeholder')}
            className="h-full min-w-0 flex-1 bg-transparent text-v5-section font-normal text-v5-text outline-none"
          />
          <kbd className="rounded-v5-xs border border-v5-border px-1.5 text-v5-label text-v5-tertiary">Esc</kbd>
        </div>

        {intent ? (
          <section className="border-b border-v5-border px-3 py-2.5" data-intent-section>
            <p className="pb-1.5 text-v5-label text-v5-tertiary">{t('commandMenu.intent.section')}</p>
            <div
              className={cn(
                'rounded-v5-md border border-v5-accent bg-v5-selected px-3.5 py-3',
                active === -1 && 'ring-1 ring-v5-accent',
              )}
              data-intent-card={intent.kind}
            >
              <p className="font-mono text-v5-sm text-v5-text">
                {previewQuery.data?.line ?? '…'}
              </p>
              <p className="mt-0.5 text-v5-sm text-v5-secondary">{previewQuery.data?.impact ?? ''}</p>
              {execError ? (
                <p role="alert" className="mt-1.5 text-v5-sm text-v5-danger">
                  {execError}
                </p>
              ) : null}
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  className={v5PrimaryButtonClass}
                  disabled={executing || !previewQuery.data}
                  onClick={requestExecute}
                >
                  {t('commandMenu.intent.execute')}
                </button>
                <button type="button" className={v5SecondaryButtonClass} onClick={close}>
                  {t('commandMenu.intent.cancel')}
                </button>
                <span className="ml-auto text-v5-label text-v5-tertiary">
                  {t('commandMenu.intent.hint')}
                </span>
              </div>
            </div>
          </section>
        ) : parse.state === 'missing-agent' ? (
          <section className="border-b border-v5-border px-3 py-2.5" data-intent-missing>
            <p className="pb-1.5 text-v5-sm text-v5-secondary">{t('commandMenu.intent.missingAgent')}</p>
            <div className="flex flex-wrap gap-1.5">
              {parse.candidates.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={v5GhostButtonClass}
                  onClick={() => setQuery((q) => `${q.trim()} ${a.agentName}`)}
                >
                  {a.agentName}
                </button>
              ))}
            </div>
          </section>
        ) : parse.state === 'missing-value' ? (
          <p className="border-b border-v5-border px-3 py-2.5 text-v5-sm text-v5-secondary" data-intent-missing>
            {t('commandMenu.intent.missingValue')}
          </p>
        ) : parse.state === 'negated' ? (
          <p className="border-b border-v5-border px-3 py-2.5 text-v5-sm text-v5-secondary" data-intent-negated>
            {t('commandMenu.intent.negated')}
          </p>
        ) : parse.state === 'multi-intent' ? (
          <p className="border-b border-v5-border px-3 py-2.5 text-v5-sm text-v5-secondary" data-intent-multi>
            {t('commandMenu.intent.multiIntent')}
          </p>
        ) : parse.state === 'invalid-value' ? (
          <p className="border-b border-v5-border px-3 py-2.5 text-v5-sm text-v5-secondary" data-intent-invalid>
            {t('commandMenu.intent.invalidValue')}
          </p>
        ) : parse.state === 'ambiguous' ? (
          <section className="border-b border-v5-border px-3 py-2.5" data-intent-ambiguous>
            <p className="pb-1.5 text-v5-sm text-v5-secondary">{t('commandMenu.intent.ambiguous')}</p>
            <div className="flex flex-wrap gap-1.5">
              {parse.candidates.map((c) => (
                <button
                  key={c.token}
                  type="button"
                  className={v5GhostButtonClass}
                  onClick={() => setQuery((q) => `${q.trim()} ${c.token}`)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </section>
        ) : parse.state === 'not-understood' ? (
          <p className="border-b border-v5-border px-3 py-2 text-v5-sm text-v5-tertiary" data-intent-not-understood>
            {t('commandMenu.intent.notUnderstood')}
          </p>
        ) : null}

        <ul id="command-menu-list" role="listbox" className="max-h-[320px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <li className="px-3 py-6 text-center text-v5-sm text-v5-secondary">{t('commandMenu.empty')}</li>
          ) : (
            filtered.map((item, index) => {
              const header = item.group !== lastGroup ? item.group : null
              lastGroup = item.group
              return (
                <li key={item.id} role="presentation">
                  {header ? <p className="px-2 pt-2 pb-1 text-v5-label text-v5-tertiary">{header}</p> : null}
                  <div
                    id={`cmd-${item.id}`}
                    role="option"
                    aria-selected={index === active}
                    onMouseMove={() => setActive(index)}
                    onClick={() => go(item)}
                    className={cn(
                      'flex h-v5-md cursor-pointer items-center gap-2 rounded-v5-sm px-2 text-v5-base text-v5-text',
                      index === active && 'bg-v5-selected',
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    <span className="truncate text-v5-sm text-v5-tertiary">{item.path}</span>
                    {index === active ? <CornerDownLeft className="h-3.5 w-3.5 text-v5-tertiary" aria-hidden /> : null}
                  </div>
                </li>
              )
            })
          )}
        </ul>

        {audit.length > 0 ? (
          <footer className="border-t border-v5-border px-3 py-2" data-intent-audit>
            <p className="pb-0.5 text-v5-label text-v5-tertiary">{t('commandMenu.intent.recent')}</p>
            {audit.slice(0, 3).map((entry) => (
              <p key={entry.at} className="truncate font-mono text-v5-label text-v5-tertiary">
                {new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{' '}
                {entry.summary} {entry.ok ? '✓' : '✗'}
              </p>
            ))}
          </footer>
        ) : null}
      </div>

      {confirming && intent && previewQuery.data ? (
        <ConfirmDialog
          title={t('commandMenu.intent.confirmTitle')}
          description={`${previewQuery.data.line}。${previewQuery.data.impact}`}
          confirmLabel={t('commandMenu.intent.execute')}
          danger
          pending={executing}
          error={execError}
          onConfirm={() => void runIntent()}
          onCancel={() => {
            setConfirming(false)
            setFrozenExpectedLive(undefined)
          }}
        />
      ) : null}
    </div>,
    document.body,
  )
}
