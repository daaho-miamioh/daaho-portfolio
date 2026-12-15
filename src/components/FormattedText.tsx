import { Fragment, type ReactNode } from 'react'

import { formatLayout, runsIn, type Layout } from '@/lib/textFormatting'

/**
 * A piece of a transcript, `text`, starting at offset `at`, with its "[struck: …]" and
 * "[underlined: …]" shown as real strikethrough and underline (lib/textFormatting.ts). Every
 * character stays on the page; the markers are only hidden from sight (`.fmt-marker`).
 */
export function formatAt(text: string, at: number, layout: Layout): ReactNode {
  if (!layout.runs.length || !text) return text
  const runs = runsIn(layout, at, at + text.length)
  if (runs.length === 1 && !runs[0].marker && !runs[0].kinds.length) return text
  return (
    <Fragment key={`f-${at}`}>
      {runs.map((r) => {
        const s = text.slice(r.start - at, r.end - at)
        if (r.marker)
          return (
            <span key={r.start} className="fmt-marker">
              {s}
            </span>
          )
        if (!r.kinds.length) return s
        return r.kinds.reduce<ReactNode>(
          (child, kind) =>
            kind === 'struck' ? (
              <s key={`${r.start}-s`} className="fmt-struck">
                {child}
              </s>
            ) : (
              <u key={`${r.start}-u`} className="fmt-underlined">
                {child}
              </u>
            ),
          s,
        )
      })}
    </Fragment>
  )
}

/** A whole text with its strikeouts and underlines shown, such as a translation. */
export function FormattedText({ text }: { text: string }) {
  return <>{formatAt(text, 0, formatLayout(text))}</>
}
