import type { ReactNode } from 'react'

import { ANNOTATION_CATEGORIES } from '@/collections/Annotations'
import { formatAt } from '@/components/FormattedText'
import { locate, segment } from '@/lib/anchors'
import type { PlacedCheck } from '@/lib/checkMarks'
import { formatLayout } from '@/lib/textFormatting'
import { piecesByPage, splitPages, type Piece } from '@/lib/transcriptPages'
import type { Annotation } from '@/payload-types'

const CATEGORY = Object.fromEntries(ANNOTATION_CATEGORIES.map((c) => [c.value, c.label]))

/** A time at the start of a line, as recording transcripts mark them: 00:12:05. */
const TIME = /(^|\n)(\d{1,2}):(\d{2}):(\d{2})(?=\s|$)/g

/**
 * Text with each time made a link that plays the recording from there (see RecordingPlayer). `at`
 * is where the text starts in the transcript; `plain` shows the text between the times.
 */
function withTimes(text: string, at: number, plain: (s: string, at: number) => ReactNode): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(TIME)) {
    const start = m.index + m[1].length
    const end = m.index + m[0].length
    const seconds = Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4])
    out.push(plain(text.slice(last, start), at + last))
    out.push(
      <a key={`${at}-${start}`} className="timestamp" href={`#t=${seconds}`} data-seek={seconds}>
        <span className="visually-hidden" data-skip="">
          Play from{' '}
        </span>
        {text.slice(start, end)}
      </a>,
    )
    last = end
  }
  out.push(plain(text.slice(last), at + last))
  return out
}

/**
 * Text with the places to check in it marked (signed-in staff only, lib/checkMarks.ts). `at` is
 * where the text starts in the transcript. A place cut by a page break or a note is marked in each
 * part; its note for screen readers goes on the last part. That note is data-skip, so selections
 * and offsets still count the stored transcript exactly.
 */
function withChecks(text: string, at: number, checks: PlacedCheck[], plain: (s: string, at: number) => ReactNode): ReactNode[] {
  const out: ReactNode[] = []
  let cursor = 0
  for (const c of checks) {
    const a = Math.max(c.start - at, 0)
    const b = Math.min(c.end - at, text.length)
    if (a >= b || a < cursor) continue
    if (a > cursor) out.push(plain(text.slice(cursor, a), at + cursor))
    out.push(
      <mark key={`check-${at + a}`} className="check-mark" data-note={c.note} tabIndex={0}>
        {plain(text.slice(a, b), at + a)}
        {c.end - at <= text.length && (
          <span className="visually-hidden" data-skip="">
            {' '}
            (to check: {c.note})
          </span>
        )}
      </mark>,
    )
    cursor = b
  }
  if (cursor < text.length) out.push(plain(text.slice(cursor), at + cursor))
  return out
}

/**
 * A transcript with its approved annotations: each annotated passage is highlighted and numbered,
 * and the notes follow in an ordered list, linked both ways. Pass approved annotations only. With
 * `seekable`, the times in it play the recording on the page from that point.
 *
 * With `pageFigures`, one scan per `[page N]` marker, each page of text sits beside its scan. The
 * scans are marked data-skip and the text runs in order, so selections and offsets still count the
 * stored transcript exactly. `data-view="text"` on the same element (TranscriptView) hides the
 * scans and shows the text as one block.
 *
 * With `checks` (signed-in staff, transcript not yet checked), the places a second AI reading or the
 * catalog record disagrees with the text are marked too.
 *
 * "[struck: …]" and "[underlined: …]" show as real strikethrough and underline, with every
 * character kept on the page (FormattedText), so the offsets above still hold.
 */
