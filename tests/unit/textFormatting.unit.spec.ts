import { describe, expect, it } from 'vitest'

import { findFormats, formatLayout, runsIn, toggleFormat, type FormatEdit } from '@/lib/textFormatting'

/** The text with each run shown as ‹marker›, _underlined_, ~struck~ or ~_both_~. */
function show(text: string, from = 0, to = text.length) {
  return runsIn(formatLayout(text), from, to)
    .map((r) => {
      const s = text.slice(r.start, r.end)
      if (r.marker) return `‹${s}›`
      let out = s
      if (r.kinds.includes('underlined')) out = `_${out}_`
      if (r.kinds.includes('struck')) out = `~${out}~`
      return out
    })
    .join('')
}

function edited(text: string, e: FormatEdit | { error: string }) {
  if ('error' in e) throw new Error(e.error)
  return text.slice(0, e.from) + e.insert + text.slice(e.to)
}

describe('formatLayout', () => {
  it('underlines and strikes out, hiding the markers', () => {
    expect(show('you may know that [underlined: Mr. Leo Shen] is here')).toBe('you may know that ‹[underlined: ›_Mr. Leo Shen_‹]› is here')
    expect(show('Dear [struck: Sir] Madam')).toBe('Dear ‹[struck: ›~Sir~‹]› Madam')
  })

  it('leaves the editor’s brackets inside a marked passage unmarked', () => {
    expect(show('[underlined: Dim Sum [small dishes] Menu]')).toBe('‹[underlined: ›_Dim Sum _[small dishes]_ Menu_‹]›')
  })

  it('handles a strikeout inside an underline', () => {
    expect(show('[underlined: one [struck: two] three]')).toBe('‹[underlined: ›_one _‹[struck: ›~_two_~‹]›_ three_‹]›')
  })

  it('leaves other brackets, unmatched brackets and plain text alone', () => {
    expect(show('[page 1]\nMr. Huang [illegible]')).toBe('[page 1]\nMr. Huang [illegible]')
    expect(show('[underlined: never closed')).toBe('[underlined: never closed')
    expect(formatLayout('no markers').runs).toEqual([])
  })

  it('keeps every character, so offsets into the transcript still hold', () => {
    const text = 'a [underlined: b [c] d] e [struck: f]'
    const runs = runsIn(formatLayout(text), 0, text.length)
    expect(runs.map((r) => text.slice(r.start, r.end)).join('')).toBe(text)
  })

  it('shows a piece of the text on its own, as a page or a check mark', () => {
    const text = 'x [underlined: abc] y'
    expect(show(text, 4, 17)).toBe('‹nderlined: ›_ab_')
  })

  it('finds the passages', () => {
    expect(findFormats('a [struck: b] [underlined: c]').map((s) => s.kind)).toEqual(['struck', 'underlined'])
  })
})

describe('toggleFormat', () => {
  const text = 'Dear Mr. Leo Shen, thank you.'

  it('marks the selection, leaving spaces at its edges outside', () => {
    const from = text.indexOf(' Mr.')
    const to = text.indexOf(',')
    const e = toggleFormat(text, from, to, 'underlined')
    expect(edited(text, e)).toBe('Dear [underlined: Mr. Leo Shen], thank you.')
    if (!('error' in e)) expect(edited(text, e).slice(e.selectStart, e.selectEnd)).toBe('Mr. Leo Shen')
  })

  it('takes the marking off from inside, or with the whole passage selected', () => {
    const marked = 'Dear [underlined: Mr. Leo Shen], thank you.'
    const caret = marked.indexOf('Leo')
    expect(edited(marked, toggleFormat(marked, caret, caret, 'underlined'))).toBe(text)
    expect(edited(marked, toggleFormat(marked, 5, marked.indexOf(','), 'underlined'))).toBe(text)
  })

  it('strikes out inside an underline rather than removing it', () => {
    const marked = '[underlined: one two]'
    const from = marked.indexOf('two')
    expect(edited(marked, toggleFormat(marked, from, from + 3, 'struck'))).toBe('[underlined: one [struck: two]]')
  })

  it('puts in an empty marker to type into when nothing is selected', () => {
    const e = toggleFormat('ab', 1, 1, 'struck')
    expect(edited('ab', e)).toBe('a[struck: ]b')
    if (!('error' in e)) expect(e.selectStart).toBe(1 + '[struck: '.length)
  })

  it('does not count a caret just outside the brackets as inside', () => {
    const marked = '[struck: x] y'
    expect(edited(marked, toggleFormat(marked, marked.indexOf(' y'), marked.indexOf(' y'), 'struck'))).toBe('[struck: x][struck: ] y')
  })

  it('refuses a selection that cuts through a bracket or runs across lines', () => {
    const t = 'Mr. [Mister] Huang'
    expect(toggleFormat(t, 0, 7, 'underlined')).toHaveProperty('error')
    expect(edited(t, toggleFormat(t, 0, t.length, 'underlined'))).toBe('[underlined: Mr. [Mister] Huang]')
    expect(toggleFormat('one\ntwo', 0, 7, 'struck')).toHaveProperty('error')
  })
})
