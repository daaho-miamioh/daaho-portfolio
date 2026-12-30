/**
 * Import historical context events from a JSON file, as drafts awaiting review.
 *
 *   pnpm import:events                      # data/context-events.json
 *   EVENTS_FILE=path/to.json pnpm import:events
 *
 *   REPLACE=1 DRY_RUN=1 pnpm import:events  # show what replacing existing entries would change
 *
 * Create-only unless REPLACE=1: an event whose slug already exists is left as it is, so re-running
 * never overwrites an editor's review. With REPLACE=1 an existing entry takes the file's title, names,
 * dates, text and sources, stays a draft, and must be reviewed again; one that is public or already
 * Reviewed is still left alone. "replaces" names the old slug of an entry whose title changed. Every imported event is a draft marked "AI-drafted, not reviewed" unless the
 * file says otherwise, and cannot be published until someone reviews it and adds a source.
 *
 * File format: an array of
 *   { "title", "names": [{ "language": "zh"|"ja"|"ko"|..., "name" }], "startDate", "endDate"?,
 *     "regions": ["China", ...], "importance": "major"|"notable", "summary",
 *     "sources"?: [{ "citation", "url"? }], "draftedBy"?, "notes"?, "replaces"? }
 * A citation marks its linked words in [brackets] and book or journal titles in *asterisks*.
 */
import fs from 'node:fs'
import path from 'node:path'

import config from '@payload-config'
import { getPayload } from 'payload'

import { slugify } from '@/lib/slug'
import type { Event } from '@/payload-types'

type EventIn = {
  title: string
  names?: { language: string; name: string }[]
  startDate: string
  endDate?: string
  regions: string[]
  importance?: 'major' | 'notable'
  summary: string
  sources?: { citation: string; url?: string }[]
  draftedBy?: string
  notes?: string
  replaces?: string
}

const REPLACE = process.env.REPLACE === '1'
const DRY_RUN = process.env.DRY_RUN === '1'


/** Where this run will write, without credentials — printed before anything is written. */
function describeDatabase(): string {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '')
    return `${u.hostname}${u.pathname} (${process.env.NODE_ENV === 'production' ? 'production mode' : 'development mode'})`
  } catch {
    return '(DATABASE_URL not set)'
  }
}

const file = path.resolve(process.env.EVENTS_FILE ?? 'data/context-events.json')
const events = JSON.parse(fs.readFileSync(file, 'utf8')) as EventIn[]
console.log(`Database: ${describeDatabase()}${DRY_RUN ? '  [dry run: nothing is written]' : ''}`)
const payload = await getPayload({ config })
const counts = { created: 0, replaced: 0, same: 0, left: 0 }

/** What an entry says, for telling whether the file would change it. */
const content = (d: Partial<Event>) =>
  JSON.stringify([
    d.title, d.slug, (d.names ?? []).map((n) => [n.language, n.name]), d.startDate, d.endDate ?? null, d.regions, d.importance, d.summary,
    (d.sources ?? []).map((x) => [x.citation, x.url ?? null]), d.draftedBy ?? null, d.review?.notes ?? null,
  ])

for (const e of events) {
  const slug = slugify(e.title)
  const slugs = [slug, ...(e.replaces ? [e.replaces] : [])]
  const found = await payload.find({ collection: 'events', where: { slug: { in: slugs } }, limit: 2, depth: 0, draft: true, overrideAccess: true })
  if (found.docs.length > 1) throw new Error(`${e.title}: both ${slugs.join(' and ')} exist; remove one first`)
  const existing = found.docs[0] as Event | undefined
  const data = {
    title: e.title,
    slug,
    names: (e.names ?? []) as never,
    startDate: e.startDate,
    endDate: e.endDate ?? null,
    regions: e.regions as never,
    importance: e.importance ?? 'notable',
    summary: e.summary,
    sources: e.sources ?? [],
    draftedBy: e.draftedBy ?? null,
    review: { status: 'ai_drafted' as const, notes: e.notes ?? null },
    _status: 'draft' as const,
  }
  if (!existing) {
    if (!DRY_RUN) await payload.create({ collection: 'events', draft: true, data, overrideAccess: true })
    counts.created++
    continue
  }
  if (!REPLACE || content(existing) === content(data as Partial<Event>)) {
    counts.same++
    continue
  }
  const main = await payload.findByID({ collection: 'events', id: existing.id, draft: false, depth: 0, overrideAccess: true })
  if (main._status === 'published' || existing._status === 'published' || existing.review?.status === 'reviewed') {
    console.log(`  left alone (public or reviewed): ${existing.title}`)
    counts.left++
    continue
  }
  console.log(`  ${existing.title}${existing.title === e.title ? '' : ` → ${e.title}`}: ${(existing.sources ?? []).length} → ${data.sources.length} sources`)
  // Saved without `draft: true` so the main record changes too, not only its newest version: the old
  // text would otherwise stay underneath. `_status` keeps it a draft, and it was never public.
  if (!DRY_RUN) await payload.update({ collection: 'events', id: existing.id, data, overrideAccess: true })
  counts.replaced++
}
console.log(`${DRY_RUN ? 'Would create' : 'Created'} ${counts.created}, ${DRY_RUN ? 'would replace' : 'replaced'} ${counts.replaced}, already present ${counts.same}, left alone ${counts.left}, from ${file}.`)
process.exit(0)
