'use client'

import { useCallback, useEffect, useState } from 'react'

import { formatAt } from '@/components/FormattedText'
import { findFormats, formatLayout, toggleFormat, type FormatKind } from '@/lib/textFormatting'

/**
 * Replace part of a textarea's text the way typing would, so the browser's undo still works and the
 * page's own change handler (React, or the admin form) sees the change.
 */
function replaceIn(el: HTMLTextAreaElement, from: number, to: number, insert: string) {
  el.focus()
  el.setSelectionRange(from, to)
  const typed = insert ? document.execCommand('insertText', false, insert) : document.execCommand('delete')
  if (typed && el.value.slice(from, from + insert.length) === insert) return
  // Without execCommand: set the value as the browser would, and announce it.
  const value = el.value.slice(0, from) + insert + el.value.slice(to)
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

const LABEL: Record<FormatKind, string> = { underlined: 'Underline', struck: 'Strike out' }

/**
 * Underline and Strike out buttons for a transcript's textarea (the one with id `targetId`). They
 * write the Transcription Policy's "[underlined: …]" and "[struck: …]" around the selection, or
 * take them off again; the site shows them as real underline and strikethrough. Ctrl/⌘+U and
 * Ctrl/⌘+Shift+X do the same from the keyboard.
 */
export function FormatButtons({ targetId, disabled, variant = 'site' }: { targetId: string; disabled?: boolean; variant?: 'site' | 'admin' }) {
  const [problem, setProblem] = useState<string | null>(null)

  const apply = useCallback(
    (kind: FormatKind) => {
      const el = document.getElementById(targetId)
      if (!(el instanceof HTMLTextAreaElement) || el.disabled || el.readOnly) return
      const edit = toggleFormat(el.value, el.selectionStart, el.selectionEnd, kind)
      if ('error' in edit) {
        setProblem(edit.error)
        return
      }
      setProblem(null)
      replaceIn(el, edit.from, edit.to, edit.insert)
      el.setSelectionRange(edit.selectStart, edit.selectEnd)
    },
    [targetId],
  )

  useEffect(() => {
    const el = document.getElementById(targetId)
    if (!el || disabled) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      const key = e.key.toLowerCase()
      if (key === 'u' && !e.shiftKey) {
        e.preventDefault()
        apply('underlined')
      } else if (key === 'x' && e.shiftKey) {
        e.preventDefault()
        apply('struck')
      }
    }
    el.addEventListener('keydown', onKey)
    return () => el.removeEventListener('keydown', onKey)
  }, [targetId, disabled, apply])

  return (
    <div className={`format-buttons format-buttons-${variant}`} role="group" aria-label="Formatting from the original">
      <button type="button" disabled={disabled} onClick={() => apply('underlined')} aria-keyshortcuts="Control+U Meta+U">
        <u>U</u> {LABEL.underlined}
      </button>
      <button type="button" disabled={disabled} onClick={() => apply('struck')} aria-keyshortcuts="Control+Shift+X Meta+Shift+X">
        <s>S</s> {LABEL.struck}
      </button>
      <span className="format-buttons-hint">
        Select words the original underlines or strikes out. Click again inside a marked passage to remove the marking. Ctrl/⌘+U,
        Ctrl/⌘+Shift+X.
      </span>
      {problem && (
        <span role="alert" className="format-buttons-problem">
          {problem}
        </span>
      )}
    </div>
  )
}

/** The text as the site shows it, struck-out and underlined passages included; opened on request. */
export function FormatPreview({ text, variant = 'site' }: { text: string; variant?: 'site' | 'admin' }) {
  const [open, setOpen] = useState(false)
  const count = findFormats(text).length
  return (
    <details className={`format-preview format-preview-${variant}`} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        Preview with formatting{count ? ` (${count} underlined or struck-out ${count === 1 ? 'passage' : 'passages'})` : ''}
      </summary>
      {open && <div className="format-preview-text">{formatAt(text, 0, formatLayout(text))}</div>}
    </details>
  )
}
