import { CornerDownLeft, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { registerModalLayer } from '@/components/admin/modalLayer'
import { cn } from '@/lib/cn'
import { ROUTES } from '@/router/config/routePaths'
import { useAuthStore } from '@/stores/authStore'
import { buildSidebarEntries } from '@/utils/menu'
import { createMenuLabelResolver } from '@/utils/menuLabel'

import { COMMAND_MENU_OPEN_EVENT } from './commandMenuEvents'

interface CommandItem {
  id: string
  label: string
  group: string
  path: string
}

/**
 * V5 Cmd-K（阶段 1 只做跳转）：⌘K / Ctrl+K 打开，输入过滤，↑↓ 选择，Enter 跳转，Esc 关闭。
 * 候选来自当前用户可见的侧栏菜单（与侧栏同一份权限数据）加 Agent 列表 / 新建 Agent。
 */
export function CommandMenu() {
  const { t } = useTranslation('layout')
  const { t: tNav } = useTranslation('nav')
  const navigate = useNavigate()
  const menus = useAuthStore((state) => state.menus)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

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

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
    setActive(0)
  }, [])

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
    // 压进共享弹层栈：在 SidePeek / FormDialog 之上打开时，Esc 只关命令面板，不误关底层抽屉。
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

  const onInputKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((i) => Math.min(i + 1, filtered.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      go(filtered[active])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    }
  }

  let lastGroup = ''
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]" data-testid="command-menu">
      <div className="absolute inset-0 bg-[var(--v5-overlay)]" aria-hidden onClick={close} />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t('commandMenu.title')}
        className="relative w-full max-w-[560px] overflow-hidden rounded-v5-lg border border-v5-border bg-v5-elevated shadow-v5-pop"
      >
        <div className="flex h-11 items-center gap-2 border-b border-v5-border px-3">
          <Search className="h-4 w-4 text-v5-tertiary" aria-hidden />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-menu-list"
            aria-activedescendant={filtered[active] ? `cmd-${filtered[active].id}` : undefined}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
            }}
            onKeyDown={onInputKey}
            placeholder={t('commandMenu.placeholder')}
            className="h-full min-w-0 flex-1 bg-transparent text-v5-base text-v5-text outline-none"
          />
          <kbd className="rounded-v5-xs border border-v5-border px-1.5 text-v5-label text-v5-tertiary">Esc</kbd>
        </div>
        <ul id="command-menu-list" role="listbox" className="max-h-[360px] overflow-y-auto p-1.5">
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
      </div>
    </div>
  )
}
