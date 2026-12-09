import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import { oneDark } from '@codemirror/theme-one-dark'
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderExt,
} from '@codemirror/view'
import { useEffect, useRef } from 'react'

import { cn } from '@/lib/cn'
import { useAdminPreferencesStore } from '@/stores/adminPreferencesStore'

type MarkdownPromptEditorProps = {
  value: string
  onChange: (value: string) => void
  ariaLabel: string
  placeholder?: string
  maxLength?: number
  className?: string
  minHeightClassName?: string
}

/**
 * Prompt 主编辑器：CodeMirror 6 + Markdown，行号与换行，吃满可用高度。
 * 外部 value 变化时同步（如套用模板）；输入走 onChange，不在此做业务校验。
 */
export function MarkdownPromptEditor({
  value,
  onChange,
  ariaLabel,
  placeholder,
  maxLength = 8000,
  className,
  minHeightClassName = 'min-h-[320px]',
}: MarkdownPromptEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const themeMode = useAdminPreferencesStore((state) => state.preferences.themeMode)
  const isDark =
    themeMode === 'dark' ||
    (themeMode === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const updateListener = EditorView.updateListener.of((update) => {
      if (!update.docChanged) return
      let next = update.state.doc.toString()
      if (next.length > maxLength) {
        next = next.slice(0, maxLength)
        update.view.dispatch({
          changes: { from: 0, to: update.state.doc.length, insert: next },
        })
      }
      onChangeRef.current(next)
    })

    const extensions = [
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      bracketMatching(),
      markdown(),
      syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
      EditorView.lineWrapping,
      keymap.of([...defaultKeymap, ...historyKeymap]),
      updateListener,
      EditorView.contentAttributes.of({ 'aria-label': ariaLabel }),
      EditorView.theme({
        '&': {
          height: '100%',
          fontSize: '13px',
          backgroundColor: 'transparent',
        },
        '.cm-scroller': {
          fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
          lineHeight: '25px',
          overflow: 'auto',
        },
        '.cm-content': {
          padding: '12px 0',
          caretColor: 'rgb(var(--foreground))',
          color: 'rgb(var(--foreground))',
        },
        '.cm-gutters': {
          backgroundColor: 'transparent',
          borderRight: '1px solid rgb(var(--border-subtle))',
          color: 'rgb(var(--muted-foreground))',
        },
        '.cm-activeLine': {
          backgroundColor: 'rgb(var(--card-muted))',
        },
        '.cm-activeLineGutter': {
          backgroundColor: 'rgb(var(--card-muted))',
        },
      }),
      ...(placeholder ? [placeholderExt(placeholder)] : []),
      ...(isDark ? [oneDark] : []),
    ]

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
    // 主题切换时重建编辑器；value 同步见下方 effect。
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount/theme only
  }, [ariaLabel, isDark, maxLength, placeholder])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const current = view.state.doc.toString()
    if (current === value) return
    view.dispatch({
      changes: { from: 0, to: current.length, insert: value },
    })
  }, [value])

  return (
    <div
      ref={hostRef}
      className={cn('h-full w-full overflow-hidden bg-admin-surface', minHeightClassName, className)}
    />
  )
}
