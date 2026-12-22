import { CHECKS, type CheckName } from '@/lib/publicView'

/**
 * One vocabulary for where a record stands, used in the admin and on the site alike (2026-12-18,
 * after "In review", "Draft (has published version)" and three different staff notices on one item
 * page left staff unsure what any of them meant). Every place answers the same two questions in the
 * same words:
 *
 *   Can the public see it?    Not public · Public · Public, newer edits not public yet · On hold
 *   How much is checked?      Not checked · Partly checked (which parts) · Fully checked
 *
 * and says "Waiting for approval" while a contributor's edits wait for an editor.
 *
 * The workflow behind them: AI drafts; a student checks each part; an editor approves and makes the
 * item public, unless it is on hold. A public item shows the public only its checked parts.
 */

export const HOLD_REASONS = [
  { label: 'Rights not cleared', value: 'rights' },
  { label: 'Awaiting consent and release', value: 'consent' },
  { label: "Withdrawn: outside the project's scope", value: 'scope' },
  { label: 'Other (see the note)', value: 'other' },
] as const
export type HoldReason = (typeof HOLD_REASONS)[number]['value']

export const holdLabel = (reason: string | null | undefined) => HOLD_REASONS.find((r) => r.value === reason)?.label ?? null

export const VISIBILITY = {
  notPublic: 'Not public',
  public: 'Public',
  changed: 'Public, newer edits not public yet',
  onHold: 'On hold',
} as const

export const CHECKING = { none: 'Not checked', some: 'Partly checked', all: 'Fully checked' } as const
export const AWAITING = 'Waiting for approval'

/** The labels of the review.status select, which follows the four checks. */
export const CHECKING_OPTIONS = [
  { label: CHECKING.none, value: 'ai_generated' },
  { label: CHECKING.some, value: 'in_review' },
  { label: CHECKING.all, value: 'reviewed' },
] as const

type Review = Partial<Record<CheckName, boolean | null>> | null | undefined

const lower = (label: string) => label.charAt(0).toLowerCase() + label.slice(1)

/** How much of an item staff have checked, with the parts named in running text. */
export function checkingOf(review: Review) {
  const checked = CHECKS.filter((c) => review?.[c.name] === true).map((c) => lower(c.label))
  const unchecked = CHECKS.filter((c) => review?.[c.name] !== true).map((c) => lower(c.label))
  const label = checked.length === CHECKS.length ? CHECKING.all : checked.length ? CHECKING.some : CHECKING.none
  return { label, checked, unchecked, count: checked.length, total: CHECKS.length }
}

export type Tone = 'public' | 'changed' | 'not-public' | 'hold'

/**
 * Whether the public can see a record. `status` is the latest version's; `publicVersion` says
 * whether some version is public (an item whose newer edits are saved but not public yet).
 */
export function visibilityOf({ status, publicVersion, hold }: { status?: string | null; publicVersion?: boolean; hold?: string | null }): {
  label: string
  tone: Tone
} {
  if (status === 'published') return { label: VISIBILITY.public, tone: 'public' }
  if (publicVersion) return { label: VISIBILITY.changed, tone: 'changed' }
  if (hold) return { label: VISIBILITY.onHold, tone: 'hold' }
  return { label: VISIBILITY.notPublic, tone: 'not-public' }
}

/** Payload's own words for drafts and publishing, in the same vocabulary (payload.config.ts). */
export const PAYLOAD_VERSION_LABELS = {
  status: 'Public?',
  draft: VISIBILITY.notPublic,
  published: VISIBILITY.public,
  changed: VISIBILITY.changed,
  unpublished: VISIBILITY.notPublic,
  draftHasPublishedVersion: 'Newer edits, not public yet',
  currentDraft: 'Latest edits (not public)',
  currentlyPublished: 'Currently public',
  currentPublishedVersion: 'Current public version',
  previouslyDraft: 'Earlier edits (not public)',
  previouslyPublished: 'Previously public',
  publish: 'Make public',
  publishChanges: 'Make public',
  publishing: 'Making public',
  saveDraft: 'Save, not public',
  draftSavedSuccessfully: 'Saved. Not public yet.',
  unpublish: 'Make not public',
  unpublishing: 'Making not public...',
  unpublishedSuccessfully: 'It is no longer public.',
  confirmPublish: 'Make public',
  confirmUnpublish: 'Make not public',
  aboutToUnpublish: 'You are about to make this not public: the public will no longer see it. Are you sure?',
  aboutToPublishSelection: 'You are about to make all the selected {{label}} public. Are you sure?',
  aboutToUnpublishSelection: 'You are about to make all the selected {{label}} not public. Are you sure?',
  aboutToRevertToPublished: 'You are about to discard the newer edits and go back to the public version. Are you sure?',
  revertToPublished: 'Go back to the public version',
  restoreAsDraft: 'Restore, not public',
} as const
