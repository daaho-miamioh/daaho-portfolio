const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const ISO = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/

/** The two ends of a Mini MAP range ("1996-05-25–1996-05-26", "1910–1920"), or [raw] for one date. */
function ends(raw: string): string[] {
  return raw.trim().split('–').map((p) => p.trim())
}

/**
 * Pipeline dates are YYYY-MM-DD, YYYY-MM, YYYY or null; the Mini MAP also allows a range joined with
 * an en dash. Returns a sortable ISO date, the start of a range, or null.
 */
export function sortableDate(raw: string | null | undefined): string | null {
  const parts = raw ? ends(raw) : []
  if (parts.length < 1 || parts.length > 2 || !parts.every((p) => ISO.test(p))) return null
  const m = ISO.exec(parts[0])!
  return `${m[1]}-${m[2] ?? '01'}-${m[3] ?? '01'}`
}

/** "1923-10-15" -> "October 15, 1923"; "1938-01" -> "January 1938"; "1976" -> "1976". */
function displayOne(raw: string): string | null {
  const m = ISO.exec(raw)
  if (!m) return null
  const [, y, mo, d] = m
  if (!mo) return y
  const month = MONTHS[Number(mo) - 1]
  if (!month) return null
  return d ? `${month} ${Number(d)}, ${y}` : `${month} ${y}`
}

/**
 * One date as above; a range as "May 25–26, 1996", "May 21 – June 2, 2011", "1910–1920" or
 * "December 30, 1940 – January 2, 1941".
 */
export function displayDate(raw: string | null | undefined): string {
  if (!raw?.trim()) return 'Undated'
  const parts = ends(raw)
  if (parts.length === 1) return displayOne(parts[0]) ?? raw.trim()
  const [a, b] = parts.map((p) => ISO.exec(p))
  if (parts.length !== 2 || !a || !b) return raw.trim()
  const [one, two] = parts.map((p) => displayOne(p))
  if (!one || !two) return raw.trim()
  if (a[3] && b[3] && a[1] === b[1]) {
    const month = (m: RegExpExecArray) => MONTHS[Number(m[2]) - 1]
    return a[2] === b[2] ? `${month(a)} ${Number(a[3])}–${Number(b[3])}, ${a[1]}` : `${month(a)} ${Number(a[3])} – ${month(b)} ${Number(b[3])}, ${a[1]}`
  }
  return one.includes(' ') || two.includes(' ') ? `${one} – ${two}` : `${one}–${two}`
}
