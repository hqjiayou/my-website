import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from '@codemirror/search'
import { EditorState, StateEffect } from '@codemirror/state'
import { EditorView, type Panel } from '@codemirror/view'

import i18n from '@/i18n'

/**
 * Prompt 编辑器的 V4 查找 / 替换栏（替代 CodeMirror 默认的未样式化 .cm-search 面板）。
 * 仍走 @codemirror/search 的面板机制（search({ createPanel })），所以 Mod-F、查找按钮、Esc 的开关行为不变；
 * 样式类定义在 assets/styles/theme.css 的 .cm-v4-search*。
 */

type SearchLabels = {
  find: string
  findPlaceholder: string
  replace: string
  replacePlaceholder: string
  next: string
  previous: string
  matchCase: string
  regexp: string
  wholeWord: string
  replaceOne: string
  replaceAll: string
  close: string
  toggleReplace: string
  noResults: string
  invalidRegexp: string
  matchCount: string
}

function labels(): SearchLabels {
  const t = (key: keyof SearchLabels) => i18n.t('prompts.search.' + key, { ns: 'aiAdmin' })
  return {
    find: t('find'),
    findPlaceholder: t('findPlaceholder'),
    replace: t('replace'),
    replacePlaceholder: t('replacePlaceholder'),
    next: t('next'),
    previous: t('previous'),
    matchCase: t('matchCase'),
    regexp: t('regexp'),
    wholeWord: t('wholeWord'),
    replaceOne: t('replaceOne'),
    replaceAll: t('replaceAll'),
    close: t('close'),
    toggleReplace: t('toggleReplace'),
    noResults: t('noResults'),
    invalidRegexp: t('invalidRegexp'),
    matchCount: t('matchCount'),
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg'

// Lucide 图标路径（stroke 2，14px）。面板是原生 DOM，不能直接挂 React 组件。
const ICONS = {
  search: ['m21 21-4.34-4.34', 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z'],
  up: ['m18 15-6-6-6 6'],
  down: ['m6 9 6 6 6-6'],
  right: ['m9 18 6-6-6-6'],
  close: ['M18 6 6 18', 'm6 6 12 12'],
} as const

function icon(name: keyof typeof ICONS): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('cm-v4-search-icon')
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', d)
    svg.appendChild(path)
  }
  return svg
}

function button(className: string, onClick: () => void): HTMLButtonElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = className
  el.addEventListener('click', onClick)
  return el
}

type MatchStats = { total: number; current: number; capped: boolean }

const MATCH_LIMIT = 5000

function matchStats(state: EditorState, query: SearchQuery): MatchStats | null {
  if (!query.search || !query.valid) return null
  const sel = state.selection.main
  let total = 0
  let current = 0
  let capped = false
  try {
    const cursor = query.getCursor(state)
    for (let step = cursor.next(); !step.done; step = cursor.next()) {
      total += 1
      if (step.value.from === sel.from && step.value.to === sel.to) current = total
      if (total >= MATCH_LIMIT) {
        capped = true
        break
      }
    }
  } catch {
    return null
  }
  return { total, current, capped }
}

