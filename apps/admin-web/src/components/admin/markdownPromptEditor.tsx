import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, Transaction } from '@codemirror/state'
import { oneDarkHighlightStyle } from '@codemirror/theme-one-dark'
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderExt,
} from '@codemirror/view'
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

import { cn } from '@/lib/cn'
import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'

import { limitInsertToMaxLength, shouldApplyExternalValue } from './markdownPromptEditorLogic'
import { createV4SearchPanel } from './markdownPromptSearchPanel'

export type MarkdownPromptEditorHandle = {
  openFind: () => void
}

type MarkdownPromptEditorProps = {
  value: string
  onChange: (value: string) => void
  ariaLabel: string
  placeholder?: string
  maxLength?: number
  /** 模板套用 / 放弃修改等：递增后重建文档状态并清空撤销历史。 */
  documentEpoch?: number
  readOnly?: boolean
  className?: string
  minHeightClassName?: string
  /** 文档式编辑：关掉行号与当前行高亮（Build 默认）。 */
  showLineNumbers?: boolean
  /** 随内容增高：min 12rem / max 60vh，超出后编辑器内部滚动。 */
  autoHeight?: boolean
}

// V5 暗色编辑器：不用 oneDark 的蓝灰底（#282c34），底透明落在 V5 卡片面上；活动行 / 选区 / 行号 / 占位都走 --v5-*。
// 语法色沿用 oneDark 的高亮表（只取颜色，不取底）。放在 theme compartment 里随主题切换；
// compartment 在下方基础 EditorView.theme 之前，同权重下它的规则优先。
// 占位用 --v5-text-secondary：对「卡片面 + 活动行」底 ≥ 4.5（e2e 04 校验）。
const v5DarkTheme = EditorView.theme(
  {
    '&': { backgroundColor: 'transparent', color: 'var(--v5-text)' },
    '.cm-content': { caretColor: 'var(--v5-text)', color: 'var(--v5-text)' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--v5-text)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
      { backgroundColor: 'color-mix(in srgb, var(--v5-accent) 35%, transparent)' },
    '.cm-activeLine': { backgroundColor: 'var(--v5-bg-hover)' },
    '.cm-activeLineGutter': { backgroundColor: 'var(--v5-bg-hover)' },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      color: 'var(--v5-text-tertiary)',
      borderRight: '1px solid var(--v5-border)',
    },
    '.cm-placeholder': { color: 'var(--v5-text-secondary)' },
    '.cm-matchingBracket, .cm-nonmatchingBracket': { backgroundColor: 'var(--v5-bg-selected)' },
    '.cm-searchMatch': { backgroundColor: 'var(--warning-muted)' },
  },
  { dark: true },
)

function buildThemeExtensions(isDark: boolean) {
  return isDark ? [v5DarkTheme, syntaxHighlighting(oneDarkHighlightStyle)] : []
}

function buildEditableExtensions(readOnly: boolean) {
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]
}

function buildPlaceholderExtensions(placeholder?: string) {
  return placeholder ? [placeholderExt(placeholder)] : []
}

function maxLengthFilter(maxLength: number) {
  return EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged) return tr
    if (tr.newDoc.length <= maxLength) return tr

    // 单次变更（键入 / 粘贴）截断插入量；复合变更直接拒绝，避免坐标错位砍尾。
    const specs: { from: number; to: number; insert: string }[] = []
    let changeCount = 0
    tr.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
      changeCount += 1
      const raw = inserted.toString()
      const nextInsert = limitInsertToMaxLength(
        tr.startState.doc.length,
        fromA,
        toA,
        raw,
        maxLength,
      )
      specs.push({ from: fromA, to: toA, insert: nextInsert })
    })
    if (changeCount !== 1) return []
    const only = specs[0]
    if (!only || (only.insert === '' && only.from === only.to)) return []
    return [
      {
        changes: only,
        filter: false,
      },
    ]
  })
}

/**
 * Prompt 主编辑器：CodeMirror 6 + Markdown。
 * 主题 / 只读 / placeholder 走 Compartment，避免重建丢文档；外部 value 与 onChange 分流。
 * 全屏编辑：未做。
 */
