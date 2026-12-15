/**
 * Strikeouts and underlines in a transcript, shown as real strikethrough and underline (PI meeting
 * 2026-12-11) while the transcript stays plain text written the Transcription Policy's way:
 * "[struck: …]" and "[underlined: …]".
 *
 * The text is not changed. Notes, check marks and visitors' selections count characters in the
 * stored transcript (lib/anchors.ts, SuggestAnnotation), so the page keeps every character: the
 * markers are only hidden from sight (`.fmt-marker`). A screen reader still says "underlined", and
 * a copy of the text still has the policy's form.
 *
 * A bracket inside a marked passage is the editor's, not the source's ("[underlined: Dim Sum
 * [small dishes] Menu]"), so it is not struck or underlined with it. Markers may nest.
 */

export const FORMAT_KINDS = ['struck', 'underlined'] as const
export type FormatKind = (typeof FORMAT_KINDS)[number]

const OPENER = /^\[(struck|underlined): ?/

/** A marked passage: its opening marker runs from `start` to `contentStart`, its "]" from `contentEnd` to `end`. */
export type FormatSpan = { kind: FormatKind; start: number; contentStart: number; contentEnd: number; end: number }

/** A stretch of text that is shown differently: a hidden marker, or text struck or underlined. */
export type Run = { start: number; end: number; marker: boolean; kinds: FormatKind[] }

export type Layout = { spans: FormatSpan[]; runs: Run[] }

/** Every balanced [ … ] in the text, as [open, close] offsets. An unmatched bracket is ignored. */
function bracketPairs(text: string): [number, number][] {
  const pairs: [number, number][] = []
  const open: number[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '[') open.push(i)
    else if (ch === ']' && open.length) pairs.push([open.pop()!, i])
  }
  return pairs.sort((a, b) => a[0] - b[0])
}

/** The marked passages in the text, in order of their opening marker. */
export function findFormats(text: string): FormatSpan[] {
  const spans: FormatSpan[] = []
  if (!text.includes('[struck:') && !text.includes('[underlined:')) return spans
  for (const [open, close] of bracketPairs(text)) {
    const m = OPENER.exec(text.slice(open, Math.min(close, open + 14)))
    if (m) spans.push({ kind: m[1] as FormatKind, start: open, contentStart: open + m[0].length, contentEnd: close, end: close + 1 })
  }
  return spans
}

/** Where the text is shown differently, worked out once per transcript. Plain text has no runs. */
export function formatLayout(text: string): Layout {
  const spans = findFormats(text)
  if (!spans.length) return { spans, runs: [] }
  // The editor's own brackets inside a marked passage: neither struck nor underlined with it.
  const isSpan = new Set(spans.map((s) => s.start))
  const editorial = bracketPairs(text).filter(([open, close]) => !isSpan.has(open) && spans.some((s) => open >= s.contentStart && close < s.contentEnd))

  const cuts = new Set<number>()
  for (const s of spans) [s.start, s.contentStart, s.contentEnd, s.end].forEach((n) => cuts.add(n))
  for (const [open, close] of editorial) [open, close + 1].forEach((n) => cuts.add(n))
  const points = [...cuts].sort((a, b) => a - b)

  const runs: Run[] = []
  for (let i = 0; i + 1 < points.length; i++) {
    const start = points[i]
    const end = points[i + 1]
    const marker = spans.some((s) => (start >= s.start && start < s.contentStart) || (start >= s.contentEnd && start < s.end))
    const kinds = marker
      ? []
      : spans
          .filter((s) => start >= s.contentStart && start < s.contentEnd)
          .filter((s) => !editorial.some(([open, close]) => open >= s.contentStart && close < s.contentEnd && start >= open && start <= close))
          .map((s) => s.kind)
    if (!marker && !kinds.length) continue
    const last = runs[runs.length - 1]
    if (last && last.end === start && last.marker === marker && last.kinds.join() === [...new Set(kinds)].join()) last.end = end
    else runs.push({ start, end, marker, kinds: [...new Set(kinds)] })
  }
  return { spans, runs }
}

/**
 * The runs inside `from`–`to`, clipped to it, with the plain stretches between them, so a piece of
 * the transcript (a page, a note's passage, a check mark) can be shown on its own.
 */
export function runsIn(layout: Layout, from: number, to: number): Run[] {
  const out: Run[] = []
  let cursor = from
  // Runs are in order and do not overlap: skip to the first that ends after `from`.
  let lo = 0
  let hi = layout.runs.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (layout.runs[mid].end <= from) lo = mid + 1
    else hi = mid
  }
  for (let i = lo; i < layout.runs.length && layout.runs[i].start < to; i++) {
    const r = layout.runs[i]
    const start = Math.max(r.start, from)
    const end = Math.min(r.end, to)
    if (start > cursor) out.push({ start: cursor, end: start, marker: false, kinds: [] })
    out.push({ ...r, start, end })
    cursor = end
  }
  if (cursor < to) out.push({ start: cursor, end: to, marker: false, kinds: [] })
  return out
}

/**
 * The innermost marked passage of this kind around the selection, if any. A caret counts as inside
 * only between the brackets, not just before "[" or just after "]".
 */
function spanAround(spans: FormatSpan[], kind: FormatKind, from: number, to: number): FormatSpan | undefined {
  const inside = (s: FormatSpan) => (from === to ? s.start < from && from < s.end : from >= s.start && to <= s.end)
  return spans.filter((s) => s.kind === kind && inside(s)).sort((a, b) => a.end - a.start - (b.end - b.start))[0]
}

/** One edit to the text: replace `from`–`to` with `insert`, then select `selectStart`–`selectEnd`. */
export type FormatEdit = { from: number; to: number; insert: string; selectStart: number; selectEnd: number }

/**
 * What the editor's U and S buttons do with a selection. Inside a passage already marked that way,
 * or with the whole passage selected, they take the marking off; otherwise they mark the selection.
 * With nothing selected they put in an empty marker to type into. Spaces at the edges of the
 * selection stay outside the marker. A selection that cuts through someone else's brackets is
 * refused, as marking it would leave the brackets unbalanced.
 */
export function toggleFormat(text: string, selStart: number, selEnd: number, kind: FormatKind): FormatEdit | { error: string } {
  let from = Math.min(selStart, selEnd)
  let to = Math.max(selStart, selEnd)
  while (from < to && /\s/.test(text[from])) from++
  while (to > from && /\s/.test(text[to - 1])) to--

  const around = spanAround(findFormats(text), kind, from, to)
  if (around) {
    const content = text.slice(around.contentStart, around.contentEnd)
    return { from: around.start, to: around.end, insert: content, selectStart: around.start, selectEnd: around.start + content.length }
  }

  const open = `[${kind}: `
  if (from === to) return { from, to, insert: `${open}]`, selectStart: from + open.length, selectEnd: from + open.length }

  const cut = bracketPairs(text).some(([o, c]) => (o >= from && o < to) !== (c >= from && c < to))
  if (cut) return { error: 'The selection cuts through a bracket. Select whole bracketed parts, or only text inside one.' }
  if (text.slice(from, to).includes('\n')) return { error: 'Mark one line at a time: a marker does not run across lines.' }
  return { from, to, insert: `${open}${text.slice(from, to)}]`, selectStart: from + open.length, selectEnd: to + open.length }
}