export function createV4SearchPanel(view: EditorView): Panel {
  const dom = document.createElement('div')
  dom.className = 'cm-v4-search'
  dom.dataset.testid = 'prompt-search-bar'

  let query = getSearchQuery(view.state)
  let replaceOpen = false

  // —— 查找行 ——
  const findRow = document.createElement('div')
  findRow.className = 'cm-v4-search-row'

  const replaceToggle = button('cm-v4-search-btn cm-v4-search-expand', () => {
    replaceOpen = !replaceOpen
    syncReplaceVisibility()
    if (replaceOpen) replaceField.focus()
  })
  replaceToggle.appendChild(icon('right'))
  replaceToggle.setAttribute('aria-expanded', 'false')

  const findField = document.createElement('div')
  findField.className = 'cm-v4-search-field'
  findField.appendChild(icon('search'))
  const findInput = document.createElement('input')
  findInput.type = 'text'
  findInput.className = 'cm-v4-search-input'
  findInput.setAttribute('main-field', 'true')
  findInput.autocomplete = 'off'
  findInput.spellcheck = false
  findField.appendChild(findInput)

  const count = document.createElement('span')
  count.className = 'cm-v4-search-count'
  count.setAttribute('role', 'status')
  count.setAttribute('aria-live', 'polite')

  const prevBtn = button('cm-v4-search-btn', () => {
    findPrevious(view)
    findInput.focus()
  })
  prevBtn.appendChild(icon('up'))
  const nextBtn = button('cm-v4-search-btn', () => {
    findNext(view)
    findInput.focus()
  })
  nextBtn.appendChild(icon('down'))

  const toggles = document.createElement('div')
  toggles.className = 'cm-v4-search-toggles'
  toggles.setAttribute('role', 'group')
  const mkToggle = (text: string, key: 'caseSensitive' | 'regexp' | 'wholeWord') => {
    const el = button('cm-v4-search-chip', () => {
      commit({ [key]: !query[key] })
      findInput.focus()
    })
    el.textContent = text
    el.dataset.option = key
    el.setAttribute('aria-pressed', 'false')
    toggles.appendChild(el)
    return el
  }
  const caseChip = mkToggle('Aa', 'caseSensitive')
  const regexpChip = mkToggle('.*', 'regexp')
  const wordChip = mkToggle('ab', 'wholeWord')
  wordChip.classList.add('cm-v4-search-chip-word')

  const closeBtn = button('cm-v4-search-btn cm-v4-search-close', () => {
    closeSearchPanel(view)
  })
  closeBtn.appendChild(icon('close'))

  findRow.append(replaceToggle, findField, count, prevBtn, nextBtn, toggles, closeBtn)

  // —— 替换行 ——
  const replaceRow = document.createElement('div')
  replaceRow.className = 'cm-v4-search-row cm-v4-search-replace'
  const replaceSpacer = document.createElement('span')
  replaceSpacer.className = 'cm-v4-search-expand'
  replaceSpacer.setAttribute('aria-hidden', 'true')
  const replaceField = document.createElement('div')
  replaceField.className = 'cm-v4-search-field'
  const replaceInput = document.createElement('input')
  replaceInput.type = 'text'
  replaceInput.className = 'cm-v4-search-input'
  replaceInput.autocomplete = 'off'
  replaceInput.spellcheck = false
  replaceField.appendChild(replaceInput)
  const replaceOneBtn = button('cm-v4-search-text-btn', () => {
    replaceNext(view)
  })
  const replaceAllBtn = button('cm-v4-search-text-btn', () => {
    replaceAll(view)
  })
  replaceRow.append(replaceSpacer, replaceField, replaceOneBtn, replaceAllBtn)

  dom.append(findRow, replaceRow)

  function editable() {
    return !view.state.readOnly && view.state.facet(EditorView.editable)
  }

  function syncReplaceVisibility() {
    const canReplace = editable()
    replaceToggle.hidden = !canReplace
    replaceSpacer.hidden = false
    replaceRow.hidden = !canReplace || !replaceOpen
    replaceToggle.setAttribute('aria-expanded', replaceOpen && canReplace ? 'true' : 'false')
    replaceToggle.classList.toggle('is-open', replaceOpen && canReplace)
  }

  function commit(patch: Partial<{ search: string; replace: string; caseSensitive: boolean; regexp: boolean; wholeWord: boolean }>) {
    const next = new SearchQuery({
      search: patch.search ?? findInput.value,
      replace: patch.replace ?? replaceInput.value,
      caseSensitive: patch.caseSensitive ?? query.caseSensitive,
      regexp: patch.regexp ?? query.regexp,
      wholeWord: patch.wholeWord ?? query.wholeWord,
    })
    if (next.eq(query)) return
    view.dispatch({ effects: setSearchQuery.of(next) })
    // 查询变化后若当前选区不是匹配项，跳到光标之后的第一个匹配，计数显示为 1/N 而不是 –/N。
    const stats = matchStats(view.state, next)
    if (stats && stats.total > 0 && stats.current === 0) findNext(view)
  }

  function render() {
    const l = labels()
    dom.setAttribute('aria-label', l.find)
    findInput.placeholder = l.findPlaceholder
    findInput.setAttribute('aria-label', l.find)
    replaceInput.placeholder = l.replacePlaceholder
    replaceInput.setAttribute('aria-label', l.replace)
    prevBtn.setAttribute('aria-label', l.previous)
    prevBtn.title = l.previous
    nextBtn.setAttribute('aria-label', l.next)
    nextBtn.title = l.next
    closeBtn.setAttribute('aria-label', l.close)
    closeBtn.title = l.close
    replaceToggle.setAttribute('aria-label', l.toggleReplace)
    replaceToggle.title = l.toggleReplace
    toggles.setAttribute('aria-label', l.find)
    for (const [chip, label] of [
      [caseChip, l.matchCase],
      [regexpChip, l.regexp],
      [wordChip, l.wholeWord],
    ] as const) {
      chip.setAttribute('aria-label', label)
      chip.title = label
    }
    replaceOneBtn.textContent = l.replaceOne
    replaceAllBtn.textContent = l.replaceAll

    caseChip.setAttribute('aria-pressed', String(query.caseSensitive))
    regexpChip.setAttribute('aria-pressed', String(query.regexp))
    wordChip.setAttribute('aria-pressed', String(query.wholeWord))

    const stats = matchStats(view.state, query)
    count.classList.remove('is-empty')
    if (!query.search) {
      count.textContent = ''
    } else if (!query.valid || stats == null) {
      count.textContent = l.invalidRegexp
      count.classList.add('is-empty')
    } else if (stats.total === 0) {
      count.textContent = l.noResults
      count.classList.add('is-empty')
    } else {
      const total = stats.capped ? stats.total + '+' : String(stats.total)
      count.textContent = stats.current > 0 ? stats.current + '/' + total : '–/' + total
    }
    const disabled = !stats || stats.total === 0
    prevBtn.disabled = disabled
    nextBtn.disabled = disabled
    replaceOneBtn.disabled = disabled
    replaceAllBtn.disabled = disabled
    syncReplaceVisibility()
  }

  function syncFromState() {
    query = getSearchQuery(view.state)
    if (findInput.value !== query.search) findInput.value = query.search
    if (replaceInput.value !== query.replace) replaceInput.value = query.replace
  }

  findInput.addEventListener('input', () => commit({ search: findInput.value }))
  replaceInput.addEventListener('input', () => commit({ replace: replaceInput.value }))

  const onKey = (event: KeyboardEvent) => {
    if (event.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeSearchPanel(view)
      view.focus()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (event.target === replaceInput) {
        replaceNext(view)
        return
      }
      if (event.shiftKey) findPrevious(view)
      else findNext(view)
    }
  }
  dom.addEventListener('keydown', onKey)

  const onLanguage = () => render()
  i18n.on('languageChanged', onLanguage)

  syncFromState()
  render()

  return {
    dom,
    top: true,
    mount() {
      findInput.select()
    },
    update(update) {
      const queryChanged = update.transactions.some((tr) =>
        tr.effects.some((effect: StateEffect<unknown>) => effect.is(setSearchQuery)),
      )
      if (queryChanged) syncFromState()
      if (queryChanged || update.docChanged || update.selectionSet || update.transactions.length > 0) {
        query = getSearchQuery(update.state)
        render()
      }
    },
    destroy() {
      i18n.off('languageChanged', onLanguage)
    },
  }
}