export const MarkdownPromptEditor = forwardRef<MarkdownPromptEditorHandle, MarkdownPromptEditorProps>(
  function MarkdownPromptEditor(
    {
      value,
      onChange,
      ariaLabel,
      placeholder,
      maxLength = 8000,
      documentEpoch = 0,
      readOnly = false,
      className,
      minHeightClassName = 'min-h-[320px]',
      showLineNumbers = true,
      autoHeight = false,
    },
    ref,
  ) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const lastEmittedRef = useRef(value)
  const themeCompartment = useRef(new Compartment())
  const editableCompartment = useRef(new Compartment())
  const placeholderCompartment = useRef(new Compartment())
  const themeMode = useAdminPreferencesStore((state) => state.preferences.themeMode)
  const isDark =
    themeMode === 'dark' ||
    (themeMode === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)

  useImperativeHandle(ref, () => ({
    openFind: () => {
      const view = viewRef.current
      if (view) openSearchPanel(view)
    },
  }))

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const updateListener = EditorView.updateListener.of((update) => {
      if (!update.docChanged) return
      // 跳过外部同步（不入历史）触发的回写，避免受控环。
      if (update.transactions.some((tr) => tr.annotation(Transaction.addToHistory) === false)) {
        return
      }
      const next = update.state.doc.toString()
      lastEmittedRef.current = next
      onChangeRef.current(next)
    })

    const extensions = [
      ...(showLineNumbers ? [lineNumbers(), highlightActiveLineGutter(), highlightActiveLine()] : []),
      history(),
      bracketMatching(),
      markdown(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      highlightSelectionMatches(),
      // V4 查找 / 替换栏，替代默认未样式化的 .cm-search 面板；面板显示在编辑器顶部。
      search({ top: false, createPanel: createV4SearchPanel }),
      EditorView.lineWrapping,
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
      maxLengthFilter(maxLength),
      updateListener,
      EditorView.contentAttributes.of({ 'aria-label': ariaLabel }),
      themeCompartment.current.of(buildThemeExtensions(isDark)),
      editableCompartment.current.of(buildEditableExtensions(readOnly)),
      placeholderCompartment.current.of(buildPlaceholderExtensions(placeholder)),
      EditorView.theme({
        '&': {
          ...(autoHeight ? { height: 'auto', minHeight: '12rem', maxHeight: '60vh' } : { height: '100%' }),
          fontSize: '13px',
          backgroundColor: 'transparent',
        },
        '.cm-scroller': {
          fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
          lineHeight: '25px',
          overflow: 'auto',
        },
        '.cm-content': {
          padding: showLineNumbers ? '12px 0' : '12px 14px',
          caretColor: 'rgb(var(--foreground))',
          color: 'rgb(var(--foreground))',
        },
        '.cm-gutters': {
          backgroundColor: 'transparent',
          borderRight: '1px solid rgb(var(--border-subtle))',
          color: 'rgb(var(--muted-foreground))',
        },
        '.cm-placeholder': {
          color: 'rgb(var(--muted-foreground))',
        },
        '.cm-activeLine': {
          backgroundColor: 'rgb(var(--card-muted))',
        },
        '.cm-activeLineGutter': {
          backgroundColor: 'rgb(var(--card-muted))',
        },
        '.cm-searchMatch': {
          // --warning-muted 本身就是完整颜色（rgb(...) / 带 alpha），不是三元组，不能再包 rgb()。
          backgroundColor: 'var(--warning-muted)',
        },
        '.cm-searchMatch.cm-searchMatch-selected': {
          backgroundColor: 'rgb(var(--warning) / 0.35)',
        },
      }),
    ]

    lastEmittedRef.current = value
    const state = EditorState.create({
      doc: value,
      extensions,
    })
    const view = new EditorView({ state, parent: host })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
    // documentEpoch：模板/放弃等重置历史；主题等用 Compartment，不进此依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount / epoch / maxLength / aria only
  }, [ariaLabel, documentEpoch, maxLength, showLineNumbers, autoHeight])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: themeCompartment.current.reconfigure(buildThemeExtensions(isDark)),
    })
  }, [isDark])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: editableCompartment.current.reconfigure(buildEditableExtensions(readOnly)),
    })
  }, [readOnly])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: placeholderCompartment.current.reconfigure(buildPlaceholderExtensions(placeholder)),
    })
  }, [placeholder])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const docValue = view.state.doc.toString()
    if (!shouldApplyExternalValue(value, docValue, lastEmittedRef.current)) return
    lastEmittedRef.current = value
    view.dispatch({
      changes: { from: 0, to: docValue.length, insert: value },
      annotations: Transaction.addToHistory.of(false),
    })
  }, [value])

  return (
    <div
      ref={hostRef}
      className={cn('h-full w-full overflow-hidden bg-admin-surface', minHeightClassName, className)}
      data-readonly={readOnly ? 'true' : undefined}
    />
  )
  },
)
