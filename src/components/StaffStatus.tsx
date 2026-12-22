import Link from 'next/link'

import { AWAITING, CHECKING, holdLabel, type Tone } from '@/lib/itemStatus'

type Checking = { label: string; checked: string[]; unchecked: string[]; count: number; total: number }

/**
 * Where a record stands, for signed-in staff: one bar at the top of its page, in the same words as
 * the admin (src/lib/itemStatus.ts). It replaces the separate draft, hidden-parts and approval
 * notices. The public never sees it.
 */
export function StaffStatus({
  visibility,
  checking,
  hold,
  holdNote,
  awaiting,
  approval,
  notYetPublic = [],
  editHref,
}: {
  visibility: { label: string; tone: Tone }
  /** Items only: how much of the record staff have checked. */
  checking?: Checking
  hold?: string | null
  holdNote?: string | null
  awaiting?: boolean | null
  /** "Last approved by …", or that no editor has approved it yet. */
  approval?: string | null
  /** Parts outside the four checks that the public does not see yet, e.g. the English translation. */
  notYetPublic?: string[]
  editHref?: string
}) {
  const isPublic = visibility.tone === 'public' || visibility.tone === 'changed'
  const detail: string[] = []
  if (hold) {
    const why = `${holdLabel(hold) ?? hold}${holdNote ? ` (${holdNote})` : ''}`
    detail.push(isPublic ? `On hold: ${why}, but still public. Make it not public in the editor.` : `On hold: ${why}. It cannot be made public until the hold is cleared.`)
  }
  if (!isPublic) detail.push('Only signed-in staff can see this page.')
  if (visibility.tone === 'changed') detail.push('The public sees the last public version; the newer edits shown here are not public yet.')
  if (checking) {
    if (checking.count) detail.push(`Checked: ${checking.checked.join(', ')}.`)
    if (checking.unchecked.length) detail.push(`Still to check: ${checking.unchecked.join(', ')}.`)
    const hiddenFromPublic = [...checking.unchecked, ...notYetPublic]
    if (isPublic) detail.push(hiddenFromPublic.length ? 'The public sees only the checked parts.' : 'The public sees the whole record.')
  }
  if (approval) detail.push(approval)

  return (
    <section className="staff-status" aria-label="Where this stands, for project staff">
      <p className="staff-status-line">
        <span className="staff-status-tag">Staff</span>
        <span className={`status-pill status-${visibility.tone}`}>{visibility.label}</span>
        {checking && (
          <span className={`status-pill ${checking.label === CHECKING.all ? 'status-public' : 'status-check'}`}>
            {checking.label === CHECKING.some ? `${checking.label}, ${checking.count} of ${checking.total}` : checking.label}
          </span>
        )}
        {awaiting && <span className="status-pill status-hold">{AWAITING}</span>}
        {editHref && (
          <Link className="staff-status-edit" href={editHref}>
            Open in the editor
          </Link>
        )}
      </p>
      {detail.length > 0 && <p className="staff-status-detail">{detail.join(' ')}</p>}
    </section>
  )
}

/**
 * The short label on a card, for staff: nothing when the public can see it (even with newer edits
 * not public yet), otherwise Not public or On hold.
 */
export function StatusBadge({ status, publicVersion, hold }: { status?: string | null; publicVersion?: boolean; hold?: string | null }) {
  if (status === 'published' || publicVersion) return null
  return <p className={`badge ${hold ? 'badge-hold' : 'badge-draft'}`}>{hold ? 'On hold' : 'Not public'}</p>
}