export function AnnotatedTranscript({
  text,
  annotations,
  lang,
  chinese,
  seekable,
  id,
  pageFigures,
  checks = [],
}: {
  text: string
  annotations: Annotation[]
  lang?: string
  /** The reader may see its Chinese in Traditional or Simplified characters (lib/chineseScript.ts). */
  chinese?: boolean
  seekable?: boolean
  /** For the visitors' note form (SuggestAnnotation), which reads selections inside it. */
  id?: string
  pageFigures?: ReactNode[]
  checks?: PlacedCheck[]
}) {
  const ranges = new Map<number, { start: number; end: number }>()
  for (const a of annotations) {
    const r = locate(text, a)
    if (r) ranges.set(a.id, r)
  }
  const { segments, unplaced } = segment(text, [...ranges].map(([id, r]) => ({ ...r, id })))
  const byId = new Map(annotations.map((a) => [a.id, a]))
  // Number in reading order; notes whose passage can no longer be found go last, unnumbered in the text.
  const inText = segments.flatMap((s) => (s.id != null ? [s.id] : []))
  const order = [...inText, ...annotations.map((a) => a.id).filter((id) => !inText.includes(id))]
  const number = new Map(order.map((id, i) => [id, i + 1]))
  const loose = new Set([...unplaced, ...annotations.filter((a) => !ranges.has(a.id)).map((a) => a.id)])

  // A passage cut by a page break keeps its anchor on its first part and its number on its last.
  // `at`: where the piece starts in the transcript, for the places to check and the formatting.
  const layout = formatLayout(text)
  const plain = (s: string, at: number) => formatAt(s, at, layout)
  const timed = (s: string, at: number) => (seekable ? <span key={`t-${at}`}>{withTimes(s, at, plain)}</span> : plain(s, at))
  const piece = (p: Piece, key: string, at: number) => {
    if (p.id == null) return <span key={key}>{checks.length ? withChecks(p.text, at, checks, timed) : seekable ? withTimes(p.text, at, plain) : plain(p.text, at)}</span>
    const n = number.get(p.id)!
    return (
      <mark key={key} id={p.first ? `annotation-ref-${n}` : undefined} className="annotation-mark">
        {checks.length ? withChecks(p.text, at, checks, plain) : plain(p.text, at)}
        {p.last && (
          <sup data-skip="">
            <a href={`#annotation-${n}`} aria-label={`Annotation ${n}`}>
              {n}
            </a>
          </sup>
        )}
      </mark>
    )
  }
  const zh = chinese ? '' : undefined
  const pages = pageFigures && pageFigures.length > 1 ? splitPages(text) : null
  const byPage = pages && pages.length === pageFigures!.length ? piecesByPage(segments, pages) : null
  // Where each piece starts in the transcript, for the places to check. Pieces run in transcript order.
  const flat = byPage ? byPage.flat() : segments
  const startOf: number[] = []
  flat.forEach((p, i) => startOf.push(i ? startOf[i - 1] + flat[i - 1].text.length : 0))
  const firstOfPage: number[] = []
  byPage?.forEach((_, k) => firstOfPage.push(k ? firstOfPage[k - 1] + byPage[k - 1].length : 0))

  return (
    <>
      {byPage ? (
        <div className="paged" lang={lang} data-chinese={zh} id={id} data-view="pages">
          {byPage.map((pieces, k) => (
            <div className="paged-row" key={k}>
              <div className="paged-scan" data-skip="">
                {pageFigures![k]}
              </div>
              <div className="transcript-body paged-text">{pieces.map((p, i) => piece(p, `${k}-${i}`, startOf[firstOfPage[k] + i]))}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="transcript-body" lang={lang} data-chinese={zh} id={id}>
          {segments.map((s, i) => piece({ ...s, first: true, last: true }, String(i), startOf[i]))}
        </div>
      )}
      {order.length > 0 && (
        <section className="annotations" aria-labelledby="annotations-heading">
          <h3 id="annotations-heading">Annotations</h3>
          <p className="transcript-note">Notes by project staff and visitors, checked by an editor before they appear.</p>
          <ol>
            {order.map((id) => {
              const a = byId.get(id)!
              const n = number.get(id)!
              return (
                <li key={id} id={`annotation-${n}`}>
                  <p className="annotation-quote">
                    &ldquo;
                    <span lang={lang} data-chinese={zh}>
                      {a.quote}
                    </span>
                    &rdquo;{' '}
                    <span className="annotation-category">{CATEGORY[a.category] ?? a.category}</span>
                  </p>
                  <p className="annotation-body">{a.body}</p>
                  {a.source === 'public' && <p className="annotation-credit">Suggested by a visitor</p>}
                  {!loose.has(id) && (
                    <a href={`#annotation-ref-${n}`} className="annotation-back">
                      Back to the passage<span className="visually-hidden"> for annotation {n}</span>
                    </a>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
      )}
    </>
  )
}
