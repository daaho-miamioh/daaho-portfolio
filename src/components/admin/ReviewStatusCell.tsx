import { Pill } from '@payloadcms/ui'
import type { DefaultServerCellComponentProps } from 'payload'

import { AWAITING, CHECKING, checkingOf } from '@/lib/itemStatus'
import type { CheckName } from '@/lib/publicView'

/**
 * The Checking cell in the Items list, in the site's one vocabulary (src/lib/itemStatus.ts): Not
 * checked, Partly checked with the parts named, or Fully checked; and Waiting for approval while a
 * contributor's edits wait for an editor. "In review" alone read as "nobody has checked this" (PI,
 * 2026-12-17), so the checked parts are always named.
 */

const faint = { color: 'var(--theme-elevation-500)', fontSize: '0.85em', display: 'block', marginTop: 2 }

export function ReviewStatusCell({ rowData }: DefaultServerCellComponentProps) {
  const review = (rowData?.review ?? {}) as Partial<Record<CheckName, boolean>> & { awaitingApproval?: boolean }
  const c = checkingOf(review)
  return (
    <span>
      <Pill pillStyle={c.label === CHECKING.all ? 'success' : c.label === CHECKING.some ? 'light' : 'warning'} size="small">
        {c.label === CHECKING.some ? `${c.label}, ${c.count} of ${c.total}` : c.label}
      </Pill>
      {c.label === CHECKING.some && <span style={faint}>Checked: {c.checked.join(', ')}</span>}
      {review.awaitingApproval && (
        <span style={{ display: 'block', marginTop: 4 }}>
          <Pill pillStyle="warning" size="small">
            {AWAITING}
          </Pill>
        </span>
      )}
    </span>
  )
}
