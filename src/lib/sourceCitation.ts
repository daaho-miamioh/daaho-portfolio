/**
 * A source's citation as it is typed: [square brackets] around the words that carry the link and
 * *asterisks* around a book or journal title. With no brackets the whole citation is the link.
 */
export type CitationPart = { text: string; italic: boolean; linked: boolean }

export function citationParts(citation: string): CitationPart[] {
  const text = citation.trim()
  const open = text.indexOf('[')
  const close = text.indexOf(']', open)
  const marked = open >= 0 && close > open + 1
  // Asterisks count only in pairs; a stray one is shown as typed.
  const stars = [...text].filter((c) => c === '*').length
  const pairs = stars - (stars % 2)

  const parts: CitationPart[] = []
  let italic = false
  let linked = !marked
  let seen = 0
  let run = ''
  const flush = () => {
    if (run) parts.push({ text: run, italic, linked })
    run = ''
  }
  for (let i = 0; i < text.length; i++) {
    if (marked && (i === open || i === close)) {
      flush()
      linked = i === open
    } else if (text[i] === '*' && seen < pairs) {
      flush()
      italic = !italic
      seen++
    } else run += text[i]
  }
  flush()
  return parts
}
