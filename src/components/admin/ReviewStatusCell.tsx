import { Pill } from '@payloadcms/ui'
import type { DefaultServerCellComponentProps } from 'payload'

/**
 * The Status cell in the Items list. "In review" alone read as "nobody has checked this" (PI, 2026-12-17),
 * though the transcript may well be checked; so the cell also names the parts a person has checked.
 */

const PARTS = [
  ['titleChecked', 'title and date'],
  ['transcriptChecked', 'transcript'],
  ['descriptionChecked', 'description'],
  ['linksChecked', 'people, places, subjects'],
] as const

const LABELS: Record<string, string> = {
  ai_generated: 'AI-generated, not reviewed',
  in_review: 'In review',
  reviewed: 'Reviewed',
}

const faint = { color: 'var(--theme-elevation-500)', fontSize: '0.85em', display: 'block', marginTop: 2 }

export function ReviewStatusCell({ cellData, rowData }: DefaultServerCellComponentProps) {
  const status = typeof cellData === 'string' ? cellData : 'ai_generated'
  const review = (rowData?.review ?? {}) as Record<string, unknown>
  const checked = PARTS.filter(([key]) => review[key] === true).map(([, label]) => label)
  return (
    <span>
      <Pill pillStyle={status === 'reviewed' ? 'success' : status === 'in_review' ? 'light' : 'warning'} size="small">
        {LABELS[status] ?? status}
      </Pill>
      {status === 'in_review' && checked.length > 0 && <span style={faint}>Checked: {checked.join(', ')}</span>}
    </span>
  )
}
