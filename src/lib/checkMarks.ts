import { locate, type Anchor, type Range } from '@/lib/anchors'

/**
 * Places in a transcript to look at closely while checking it against the scans (collection
 * transcript-checks): where a second AI reading or the catalog record disagrees with it. Anchored
 * like annotations, so a mark stays on its words while other parts of the text are corrected, and
 * disappears once its own words are corrected.
 */
export type CheckMark = Anchor & { note?: string | null; source?: string | null; kind?: string | null }
export type PlacedCheck = Range & { note: string }

/** Context a quote must still share before it counts as found: a short word could be anywhere. */
const contextNeeded = (quote: string) => (quote.length >= 12 ? 4 : 10)

/** The marks that can still be found in the text, in reading order; overlapping ones are joined. */
export function placeChecks(text: string | null | undefined, marks: unknown): PlacedCheck[] {
  if (!text || !Array.isArray(marks)) return []
  const placed: PlacedCheck[] = []
  for (const m of marks as CheckMark[]) {
    if (!m || typeof m.quote !== 'string' || !m.quote) continue
    const r = locate(text, m, contextNeeded(m.quote))
    if (r) placed.push({ ...r, note: String(m.note ?? '') })
  }
  placed.sort((a, b) => a.start - b.start || b.end - a.end)
  const out: PlacedCheck[] = []
  for (const p of placed) {
    const last = out[out.length - 1]
    if (last && p.start < last.end) {
      last.end = Math.max(last.end, p.end)
      if (p.note && !last.note.includes(p.note)) last.note = last.note ? `${last.note} · ${p.note}` : p.note
    } else out.push({ ...p })
  }
  return out
}
